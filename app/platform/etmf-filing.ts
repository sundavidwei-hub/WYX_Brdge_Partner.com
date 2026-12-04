import { baseTrialName } from "./platform-access";

export type EtmfFiledDoc = {
  id: string;
  name: string;
  originalName: string;
  studyCode: string;
  siteNumber: string;
  subjectNumber: string;
  subjectId: string;
  visit: string;
  form: string;
  filedAt: string;
  filedBy: string;
  size: number;
  dataUrl?: string;
};

export type FilingResult = {
  studyCode: string;
  siteNumber: string;
  subjectNumber: string;
  doc: EtmfFiledDoc;
  createdStudy: boolean;
  createdSite: boolean;
  createdSubject: boolean;
};

const storageKey = "wyx-etmf-study-docs-v1";
const studyCodeMap: Record<string, string> = {
  "EAL-HCC-001": "EAL201",
  "WYX-301": "WYX301",
  WYX: "WYX",
};

export const studyCodeFor = (trial: string) => {
  const base = baseTrialName(trial);
  return studyCodeMap[base] || base.replace(/[^A-Za-z0-9]/g, "").toUpperCase() || "STUDY";
};

export const siteNumberOf = (siteCode: string) => siteCode.match(/\d{3}/)?.[0] || "000";

export const subjectNumberOf = (subjectId: string) => subjectId.match(/(\d{3})$/)?.[1] || "000";

export const filedDocName = (studyCode: string, siteNumber: string, subjectNumber: string) =>
  `${studyCode}-${siteNumber}-${subjectNumber}.pdf`;

export const loadFiledDocs = (): EtmfFiledDoc[] => {
  try {
    const saved = window.localStorage.getItem(storageKey);
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const saveDocs = (docs: EtmfFiledDoc[]) => {
  window.localStorage.setItem(storageKey, JSON.stringify(docs));
};

const readFileAsDataUrl = (file: Blob): Promise<string | undefined> =>
  new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result ? String(reader.result) : undefined);
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });

export const fileVisitDocument = async (options: {
  trial: string;
  site: string;
  subjectId: string;
  visit: string;
  form: string;
  originalName: string;
  filedBy: string;
  file?: Blob;
}): Promise<FilingResult> => {
  const studyCode = studyCodeFor(options.trial);
  const siteNumber = siteNumberOf(options.site);
  const subjectNumber = subjectNumberOf(options.subjectId);
  const docs = loadFiledDocs();
  const sameSubject = docs.filter(doc => doc.studyCode === studyCode && doc.siteNumber === siteNumber && doc.subjectNumber === subjectNumber);
  const version = sameSubject.length + 1;
  const name = version === 1
    ? filedDocName(studyCode, siteNumber, subjectNumber)
    : `${studyCode}-${siteNumber}-${subjectNumber}-${String(version).padStart(2, "0")}.pdf`;
  let dataUrl: string | undefined;
  if (options.file && options.file.size > 0 && options.file.size <= 1_500_000) {
    dataUrl = await readFileAsDataUrl(options.file);
  }
  const doc: EtmfFiledDoc = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    name,
    originalName: options.originalName,
    studyCode,
    siteNumber,
    subjectNumber,
    subjectId: options.subjectId,
    visit: options.visit,
    form: options.form,
    filedAt: new Date().toISOString(),
    filedBy: options.filedBy,
    size: options.file?.size || 0,
    ...(dataUrl ? { dataUrl } : {}),
  };
  const next = [...docs, doc];
  try {
    saveDocs(next);
  } catch {
    try {
      saveDocs(next.map(entry => ({ ...entry, dataUrl: undefined })));
    } catch {
      // storage unavailable — filing metadata cannot be retained in this session
    }
  }
  return {
    studyCode,
    siteNumber,
    subjectNumber,
    doc,
    createdStudy: !docs.some(entry => entry.studyCode === studyCode),
    createdSite: !docs.some(entry => entry.studyCode === studyCode && entry.siteNumber === siteNumber),
    createdSubject: sameSubject.length === 0,
  };
};

export type StudyDocTree = {
  studyCode: string;
  sites: { siteNumber: string; subjects: { subjectNumber: string; subjectId: string; docs: EtmfFiledDoc[] }[] }[];
  total: number;
};

export const buildStudyDocTree = (docs: EtmfFiledDoc[], studyCode: string): StudyDocTree => {
  const studyDocs = docs.filter(doc => doc.studyCode === studyCode);
  const siteNumbers = Array.from(new Set(studyDocs.map(doc => doc.siteNumber))).sort();
  return {
    studyCode,
    total: studyDocs.length,
    sites: siteNumbers.map(siteNumber => {
      const siteDocs = studyDocs.filter(doc => doc.siteNumber === siteNumber);
      const subjectNumbers = Array.from(new Set(siteDocs.map(doc => doc.subjectNumber))).sort();
      return {
        siteNumber,
        subjects: subjectNumbers.map(subjectNumber => {
          const subjectDocs = siteDocs.filter(doc => doc.subjectNumber === subjectNumber);
          return {
            subjectNumber,
            subjectId: subjectDocs[0]?.subjectId || subjectNumber,
            docs: subjectDocs.sort((a, b) => a.filedAt.localeCompare(b.filedAt)),
          };
        }),
      };
    }),
  };
};
