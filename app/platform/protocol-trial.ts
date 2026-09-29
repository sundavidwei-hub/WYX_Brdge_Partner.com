import { wyxEdcTemplate, wyxEdcTemplateFormCount } from "./edc-template";
import type { EdcSite, EdcVisitGroup } from "./edc-navigation";

export type ProtocolMetadata = {
  fileName: string;
  fileSize: number;
  protocolNumber: string;
  title: string;
  phase: string;
  version: string;
  versionDate: string;
  sponsor: string;
  indication: string;
  visitTerms: string[];
};

export type ProtocolRegistration = {
  id: string;
  trial: string;
  fileName: string;
  fileSize: number;
  uploadedAt: string;
  uploadedBy: string;
  protocolNumber: string;
  title: string;
  phase: string;
  version: string;
  versionDate: string;
  sponsor: string;
  indication: string;
  visitTerms: string[];
  template: { visitGroups: number; crfCount: number; source: string };
  scope: string[];
};

const registryKey = "wyx-protocol-trial-registry-v1";
const templateSource = "WYX general EDC template";

const firstMatch = (text: string, patterns: RegExp[]): string => {
  for (const pattern of patterns) {
    const found = pattern.exec(text);
    if (found?.[1]) return found[1].trim().replace(/\s+/g, " ");
  }
  return "";
};

/**
 * Protocol PDFs arrive as one continuous line of text — pdf.js does not preserve
 * line breaks — so a captured value runs on into the next field label unless it is
 * cut at that label. Without this the title swallows "Protocol Version: 2.0".
 */
const fieldStops = [
  "protocol number",
  "protocol title",
  "protocol version",
  "version date",
  "sponsor",
  "indication",
  "study phase",
  "schedule of assessments",
  "primary objective",
  "secondary objective",
  "investigational product",
  "version",
];

const cutAtNextField = (value: string, maxLength: number): string => {
  let cut = value.length;
  const lower = value.toLowerCase();
  for (const stop of fieldStops) {
    const index = lower.indexOf(stop);
    if (index > 0 && index < cut) cut = index;
  }
  if (cut > maxLength) cut = maxLength;
  return value
    .slice(0, cut)
    .replace(/[\s,;:.\-–—/]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
};

const DATE_PATTERN = "(\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}\\s+[A-Za-z]{3,9}\\s+\\d{4}|[A-Za-z]{3,9}\\s+\\d{1,2},\\s+\\d{4})";

const normalizePhase = (raw: string) => {
  const value = raw.trim().toUpperCase();
  if (!value) return "";
  if (/^IV|^(FOUR|4)\b/.test(value)) return "Phase IV";
  if (/^III|^III?[AB]?$|^(THREE|3)\b/.test(value)) return /[AB]$/.test(value) ? `Phase III${value.slice(-1)}` : "Phase III";
  if (/^II|^II[AB]?$|^(TWO|2)\b/.test(value)) return /[AB]$/.test(value) ? `Phase II${value.slice(-1)}` : "Phase II";
  if (/^I\b|^I[AB]?$|^(ONE|1)\b/.test(value)) return /[AB]$/.test(value) ? `Phase I${value.slice(-1)}` : "Phase I";
  return `Phase ${value}`;
};

const visitPatterns: RegExp[] = [
  /\bCycle\s*\d+\s*Day\s*\d+\b/gi,
  /\bC\s?\d+\s?D\s?\d+\b/gi,
  /\bWeek\s*\d+\b/gi,
  /\bW\s?\d+\s?D\s?\d+\b/gi,
  /\bDay\s*\d+\b/gi,
  /\bScreening\b/gi,
  /\bBaseline\b/gi,
  /\bEnd\s+of\s+Treatment\b/gi,
  /\bEnd\s+of\s+Study\b/gi,
  /\bSurvival\s+Follow-?up\b/gi,
  /\bSafety\s+Follow-?up\b/gi,
  /\bUnscheduled\s+Visit\b/gi,
  /\bFollow-?up\s+Visit\b/gi,
];

/** Milestones first, then the treatment schedule, then the closing visits — the order a schedule of assessments uses. */
const visitOrder = [
  "screening",
  "baseline",
  "cycle",
  "c ",
  "week",
  "w ",
  "day",
  "end of treatment",
  "end of study",
  "safety follow",
  "survival follow",
  "follow-up visit",
  "unscheduled",
];

const visitRank = (term: string) => {
  const lower = term.toLowerCase();
  const index = visitOrder.findIndex(label => lower.startsWith(label));
  return index === -1 ? visitOrder.length : index;
};

const collectVisitTerms = (text: string, limit = 24): string[] => {
  const seen: string[] = [];
  const push = (raw: string) => {
    const term = raw.trim().replace(/\s+/g, " ");
    if (term.length < 3 || term.length > 40) return;
    const key = term.toLowerCase();
    if (seen.some(item => item.toLowerCase() === key)) return;
    seen.push(term);
  };
  for (const pattern of visitPatterns) {
    const re = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`);
    let match: RegExpExecArray | null;
    while ((match = re.exec(text))) {
      push(match[0]);
      if (seen.length >= limit * 3) break;
    }
    if (seen.length >= limit * 3) break;
  }
  // "Day 1" is already part of "Cycle 1 Day 1" — keep the more specific term.
  const specific = seen.filter(term => !seen.some(other => other !== term && other.toLowerCase().includes(term.toLowerCase())));
  return specific.sort((a, b) => visitRank(a) - visitRank(b)).slice(0, limit);
};

export const parseProtocol = (text: string, file: { name: string; size: number }): ProtocolMetadata => {
  const normalized = text.replace(/\s+/g, " ");
  const protocolNumber = firstMatch(normalized, [
    /(?:protocol\s*(?:no\.?|number|num\.?|id|#)?|study\s*(?:no\.?|number|id)?)\s*[:#-]?\s*([A-Za-z]{2,}[-–—]?\d{2,}(?:[-–—]?\d{1,4})?)/i,
    /\b([A-Z]{2,4}[-–—]\d{3,4}(?:[-–—]\d{2,4})?)\b/,
  ]);
  const title = cutAtNextField(
    firstMatch(normalized, [
      /(?:protocol\s*title|study\s*title|full\s*title|title)\s*[:\u2014-]\s*([^.;\n]{10,200})/i,
      /(?:a\s+(?:phase\s+[IVX\d]+[ab]?)[^.;\n]{10,200}?\s+(?:study|trial))/i,
    ]),
    180,
  );
  const phaseRaw = firstMatch(normalized, [
    /phase\s*(I{1,3}[ab]?|IV|\d(?:\/\d)?)\b/i,
    /\b(?:a\s+)?(I{1,3}[ab]?|IV)\b/,
  ]);
  const version = firstMatch(normalized, [
    /(?:protocol\s*)?version\s*(?:number|no\.?)?\s*[:#-]?\s*(v?\d+(?:\.\d+)*)/i,
    /(?:protocol\s*)?amendment\s*(?:number|no\.?)?\s*[:#-]?\s*(v?\d+(?:\.\d+)*)/i,
    /\b(v\d+(?:\.\d+)*)\b/i,
  ]);
  const versionDate = firstMatch(normalized, [
    new RegExp(`(?:version\\s*date|date\\s*of\\s*version|protocol\\s*(?:version\\s*)?date|amendment\\s*date)\\s*[:\\u2014-]?\\s*${DATE_PATTERN}`, "i"),
    new RegExp(`\\b${DATE_PATTERN}`),
  ]);
  const sponsor = cutAtNextField(
    firstMatch(normalized, [/(?:sponsor|sponsored\s*by)\s*[:\u2014-]\s*([^.;\n]{3,120})/i]),
    90,
  );
  const indication = cutAtNextField(
    firstMatch(normalized, [
      /(?:indication|disease\s*(?:area|under\s*study)?|target\s*(?:disease|population))\s*[:\u2014-]\s*([^.;\n]{4,160})/i,
    ]),
    120,
  );
  return {
    fileName: file.name,
    fileSize: file.size,
    protocolNumber,
    title,
    phase: normalizePhase(phaseRaw),
    version,
    versionDate,
    sponsor,
    indication,
    visitTerms: collectVisitTerms(normalized),
  };
};

/** Visit groups of the general (reusable) EDC template — the baseline every new protocol trial starts from. */
export const generalTemplateVisits = (): EdcVisitGroup[] =>
  wyxEdcTemplate.map(group => ({
    name: group.name,
    forms: group.forms.map(form => `${String(form.id).padStart(3, "0")} · ${form.name}`),
  }));

export const generalTemplateSummary = () => ({
  visitGroups: wyxEdcTemplate.length,
  crfCount: wyxEdcTemplateFormCount,
  source: templateSource,
});

/**
 * Build the EDC structure for a brand-new trial from the general template.
 * The library subject carries every template visit group so the trial opens with a
 * complete, reviewable CRF set instead of an empty shell.
 */
export const buildTrialFromProtocol = (metadata: ProtocolMetadata | null): EdcSite[] => {
  const visits = generalTemplateVisits();
  const summary = generalTemplateSummary();
  const label = metadata?.protocolNumber ? `${metadata.protocolNumber} protocol library` : "Protocol library built from the general template";
  return [
    {
      code: "Protocol Library",
      name: `${label} · ${summary.visitGroups} visit groups · ${summary.crfCount} CRFs`,
      subjects: [
        {
          id: "Protocol Visit Library",
          status: "Eligible",
          visits,
        },
      ],
    },
  ];
};

export const loadProtocolRegistry = (): ProtocolRegistration[] => {
  try {
    const saved = window.localStorage.getItem(registryKey);
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const saveProtocolRegistry = (entries: ProtocolRegistration[]) => {
  window.localStorage.setItem(registryKey, JSON.stringify(entries));
};

export const buildRegistration = (
  trial: string,
  metadata: ProtocolMetadata,
  actor: string,
  scope: string[],
): ProtocolRegistration => ({
  id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
  trial,
  fileName: metadata.fileName,
  fileSize: metadata.fileSize,
  uploadedAt: new Date().toISOString(),
  uploadedBy: actor,
  protocolNumber: metadata.protocolNumber,
  title: metadata.title,
  phase: metadata.phase,
  version: metadata.version,
  versionDate: metadata.versionDate,
  sponsor: metadata.sponsor,
  indication: metadata.indication,
  visitTerms: metadata.visitTerms,
  template: generalTemplateSummary(),
  scope,
});

export const formatFileSize = (bytes: number) => {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};
