/**
 * CTMS site-level monitoring visit templates.
 *
 * The four general templates are protocol-agnostic and version-controlled. A
 * protocol upload forks them into a trial-specific variant; every generated
 * item keeps its origin so the inspection trail shows what came from the
 * controlled baseline and what came from the protocol.
 */

import type { ProtocolMetadata } from "./protocol-trial";

export type VisitType = "PSV" | "SIV" | "IMV" | "COV";
export type VisitPhase = "Before" | "During" | "After";
export type VisitItemStatus = "Pending" | "Complete" | "Finding" | "Not applicable";
export type VisitReportStatus = "Draft" | "In review" | "Approved" | "Returned";

export type VisitTemplateItem = {
  id: string;
  phase: VisitPhase;
  area: string;
  text: string;
  origin: "general" | "protocol" | "manual";
  version: number;
  addedAt: string;
  addedBy: string;
};

export type VisitTemplate = {
  trial: string;
  version: number;
  source: string;
  protocolNumber: string;
  protocolTitle: string;
  generatedAt: string;
  generatedBy: string;
  items: Record<VisitType, VisitTemplateItem[]>;
  history: { at: string; actor: string; action: string; detail: string }[];
};

export type VisitFinding = {
  status: VisitItemStatus;
  owner: string;
  dueDate: string;
  note: string;
};

export type VisitReport = {
  key: string;
  trial: string;
  assignmentId: string;
  visitType: VisitType;
  status: VisitReportStatus;
  findings: Record<string, VisitFinding>;
  comments: { at: string; actor: string; text: string }[];
  history: { at: string; actor: string; action: string; detail: string }[];
  submittedAt?: string;
  approvedAt?: string;
  updatedAt: string;
  updatedBy: string;
};

export const VISIT_TYPES: VisitType[] = ["PSV", "SIV", "IMV", "COV"];
export const VISIT_PHASES: VisitPhase[] = ["Before", "During", "After"];
export const VISIT_TITLES: Record<VisitType, string> = {
  PSV: "PSV — Pre-Study / Qualification Visit",
  SIV: "SIV — Site Initiation Visit",
  IMV: "IMV — Interim / Routine Monitoring Visit",
  COV: "COV — Site Close-Out Visit",
};

export const GENERAL_TEMPLATE_VERSION = "1.0";
const GENERAL_SOURCE = `WYX general site-visit template v${GENERAL_TEMPLATE_VERSION}`;
const TEMPLATE_KEY = "wyx-ctms-visit-template-v1";
const REPORT_KEY = "wyx-ctms-visit-reports-v1";
const RENAME_AUDIT_KEY = "wyx-trial-rename-audit-v1";
export const VISIT_CHANGE_EVENT = "wyx-ctms-visit-change";

type Seed = [VisitPhase, string, string];

const seeds: Record<VisitType, Seed[]> = {
  PSV: [
    ["Before", "Qualification", "Confirm PI and institution registration/qualification for the indication"],
    ["Before", "Documents", "Send CDA, protocol synopsis and IB; obtain signed CDA before sharing the full protocol"],
    ["Before", "Training", "Complete PSV training (protocol, IB, checklist, PSV deck)"],
    ["Before", "Visit setup", "Send a Visit Confirmation Letter with agenda, date/time, attendees and documents to be collected"],
    ["Before", "Site preparation", "Ask the site to pre-prepare CVs, GCP certificates, patient volume data and competing-study information"],
    ["During", "Team & credentials", "Verify PI/Sub-I/nurse/CRC CVs, GCP certificates, licences, prior indication experience and inspection history"],
    ["During", "Patient supply", "Verify monthly clinic volume, eligible-patient estimate, recruitment channels, competing protocols and phase"],
    ["During", "Facilities", "Verify locked document cabinet, IMP fridge with temperature monitoring and calibration, centrifuge and sample handling space"],
    ["During", "Laboratory", "Verify protocol-specified tests, reference ranges, report turnaround, accreditation and certificates"],
    ["During", "Source data", "Verify paper vs. electronic source, HIS/EMR read-only access, certified copy acceptance and audit trail availability"],
    ["During", "IMP handling", "Verify pharmacy willingness to manage, receipt/dispense/return process and temperature-excursion plan"],
    ["During", "Governance", "Verify site initiation, contract and EC submission workflows and timelines, fees and EC meeting frequency"],
    ["During", "Informed consent", "Verify private space, who will consent and how the process is documented"],
    ["After", "Report", "Complete the PSV/Qualification Visit Report — factual, with no subjective commentary"],
    ["After", "Follow-up", "Send a Follow-Up Letter answering site questions and listing outstanding items"],
    ["After", "Selection", "Issue the Site Selection Notification (selected or not) to the PI"],
    ["After", "Handover", "Hand over to the start-up team with a Site Handover Checklist"],
  ],
  SIV: [
    ["Before", "Approvals", "Confirm signed PSV documents, EC approval and member list, main + CRC agreements and first payment received"],
    ["Before", "ISF", "Confirm site ISF established and pre-start QC complete"],
    ["Before", "Equipment", "Ship and confirm receipt of equipment/supplies (fridge, thermometer, scales, printer, cabinets); collect calibration certificates"],
    ["Before", "Pharmacy", "Train and delegate the pharmacist; confirm IMP shipment, storage location and receiving process"],
    ["Before", "Systems", "Open and test EDC and IWRS accounts for all users; verify network access"],
    ["Before", "Credentials", "Collect CVs, GCP, licences, lab reference ranges and lab accreditation"],
    ["Before", "Attendees", "Send SIV agenda and invitation; confirm PI, Sub-Is, nurses, pharmacy, lab and CRC attend"],
    ["During", "Welcome", "Welcome, introductions and sign-in sheet"],
    ["During", "Study overview", "Study overview: background, objectives, design, endpoints and timeline"],
    ["During", "Protocol training", "Protocol training: eligibility criteria, visit schedule and procedures"],
    ["During", "Informed consent", "Informed consent process, emphasising the current approved ICF version"],
    ["During", "IMP management", "IMP management: receipt, storage, dispensing, accountability and return"],
    ["During", "Samples", "Sample collection, processing, storage and shipping"],
    ["During", "Safety reporting", "AE/SAE definitions, timelines and escalation contacts"],
    ["During", "Data", "Data entry, source documentation, query resolution and audit trail"],
    ["During", "Monitoring", "Monitoring plan, audit readiness and delegation of authority"],
    ["During", "Close", "Q&A, then collect sign-in, training log and delegation log signatures"],
    ["After", "Report", "Draft the SIV report, Q&A log and follow-up letter within the required window"],
    ["After", "Filing", "Confirm IMP received and logged; confirm all training records and credentials filed to TMF"],
    ["After", "Readiness", "Resolve all open items before first-patient-in and confirm the enrolment plan with the PI"],
  ],
  IMV: [
    ["Before", "Scheduling", "Schedule with site, pharmacy and institution per their access requirements"],
    ["Before", "Prior findings", "Confirm all previous findings are closed and bring the open-issue log"],
    ["Before", "Tools", "Prepare current protocol, MedDRA/CTCAE reference and documents due for ISF filing"],
    ["Before", "Source readiness", "Ask the CRC to confirm EDC entry status and prepare source documents for SDV"],
    ["During", "Credentials & delegation", "Verify current qualifications, PI registration status and delegation log against actual duties"],
    ["During", "Equipment", "Verify calibration/maintenance records and lab accreditation are current"],
    ["During", "Informed consent", "Verify correct approved version, signature dates before any study procedure and documented process"],
    ["During", "Eligibility", "Verify every enrolled subject meets all inclusion/exclusion criteria"],
    ["During", "Source data", "Perform SDV/SDR per monitoring plan; verify source-to-CRF consistency, timely legible recording and ALCOA+"],
    ["During", "Safety", "Verify AE/SAE identification, recording and reporting within required timelines, with follow-up to resolution"],
    ["During", "Protocol deviations", "Verify deviations are identified, documented, reported and trended"],
    ["During", "IMP", "Verify receipt, storage conditions, temperature logs, dispensing, return and reconciliation"],
    ["During", "Supplies", "Verify sufficient stock, valid expiry dates and kit accountability"],
    ["During", "ISF / TMF", "Verify files are current and complete, with originals vs. certified copies correct"],
    ["During", "Prior findings", "Verify all previous findings are closed with documented CAPA"],
    ["After", "Report", "Complete the Monitoring Visit Report promptly: date/location, CRA, personnel met, activities, findings, deviations, actions and next visit plan"],
    ["After", "Follow-up", "Send the follow-up letter to the PI with findings and required support"],
    ["After", "Filing", "Upload scanned documents to eTMF and update CTMS and the next visit plan"],
    ["After", "Retraining", "Re-train the team where repeated or major issues occurred"],
  ],
  COV: [
    ["Before", "Authorisation", "Obtain written close-out authorisation from the project manager"],
    ["Before", "Review", "Review all prior monitoring reports, deviation lists and issue logs; resolve as much as possible in advance"],
    ["Before", "Requirements", "Confirm institution close-out QC/audit, archiving, final payment and EC closure requirements"],
    ["Before", "TMF", "Confirm site-level TMF completeness and reconcile against the ISF"],
    ["Before", "Visit setup", "Send the COV Confirmation Letter"],
    ["During", "Subjects", "Confirm all subjects completed the final visit in the protocol window; document withdrawals/lost to follow-up and safety follow-up"],
    ["During", "Data", "Confirm final SDV, complete CRFs, resolved and investigator-confirmed queries, and integrated external data"],
    ["During", "Safety", "Confirm all AE/SAE/AESI reported and followed to appropriate status; agree a plan for unresolved events"],
    ["During", "IMP", "Reconcile receipt, dispensing, return and destruction; verify temperature/excursion records and destruction certificates"],
    ["During", "Samples", "Verify sample quantity, status, custody and transfer records are consistent"],
    ["During", "Documents", "Verify ISF/TMF complete, versions correct and process reconstructable; no subject-identifying files removed from site"],
    ["During", "Governance", "Verify EC closure submitted and approved, and institution archiving completed per retention requirements"],
    ["During", "Financial", "Reconcile final payment (observation fees, subject tests, compensation, management fees, taxes) and collect invoices"],
    ["During", "Responsibilities", "PI confirms record retention, inspection notification duty and publication approval process"],
    ["After", "Report", "Complete the COV report and follow-up letter"],
    ["After", "Notifications", "Send the Study Completion Notification and thank-you letter to the investigator and EC"],
    ["After", "Retention", "Confirm record retention period and archiving location in writing"],
    ["After", "Inspection readiness", "Maintain contact for CSR filing and future inspection requests"],
  ],
};

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const generalItems = (): Record<VisitType, VisitTemplateItem[]> => {
  const now = new Date().toISOString();
  const result = {} as Record<VisitType, VisitTemplateItem[]>;
  for (const visitType of VISIT_TYPES) {
    result[visitType] = seeds[visitType].map(([phase, area, text], index) => ({
      id: `${visitType}-G-${String(index + 1).padStart(2, "0")}`,
      phase,
      area,
      text,
      origin: "general" as const,
      version: 1,
      addedAt: now,
      addedBy: "SYSTEM",
    }));
  }
  return result;
};

export const generalVisitTemplate = (trial: string): VisitTemplate => ({
  trial,
  version: 1,
  source: GENERAL_SOURCE,
  protocolNumber: "",
  protocolTitle: "",
  generatedAt: "",
  generatedBy: "SYSTEM",
  items: generalItems(),
  history: [{ at: new Date().toISOString(), actor: "SYSTEM", action: "GENERAL TEMPLATE", detail: `${GENERAL_SOURCE} applied to ${VISIT_TYPES.length} visit types` }],
});

type RenameEntry = { oldName?: string; newName?: string };
const renameAudit = (): RenameEntry[] => {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(RENAME_AUDIT_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const renamedTrial = (name: string, audit: RenameEntry[]) =>
  audit.reduce((current, entry) => (entry.oldName && current === entry.oldName ? entry.newName || current : current), name);

const readJson = <T,>(key: string, fallback: T): T => {
  if (typeof window === "undefined") return fallback;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) || "null");
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
};

const writeJson = (key: string, value: unknown) => {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new Event(VISIT_CHANGE_EVENT));
};

export const loadVisitTemplates = (): VisitTemplate[] => {
  const stored = readJson<VisitTemplate[]>(TEMPLATE_KEY, []);
  const audit = renameAudit();
  return stored.map(template => ({
    ...template,
    trial: renamedTrial(template.trial, audit),
    history: template.history || [],
  }));
};

export const getVisitTemplate = (trial: string): VisitTemplate =>
  clone(loadVisitTemplates().find(template => template.trial === trial) || generalVisitTemplate(trial));

export const protocolSpecificItems = (
  metadata: Pick<ProtocolMetadata, "protocolNumber" | "title" | "indication" | "phase" | "visitTerms">,
  actor: string,
  version: number,
): Record<VisitType, VisitTemplateItem[]> => {
  const at = new Date().toISOString();
  const result = {} as Record<VisitType, VisitTemplateItem[]>;
  for (const visitType of VISIT_TYPES) result[visitType] = [];

  const add = (visitType: VisitType, phase: VisitPhase, area: string, text: string) => {
    result[visitType].push({
      id: `${visitType}-P-${String(result[visitType].length + 1).padStart(2, "0")}-v${version}`,
      phase,
      area,
      text,
      origin: "protocol",
      version,
      addedAt: at,
      addedBy: actor.toUpperCase(),
    });
  };

  const indication = metadata.indication || metadata.title || "";
  const visitTerms = (metadata.visitTerms || []).slice(0, 12);
  for (const term of visitTerms) {
    const lower = term.toLowerCase();
    if (/screening|baseline/.test(lower)) {
      add("PSV", "Before", "Protocol schedule", `Assess ${term} procedures, staffing and source-document readiness at qualification.`);
      add("IMV", "Before", "Protocol schedule", `Confirm ${term} data and source documents are ready for review at monitoring.`);
    } else if (/end of treatment|end of study|safety follow|survival follow|follow-?up/.test(lower)) {
      add("COV", "During", "Protocol schedule", `Verify ${term} close-out documentation, unresolved safety follow-up and data completion.`);
    } else {
      add("IMV", "During", "Protocol schedule", `Verify ${term} procedures, source data and safety assessments against the approved protocol.`);
    }
  }

  if (/oncolog|cancer|tumor|tumour|carcinoma|neoplasm|lymphoma|leukemia/i.test(indication)) {
    add("PSV", "During", "Indication capability", "Confirm investigator experience and response-assessment workflow for the oncology indication.");
    add("IMV", "During", "Source data", "Verify RECIST 1.1 assessment training, imaging documentation and objective response records.");
  }
  if (/gene|genetic|mutation|biomarker|molecular|her2|egfr|alk|ros1|brca|pd-l1/i.test(`${indication} ${metadata.title}`)) {
    add("PSV", "During", "Laboratory", "Confirm protocol-specified gene/biomarker testing workflow, sample handling and reporting turnaround.");
    add("IMV", "During", "Eligibility", "Verify biomarker or gene-testing results are documented before treatment/randomisation as required by the protocol.");
  }
  if (/phase iii|phase iiib|phase iiia/i.test(metadata.phase || "")) {
    add("IMV", "During", "Governance", "Verify Phase III protocol-compliance checks and deviation trending are operating at every monitoring visit.");
  }
  return result;
};

export const saveProtocolVisitTemplate = (trial: string, metadata: ProtocolMetadata, actor: string): VisitTemplate => {
  const templates = loadVisitTemplates();
  const index = templates.findIndex(template => template.trial === trial);
  const base = index >= 0 ? clone(templates[index]) : generalVisitTemplate(trial);
  const version = base.version + 1;
  const generated = protocolSpecificItems(metadata, actor, version);
  const known = new Set(
    VISIT_TYPES.flatMap(visitType => base.items[visitType]?.map(item => `${visitType}:${item.text.toLowerCase()}`) || []),
  );

  for (const visitType of VISIT_TYPES) {
    base.items[visitType] = [...(base.items[visitType] || [])];
    for (const item of generated[visitType]) {
      const key = `${visitType}:${item.text.toLowerCase()}`;
      if (known.has(key)) continue;
      known.add(key);
      base.items[visitType].push(item);
    }
  }
  base.version = version;
  base.source = `Protocol fork v${version} · ${metadata.protocolNumber || metadata.fileName}`;
  base.protocolNumber = metadata.protocolNumber;
  base.protocolTitle = metadata.title;
  base.generatedAt = new Date().toISOString();
  base.generatedBy = actor.toUpperCase();
  base.history.push({
    at: base.generatedAt,
    actor: actor.toUpperCase(),
    action: `PROTOCOL FORK v${version}`,
    detail: `${metadata.fileName} · ${generatedPSVCount(generated)} items generated across PSV/SIV/IMV/COV`,
  });

  const next = index >= 0
    ? templates.map((template, position) => (position === index ? base : template))
    : [...templates, base];
  writeJson(TEMPLATE_KEY, next);
  return base;
};

function generatedPSVCount(generated: Record<VisitType, VisitTemplateItem[]>): number {
  return VISIT_TYPES.reduce((sum, visitType) => sum + generated[visitType].length, 0);
}

export const addManualVisitItem = (
  trial: string,
  visitType: VisitType,
  phase: VisitPhase,
  area: string,
  text: string,
  actor: string,
): VisitTemplate | null => {
  const cleanText = text.trim().replace(/\s+/g, " ");
  const cleanArea = area.trim().replace(/\s+/g, " ") || "Trial-specific";
  if (!cleanText) return null;
  const templates = loadVisitTemplates();
  const index = templates.findIndex(template => template.trial === trial);
  const base = index >= 0 ? clone(templates[index]) : generalVisitTemplate(trial);
  const version = base.version + 1;
  const at = new Date().toISOString();
  base.items[visitType] = [
    ...(base.items[visitType] || []),
    {
      id: `${visitType}-M-${Date.now().toString(36)}-v${version}`,
      phase,
      area: cleanArea,
      text: cleanText,
      origin: "manual",
      version,
      addedAt: at,
      addedBy: actor.toUpperCase(),
    },
  ];
  base.version = version;
  base.source = `Trial-specific fork v${version} · manual addition`;
  base.generatedAt = at;
  base.generatedBy = actor.toUpperCase();
  base.history.push({
    at,
    actor: actor.toUpperCase(),
    action: `MANUAL FORK v${version}`,
    detail: `${visitType} / ${phase} · ${cleanArea} · ${cleanText.slice(0, 100)}`,
  });
  const next = index >= 0
    ? templates.map((template, position) => (position === index ? base : template))
    : [...templates, base];
  writeJson(TEMPLATE_KEY, next);
  return base;
};

export const reportKey = (trial: string, assignmentId: string, visitType: VisitType) =>
  `${trial}/${assignmentId}/${visitType}`;

export const loadVisitReports = (): VisitReport[] => {
  const stored = readJson<VisitReport[]>(REPORT_KEY, []);
  const audit = renameAudit();
  return stored.map(report => {
    const trial = renamedTrial(report.trial, audit);
    const prefix = `${report.trial}/`;
    return {
      ...report,
      trial,
      key: report.key.startsWith(prefix) ? `${trial}/${report.key.slice(prefix.length)}` : report.key,
      findings: report.findings || {},
      comments: report.comments || [],
      history: report.history || [],
    };
  });
};

export const getVisitReport = (trial: string, assignmentId: string, visitType: VisitType): VisitReport => {
  const key = reportKey(trial, assignmentId, visitType);
  const found = loadVisitReports().find(report => report.key === key);
  if (found) return clone(found);
  const now = new Date().toISOString();
  return {
    key,
    trial,
    assignmentId,
    visitType,
    status: "Draft",
    findings: {},
    comments: [],
    history: [{ at: now, actor: "SYSTEM", action: "REPORT CREATED", detail: `${visitType} report for ${assignmentId}` }],
    updatedAt: now,
    updatedBy: "SYSTEM",
  };
};

export const saveVisitReport = (report: VisitReport, actor: string): VisitReport => {
  const nextReport: VisitReport = {
    ...report,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.toUpperCase(),
  };
  const reports = loadVisitReports();
  const index = reports.findIndex(item => item.key === nextReport.key);
  const next = index >= 0
    ? reports.map((item, position) => (position === index ? nextReport : item))
    : [...reports, nextReport];
  writeJson(REPORT_KEY, next);
  return nextReport;
};
