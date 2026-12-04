"use client";

import { useEffect, useMemo, useState } from "react";
import LymphomaAssessment from "./lymphoma-assessment";
import { PhysicalExamForm, VisitCompletionWorkflow } from "./master-edc-workflow";
import { ItemQueryButton, queriesFor, type EdcQuery } from "./edc-item-query";
import { fileVisitDocument, type FilingResult } from "./etmf-filing";
import { extractLabValues, extractPdfText } from "./pdf-extract";
import { visitPdfControlStatus } from "./visit-pdf-controls";
import { baseTrialName } from "./platform-access";

type SelectedEdc = {
  site: string;
  subject: string;
  visit: string;
  form: string;
};

export type ScreeningRecord = {
  demographics: { initials: string; birthDate: string; sex: string; race: string; ethnicity: string };
  criteriaAnswers: Record<number, "Yes" | "No">;
  criteriaComments: Record<number, string>;
  medicalComment: string;
};

type Props = {
  selected: SelectedEdc;
  trial: string;
  role: string;
  initialWorkflow?: string;
  onWorkflowChange?: (workflow: string) => void;
  onEligibilityApproved?: () => void;
  screeningRecord?: ScreeningRecord;
  onScreeningSave?: (record: ScreeningRecord) => void;
  availableVisits?: string[];
  onOpenVisit?: (visit: string) => void;
  onCreateUnscheduled?: (date: string, reason: string, assessments: string[]) => void;
  onDiscontinue?: (reason: string) => void;
  onOpenEtmf?: () => void;
};

type RangeDefinition = {
  label: string;
  unit: string;
  low?: number;
  high?: number;
};

type TargetLesion = {
  id: number;
  site: string;
  description: string;
  lymphNode: string;
  longDiameter: number;
  shortDiameter: number;
  status: string;
};

type OtherLesion = {
  id: number;
  site: string;
  description: string;
  status: string;
};

type LogRecord = {
  id: number;
  term: string;
  status: string;
  grade: string;
  onset: string;
  serious: string;
  relationship: string;
  action: string;
  outcome: string;
  comment: string;
  reviewComments?: string[];
  details?: Record<string, unknown>;
};

type AuditEvent = {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  recordId: number;
  detail: string;
};

const ranges: Record<string, RangeDefinition[]> = {
  vital: [
    { label: "Systolic BP", unit: "mmHg", low: 90, high: 140 },
    { label: "Diastolic BP", unit: "mmHg", low: 60, high: 90 },
    { label: "Pulse", unit: "beats/min", low: 60, high: 100 },
    { label: "Temperature", unit: "°C", low: 36, high: 37.5 },
    { label: "Respiratory Rate", unit: "breaths/min", low: 12, high: 20 },
    { label: "BMI", unit: "kg/m²", low: 18.5, high: 30 },
  ],
  hematology: [
    { label: "HGB", unit: "g/dL", low: 11.5, high: 17.5 },
    { label: "RBC", unit: "x10⁶/µL", low: 4.2, high: 5.8 },
    { label: "HCT", unit: "%", low: 35, high: 50 },
    { label: "WBC", unit: "x10³/µL", low: 3.5, high: 10.5 },
    { label: "ANC", unit: "x10³/µL", low: 1.5, high: 8 },
    { label: "Lymphocytes", unit: "x10³/µL", low: 1, high: 4.8 },
    { label: "Platelets", unit: "x10³/µL", low: 150, high: 400 },
    { label: "Monocytes", unit: "x10³/µL", low: .1, high: .8 },
    { label: "Eosinophils", unit: "x10³/µL", low: .02, high: .5 },
    { label: "Basophils", unit: "x10³/µL", low: .01, high: .1 },
  ],
  chemistry: [
    { label: "Creatinine", unit: "mg/dL", low: 0.6, high: 1.2 },
    { label: "BUN", unit: "mg/dL", low: 7, high: 20 },
    { label: "Bicarbonate", unit: "mmol/L", low: 22, high: 28 },
    { label: "Total CO2", unit: "mmol/L", low: 22, high: 28 },
    { label: "Urea", unit: "mg/dL", low: 7, high: 20 },
    { label: "Total Protein", unit: "g/dL", low: 6, high: 8 },
    { label: "Albumin", unit: "g/dL", low: 3.5, high: 5 },
    { label: "Direct Bilirubin", unit: "mg/dL", low: 0, high: .4 },
    { label: "Total Bilirubin", unit: "mg/dL", low: 0.1, high: 1.2 },
    { label: "ALP", unit: "U/L", low: 30, high: 120 },
    { label: "LDH", unit: "U/L", low: 100, high: 200 },
    { label: "AST", unit: "U/L", low: 10, high: 40 },
    { label: "ALT", unit: "U/L", low: 10, high: 40 },
    { label: "Total Cholesterol", unit: "mg/dL", low: 0, high: 200 },
    { label: "Glucose", unit: "mg/dL", low: 70, high: 100 },
    { label: "Sodium", unit: "mmol/L", low: 136, high: 145 },
    { label: "Potassium", unit: "mmol/L", low: 3.5, high: 5 },
    { label: "Chloride", unit: "mmol/L", low: 98, high: 106 },
    { label: "Calcium", unit: "mg/dL", low: 8.5, high: 10.5 },
    { label: "Phosphorus", unit: "mg/dL", low: 2.5, high: 4.5 },
    { label: "Magnesium", unit: "mg/dL", low: 1.8, high: 2.5 },
  ],
  coagulation: [
    { label: "INR", unit: "", low: 0.8, high: 1.2 },
    { label: "PT", unit: "seconds", low: 10, high: 13 },
    { label: "APTT", unit: "seconds", low: 25, high: 35 },
    { label: "TT", unit: "seconds", low: 14, high: 20 },
    { label: "Fibrinogen", unit: "mg/dL", low: 200, high: 400 },
  ],
  urinalysis: [
    { label: "Urine RBC", unit: "cells/µL", low: 0, high: 5 },
    { label: "Urine WBC", unit: "cells/µL", low: 0, high: 5 },
    { label: "Specific Gravity", unit: "", low: 1.005, high: 1.03 },
    { label: "pH", unit: "", low: 4.5, high: 8 },
  ],
};

const logForms = [
  "Medical History",
  "Medical Conditions",
  "Treatment Log",
  "Medication",
  "Oncology Treatment",
  "Subsequent Therapy",
  "Adverse Event",
  "Non-Drug Therapy",
  "Tumor Assessment",
  "Lymphoma Assessment",
];

const formKind = (form: string) => {
  const value = form.toLowerCase();
  if (value.includes("vital")) return "vital";
  if (value.includes("cbc") || value.includes("hematology")) return "hematology";
  if (value.includes("chemistry")) return "chemistry";
  if (value.includes("coagulation")) return "coagulation";
  if (value.includes("urinalysis")) return "urinalysis";
  return "";
};

const isEligibility = (selected: SelectedEdc) =>
  selected.form.includes("Screening:") ||
  selected.form.includes("Inclusion") ||
  selected.form.includes("Eligibility") ||
  selected.form.includes("Medical Monitor");

const isLog = (form: string) => logForms.some(label => form.includes(label));

export default function EnhancedEdcCrf({ selected, trial, role, initialWorkflow = "Draft", onWorkflowChange, onEligibilityApproved, screeningRecord, onScreeningSave, availableVisits = [], onOpenVisit, onCreateUnscheduled, onDiscontinue, onOpenEtmf }: Props) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [formQueries, setFormQueries] = useState<EdcQuery[]>([]);
  const [queryRevision, setQueryRevision] = useState(0);
  const [extracting, setExtracting] = useState(false);
  const [extraction, setExtraction] = useState<{ fileName: string; filled: { label: string; value: string }[]; at: string } | null>(null);
  const [filing, setFiling] = useState<FilingResult | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [records, setRecords] = useState<LogRecord[]>([]);
  const [deletedRecords,setDeletedRecords]=useState<LogRecord[]>([]);
  const [auditEvents,setAuditEvents]=useState<AuditEvent[]>([]);
  const [reviewDrafts,setReviewDrafts]=useState<Record<number,string>>({});
  const [logSavedAt,setLogSavedAt]=useState("");
  const [aeEditorOpen,setAeEditorOpen]=useState(false);
  const [aeValidationMessage,setAeValidationMessage]=useState("");
  const [selectedRecordId,setSelectedRecordId]=useState<number|null>(null);
  const [editingAeId,setEditingAeId]=useState<number|null>(null);
  const [draftTerm, setDraftTerm] = useState("");
  const [draftGrade, setDraftGrade] = useState("1");
  const emptyAeDetail = { onset: "", ongoing: "Yes", resolution: "", infusionReaction:"No", immuneRelated:"No", worstGradeDate:"", serious: "No", saeTypes:[] as string[], relationship: "Not related", action: "None", otherActions:"None", outcome: "Ongoing", sequelae:"", comment: "", hospitalization: "No", hospitalName:"", admissionDate:"", dischargeDate:"", hospitalizationReason:"", lifeThreatening: "No", disability:"No", congenital:"No", death: "No", deathDate:"", deathCause:"", autopsy:"No", autopsyFindings:"", otherSerious:"", expectedness:"Expected", susar:"No", awarenessDateTime:"", reporterName:"", reporterRole:"CRC", narrative:"", followUpRequired:"No", followUpDate:"", pvSyncStatus:"Not synchronized" };
  const [aeDetail, setAeDetail] = useState(emptyAeDetail);
  const emptyMedication = { type: "Current", category: "Prescription", atc: "", dose: "", unit: "mg", unitOther: "", frequency: "Once daily", frequencyOther: "", route: "Oral", routeOther: "", start: "", ongoing: "Yes", end: "", indication1: "Treat Medical History", indication1Detail: "", indication2: "None", indication2Detail: "", aeLink: "", mhLink: "", prescriber: "", specialty: "Oncology", prescriptionSite: "Study Site", source: "Commercial", stopReason: "", capturedAt: "Screening", capturedBy: "", capturedDate: "", verified: "No", verifiedDate: "", comments: "", attachment: "" };
  const [medication, setMedication] = useState(emptyMedication);
  const emptyTherapy = { category: "Systemic Therapy", setting: "Adjuvant", line: "1", regimen: "", agents: "", indication: "", start: "", ongoing: "No", end: "", cycles: "", dose: "", unit: "mg", frequency: "", route: "Intravenous", radiationSite: "", totalDose: "", surgeryProcedure: "", surgerySite: "", bestResponse: "Not evaluated", progressionDate: "", stopReason: "", linkedTumor: "", linkedAe: "", facility: "", treatingPhysician: "", capturedAt: "Screening", verified: "No", verifiedDate: "", document: "", comments: "" };
  const [therapy, setTherapy] = useState(emptyTherapy);
  const [tumorMeta, setTumorMeta] = useState({ performed: "Yes", reason: "", date: "", timepoint: "Screening / Baseline", method: "Contrast-enhanced CT", baselineSum: "", nadirSum: "", comments: "" });
  const [targetLesions, setTargetLesions] = useState<TargetLesion[]>([]);
  const [nonTargetLesions, setNonTargetLesions] = useState<OtherLesion[]>([]);
  const [newLesions, setNewLesions] = useState<OtherLesion[]>([]);
  const [targetDraft, setTargetDraft] = useState({ site: "Liver", description: "", lymphNode: "No", longDiameter: "", shortDiameter: "", status: "Present and Measurable" });
  const [otherDraft, setOtherDraft] = useState({ type: "Non-Target", site: "Liver", description: "", status: "Present" });
  const [workflow, setWorkflow] = useState(initialWorkflow);
  const [demographics, setDemographics] = useState({ initials: "", birthDate: "", sex: "", race: "", ethnicity: "" });
  const [criteriaAnswers, setCriteriaAnswers] = useState<Record<number, "Yes" | "No">>({});
  const [criteriaComments, setCriteriaComments] = useState<Record<number, string>>({});
  const [medicalComment, setMedicalComment] = useState("");
  const [uploadedFile, setUploadedFile] = useState("");
  const [labContext,setLabContext]=useState({age:"",weight:"",sex:"Male"});
  const kind = formKind(selected.form);
  const isAeForm = selected.form.includes("Adverse Event");
  const isMedicationForm = selected.form.includes("Medication");
  const isTherapyForm = selected.form.includes("Previous Oncology Treatment") || selected.form.includes("Subsequent Therapy");
  const isTumorForm = selected.form.includes("Tumor Assessment");
  const isLymphomaForm = selected.form.includes("Lymphoma Assessment");
  const isPhysicalExamForm = selected.form.includes("Physical Examination") || selected.form.includes("ECOG Performance");
  const therapyPhase = selected.form.includes("Previous") ? "Previous Oncology Treatment" : "Subsequent Therapy";
  const rangeRows = useMemo(() => ranges[kind] || [], [kind]);
  const canEditLog=role==="crc";
  const canEditAe=role==="crc";
  const canSoftDeleteAe=role==="crc"||role==="admin";
  const canEditCurrentLog=isAeForm?canEditAe:canEditLog;
  const logStorageKey=`wyx-subject-log/${trial}/${selected.subject}/${selected.form.replace(/[^a-z0-9]+/gi,"-").toLowerCase()}`;

  useEffect(() => {
    const storedHeight=typeof window!=="undefined"?window.localStorage.getItem(`wyx-height/${trial}/${selected.subject}`)||"":"";
    setValues(storedHeight?{Height:storedHeight}:{});
    try {
      const savedLog=window.localStorage.getItem(logStorageKey);
      const parsed=savedLog?JSON.parse(savedLog):{};
      setRecords(parsed.records||[]);
      setDeletedRecords(parsed.deletedRecords||[]);
      setAuditEvents(parsed.auditEvents||[]);
      setLogSavedAt(parsed.savedAt||"");
    } catch {setRecords([]);setDeletedRecords([]);setAuditEvents([]);setLogSavedAt("");}
    setReviewDrafts({});
    setDraftTerm("");
    setAeEditorOpen(false);
    setAeValidationMessage("");
    setSelectedRecordId(null);
    setEditingAeId(null);
    setAeDetail(emptyAeDetail);
    setMedication(emptyMedication);
    setTherapy(emptyTherapy);
    setTumorMeta({ performed: "Yes", reason: "", date: "", timepoint: "Screening / Baseline", method: "Contrast-enhanced CT", baselineSum: "", nadirSum: "", comments: "" });
    setTargetLesions([]);
    setNonTargetLesions([]);
    setNewLesions([]);
    setWorkflow(initialWorkflow);
    setDemographics(screeningRecord?.demographics || { initials: "", birthDate: "", sex: "", race: "", ethnicity: "" });
    setCriteriaAnswers(screeningRecord?.criteriaAnswers || {});
    setCriteriaComments(screeningRecord?.criteriaComments || {});
    setMedicalComment(screeningRecord?.medicalComment || "");
    setUploadedFile("");
    setLabContext({age:"",weight:"",sex:"Male"});
  }, [selected.site, selected.subject, selected.visit, selected.form, trial, initialWorkflow, screeningRecord, logStorageKey]);

  useEffect(() => {
    setFormQueries(queriesFor(trial, selected.subject, selected.form));
  }, [queryRevision, trial, selected.subject, selected.form]);

  const visitPdf = visitPdfControlStatus(trial, role, selected.site);

  const handleVisitSourceUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploadedFile(file.name);
    setExtracting(true);
    setUploadError("");
    setExtraction(null);
    setFiling(null);
    try {
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      let filled: { label: string; value: string }[] = [];
      if (isPdf) {
        const text = await extractPdfText(file);
        filled = extractLabValues(text, kind === "vital" ? ["Height", "Weight", ...rangeRows.map(row => row.label)] : rangeRows.map(row => row.label));
      } else {
        setUploadError("Only PDF documents are extracted automatically. Other file types are attached for source verification only.");
      }
      setValues(current => {
        const next = { ...current };
        for (const item of filled) {
          if (item.label === "BMI") continue;
          next[item.label] = item.value;
        }
        return next;
      });
      setExtraction({ fileName: file.name, filled, at: new Date().toLocaleString() });
      const filed = await fileVisitDocument({ trial, site: selected.site, subjectId: selected.subject, visit: selected.visit, form: selected.form, originalName: file.name, filedBy: role.toUpperCase(), file });
      setFiling(filed);
    } catch (error) {
      setUploadError(error instanceof Error ? `PDF processing failed: ${error.message}` : "PDF processing failed. Attach the document for source verification and contact the administrator.");
    } finally {
      setExtracting(false);
    }
  };

  const changeWorkflow = (next: string) => {
    setWorkflow(next);
    onWorkflowChange?.(next);
  };
  const saveScreening = (comment = medicalComment) => onScreeningSave?.({ demographics, criteriaAnswers, criteriaComments, medicalComment: comment });
  const saveSubjectLog = (nextRecords=records,nextDeletedRecords=deletedRecords,nextAuditEvents=auditEvents) => {
    const savedAt=new Date().toLocaleString();
    window.localStorage.setItem(logStorageKey,JSON.stringify({records:nextRecords,deletedRecords:nextDeletedRecords,auditEvents:nextAuditEvents,savedAt,subject:selected.subject,site:selected.site,trial,form:selected.form}));
    setLogSavedAt(savedAt);
  };
  const auditEvent=(action:string,recordId:number,detail:string):AuditEvent=>({id:`${Date.now()}-${Math.random().toString(16).slice(2)}`,timestamp:new Date().toISOString(),actor:role.toUpperCase(),action,recordId,detail});
  const addReviewComment=(recordId:number)=>{
    const note=reviewDrafts[recordId]?.trim();
    if(!note)return;
    const next=records.map(record=>record.id===recordId?{...record,reviewComments:[...(record.reviewComments||[]),`${role.toUpperCase()}: ${note}`]}:record);
    const nextAudit=[...auditEvents,auditEvent("COMMENT / QUERY",recordId,note)];
    setRecords(next);setAuditEvents(nextAudit);setReviewDrafts(current=>({...current,[recordId]:""}));saveSubjectLog(next,deletedRecords,nextAudit);
  };
  const toggleSaeType=(type:string)=>setAeDetail(current=>({...current,saeTypes:current.saeTypes.includes(type)?current.saeTypes.filter(item=>item!==type):[...current.saeTypes,type]}));

  const addRecord = () => {
    if (!draftTerm.trim() || (isAeForm && (!aeDetail.onset || !aeDetail.worstGradeDate || (aeDetail.serious==="Yes"&&(!aeDetail.saeTypes.length||!aeDetail.awarenessDateTime||!aeDetail.narrative))))) return;
    setRecords(current => [
      ...current,
      { id: Math.max(0, ...current.map(record => record.id)) + 1, term: draftTerm.trim(), status: aeDetail.ongoing === "Yes" ? "Ongoing" : aeDetail.outcome, grade: draftGrade, onset: aeDetail.onset, serious: aeDetail.serious, relationship: aeDetail.relationship, action: aeDetail.action, outcome: aeDetail.outcome, comment: aeDetail.comment, details:{...aeDetail,pvSyncStatus:aeDetail.serious==="Yes"||aeDetail.susar==="Yes"?"Ready for PV synchronization":"EDC only"} },
    ]);
    setDraftTerm("");
  };
  const saveAeRecord = () => {
    const missing = [
      !draftTerm.trim() && "AE term",
      !aeDetail.onset && "onset date",
      !aeDetail.worstGradeDate && "date of worst grade",
      aeDetail.serious==="Yes"&&!aeDetail.saeTypes.length && "seriousness criterion",
      aeDetail.serious==="Yes"&&!aeDetail.awarenessDateTime && "awareness date/time",
      aeDetail.serious==="Yes"&&!aeDetail.narrative && "SAE narrative",
    ].filter(Boolean);
    if (missing.length) {
      setAeValidationMessage(`Complete required field${missing.length===1?"":"s"}: ${missing.join(", ")}.`);
      return;
    }
    const recordId=editingAeId??Math.max(0, ...records.map(record => record.id)) + 1;
    const previous=records.find(record=>record.id===recordId);
    const savedRecord={ id: recordId, term: draftTerm.trim(), status: aeDetail.ongoing === "Yes" ? "Ongoing" : aeDetail.outcome, grade: draftGrade, onset: aeDetail.onset, serious: aeDetail.serious, relationship: aeDetail.relationship, action: aeDetail.action, outcome: aeDetail.outcome, comment: aeDetail.comment, reviewComments:previous?.reviewComments||[], details:{...aeDetail,pvSyncStatus:aeDetail.serious==="Yes"||aeDetail.susar==="Yes"?"Ready for PV synchronization":"EDC only"} };
    const next = editingAeId===null?[...records,savedRecord]:records.map(record=>record.id===editingAeId?savedRecord:record);
    const nextAudit=[...auditEvents,auditEvent(editingAeId===null?"CREATE":"EDIT",recordId,editingAeId===null?`Created ${savedRecord.serious==="Yes"?"SAE":"AE"}: ${savedRecord.term}`:`Updated AE/SAE: ${savedRecord.term}`)];
    setRecords(next);
    setAuditEvents(nextAudit);
    saveSubjectLog(next,deletedRecords,nextAudit);
    setDraftTerm("");
    setDraftGrade("1");
    setAeDetail(emptyAeDetail);
    setAeValidationMessage("");
    setAeEditorOpen(false);
    setEditingAeId(null);
    setSelectedRecordId(recordId);
  };
  const startNewAe = () => {
    setDraftTerm("");
    setDraftGrade("1");
    setAeDetail(emptyAeDetail);
    setAeValidationMessage("");
    setEditingAeId(null);
    setAeEditorOpen(true);
  };
  const startEditAe = (record: LogRecord) => {
    if(!canEditAe)return;
    setDraftTerm(record.term);
    setDraftGrade(record.grade);
    setAeDetail(current=>({...current,...record.details}) as typeof current);
    setAeValidationMessage("");
    setEditingAeId(record.id);
    setAeEditorOpen(true);
  };
  const detailLabel=(key:string)=>key.replace(/([A-Z])/g," $1").replace(/^./,character=>character.toUpperCase()).replace("Sae","SAE").replace("Susar","SUSAR").replace("Pv","PV");
  const detailValue=(value:unknown)=>Array.isArray(value)?value.join(", "):typeof value==="boolean"?(value?"Yes":"No"):String(value??"");
  const selectRecord=(record:LogRecord)=>{
    const opening=selectedRecordId!==record.id;
    setSelectedRecordId(opening?record.id:null);
    if(isAeForm&&canEditAe&&opening)startEditAe(record);
    if(!opening&&editingAeId===record.id){setAeEditorOpen(false);setEditingAeId(null);}
  };
  const deleteRecord = (recordId: number) => {
    const deleted=records.find(record=>record.id===recordId);
    if(!deleted||!canSoftDeleteAe)return;
    const next = records.filter(record => record.id !== recordId);
    const nextDeleted=[...deletedRecords,deleted];
    const nextAudit=[...auditEvents,auditEvent("SOFT DELETE",recordId,`Removed from active list; retained for recovery: ${deleted.term}`)];
    setRecords(next);
    setDeletedRecords(nextDeleted);
    setAuditEvents(nextAudit);
    setSelectedRecordId(null);
    saveSubjectLog(next,nextDeleted,nextAudit);
  };
  const restoreRecord = (recordId:number) => {
    if(role!=="admin"&&role!=="dm")return;
    const restored=deletedRecords.find(record=>record.id===recordId);
    if(!restored)return;
    const nextRecords=[...records,restored].sort((a,b)=>a.id-b.id);
    const nextDeleted=deletedRecords.filter(record=>record.id!==recordId);
    const nextAudit=[...auditEvents,auditEvent("RESTORE",recordId,`Restored to active AE list: ${restored.term}`)];
    setRecords(nextRecords);setDeletedRecords(nextDeleted);setAuditEvents(nextAudit);
    saveSubjectLog(nextRecords,nextDeleted,nextAudit);
  };

  const addMedication = () => {
    if (!draftTerm.trim() || !medication.dose || !medication.start) return;
    setRecords(current => [
      ...current,
      {
        id: current.length + 1,
        term: draftTerm.trim(),
        status: medication.ongoing === "Yes" ? "Ongoing" : "Stopped",
        grade: `${medication.dose} ${medication.unit === "Other" ? medication.unitOther : medication.unit}`,
        onset: medication.start,
        serious: "No",
        relationship: medication.route,
        action: medication.frequency,
        outcome: medication.indication1Detail || medication.indication1,
        comment: medication.comments,
      },
    ]);
    setDraftTerm("");
    setMedication(emptyMedication);
  };

  const medicationDuration = useMemo(() => {
    if (!medication.start) return "";
    const start = new Date(medication.start).getTime();
    const end = medication.ongoing === "Yes" ? Date.now() : new Date(medication.end).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return "";
    return `${Math.floor((end - start) / 86400000) + 1} days`;
  }, [medication.start, medication.end, medication.ongoing]);

  const addTherapy = () => {
    const term = therapy.regimen || therapy.surgeryProcedure || `${therapy.category} - ${therapy.indication}`;
    if (!term.trim() || !therapy.start) return;
    setRecords(current => [
      ...current,
      {
        id: current.length + 1,
        term,
        status: therapy.ongoing === "Yes" ? "Ongoing" : "Completed",
        grade: therapy.category,
        onset: therapy.start,
        serious: "No",
        relationship: therapy.setting,
        action: therapy.line ? `Line ${therapy.line}` : therapy.route,
        outcome: therapy.bestResponse,
        comment: therapy.comments,
      },
    ]);
    setTherapy(emptyTherapy);
  };

  const targetSum = targetLesions.reduce((total, lesion) => total + (lesion.lymphNode === "Yes" ? lesion.shortDiameter : lesion.longDiameter), 0);
  const baselineSum = Number(tumorMeta.baselineSum) || targetSum;
  const nadirSum = Number(tumorMeta.nadirSum) || Math.min(baselineSum || targetSum, targetSum);
  const baselineChange = baselineSum ? ((targetSum - baselineSum) / baselineSum) * 100 : 0;
  const nadirChange = nadirSum ? ((targetSum - nadirSum) / nadirSum) * 100 : 0;
  const allTargetsGone = targetLesions.length > 0 && targetLesions.every(lesion => lesion.status === "Absent" || (lesion.lymphNode === "Yes" && lesion.shortDiameter < 10));
  const allNonTargetsGone = nonTargetLesions.every(lesion => lesion.status === "Absent");
  const recistResponse = newLesions.length > 0
    ? "PD"
    : allTargetsGone && allNonTargetsGone
      ? "CR"
      : baselineChange <= -30
        ? "PR"
        : nadirChange >= 20 && targetSum - nadirSum >= 5
          ? "PD"
          : targetLesions.length
            ? "SD"
            : "Not Evaluable";

  const addTargetLesion = () => {
    const diameter = Number(targetDraft.longDiameter);
    const short = Number(targetDraft.shortDiameter);
    if (!targetDraft.description.trim() || !diameter || (targetDraft.lymphNode === "Yes" && !short) || targetLesions.length >= 5) return;
    if (targetLesions.filter(lesion => lesion.site === targetDraft.site).length >= 2) return;
    setTargetLesions(current => [...current, { id: current.length + 1, site: targetDraft.site, description: targetDraft.description.trim(), lymphNode: targetDraft.lymphNode, longDiameter: diameter, shortDiameter: short || 0, status: targetDraft.status }]);
    setTargetDraft({ site: "Liver", description: "", lymphNode: "No", longDiameter: "", shortDiameter: "", status: "Present and Measurable" });
  };

  const addOtherLesion = () => {
    if (!otherDraft.description.trim()) return;
    const record = { id: otherDraft.type === "New" ? newLesions.length + 1 : nonTargetLesions.length + 1, site: otherDraft.site, description: otherDraft.description.trim(), status: otherDraft.type === "New" ? "New" : otherDraft.status };
    if (otherDraft.type === "New") setNewLesions(current => [...current, record]);
    else setNonTargetLesions(current => [...current, record]);
    setOtherDraft({ type: "Non-Target", site: "Liver", description: "", status: "Present" });
  };

  const warningFor = (row: RangeDefinition) => {
    const raw = values[row.label];
    if (!raw) return "";
    const value = Number(raw);
    if (Number.isNaN(value)) return "Enter a numeric value";
    if ((row.low !== undefined && value < row.low) || (row.high !== undefined && value > row.high)) {
      return "Out of normal range - verify and add a clinical comment";
    }
    return "";
  };
  const ctcaeGradeFor = (label:string, raw:string) => {
    const value=Number(raw);
    if(!raw||Number.isNaN(value))return "—";
    if(label==="HGB")return value<6.5?"4":value<8?"3":value<10?"2":value<11.5?"1":"0";
    if(label==="WBC")return value<1?"4":value<2?"3":value<3?"2":value<3.5?"1":"0";
    if(label==="ANC")return value<.5?"4":value<.8?"3":value<1.2?"2":value<1.5?"1":"0";
    if(label==="Platelets")return value<25?"4":value<50?"3":value<75?"2":value<150?"1":"0";
    if(["Creatinine","Total Bilirubin"].includes(label))return value>6?"4":value>3?"3":value>1.5?"2":value>1.2?"1":"0";
    if(["AST","ALT"].includes(label))return value>400?"4":value>200?"3":value>80?"2":value>40?"1":"0";
    if(label==="ALP")return value>800?"4":value>400?"3":value>240?"2":value>120?"1":"0";
    if(label==="Sodium")return value<120?"4":value<125?"3":value<130?"2":value<136?"1":"0";
    if(label==="Potassium")return value<2.5?"3":value<3?"2":value<3.5?"1":"0";
    if(label==="Calcium")return value<6?"3":value<7?"2":value<8.5?"1":"0";
    return warningFor({label,unit:"",low:ranges[kind]?.find(row=>row.label===label)?.low,high:ranges[kind]?.find(row=>row.label===label)?.high})?"N/A":"0";
  };
  const creatinineClearance=useMemo(()=>{
    const age=Number(labContext.age),weight=Number(labContext.weight),creatinine=Number(values.Creatinine);
    if(!age||!weight||!creatinine)return "";
    return (((140-age)*weight)/(72*creatinine)*(labContext.sex==="Female"?.85:1)).toFixed(1);
  },[labContext,values.Creatinine]);
  const bmi=useMemo(()=>{
    const height=Number(values.Height),weight=Number(values.Weight);
    return height&&weight?(weight/((height/100)**2)).toFixed(1):"";
  },[values.Height,values.Weight]);

  const criteria = baseTrialName(trial) === "EAL-HCC-001"
    ? [
        "Signed informed consent before study procedures",
        "Meets protocol-defined HCC diagnosis and surgical requirements",
        "Meets protocol age and ECOG requirements",
        "Adequate hematologic, hepatic, renal and coagulation function",
        "No protocol exclusion criterion is present",
      ]
    : [
        "Protocol age requirement met",
        "Protocol diagnosis confirmed",
        "ECOG requirement met",
        "Measurable/evaluable disease requirement met",
        "Adequate organ function",
        "Life expectancy requirement met",
        "Signed informed consent",
      ];
  const demographicsComplete = Boolean(demographics.initials && demographics.birthDate && demographics.sex && demographics.race && demographics.ethnicity);
  const allCriteriaComplete = criteria.every((_, index) => Boolean(criteriaAnswers[index]));
  const screeningComplete = demographicsComplete && allCriteriaComplete;

  return (
    <article className="document-only enhanced-crf">
      <header className="enhanced-head">
        <div>
          <p>{trial} / {selected.site} / {selected.subject} / {selected.visit}</p>
          <h1>{selected.form}</h1>
        </div>
        <span className="enhanced-status">{workflow}</span>
      </header>

      {formQueries.filter(query => query.status !== "Closed").length > 0 && (
        <section className="form-query-strip">
          <b>{formQueries.filter(query => query.status !== "Closed").length} open data quer{formQueries.filter(query => query.status !== "Closed").length === 1 ? "y" : "ies"} on this form</b>
          {formQueries.filter(query => query.status !== "Closed").map(query => <span key={query.id}><b>{query.id}</b> {query.field} · <em>{query.status}</em></span>)}
          <button type="button" onClick={() => setQueryRevision(current => current + 1)}>Refresh</button>
        </section>
      )}

      {rangeRows.length > 0 && (
        <section className="enhanced-card">
          <div className="card-head">
            <div><h2>{kind==="vital"?"Vital Signs":kind==="hematology"?"CBC / Hematology":kind==="chemistry"?"Serum Chemistry":kind==="coagulation"?"Coagulation":"Validated clinical measurements"}</h2><p>Normal ranges are preloaded. Key laboratory parameters are automatically graded using the configured CTCAE v5.0 thresholds. A data query can be raised on any single item.</p></div>
            {visitPdf.allowed
              ? <label className="upload-control">Upload Visit PDF — extract &amp; file to eTMF
                  <input type="file" accept="application/pdf" onChange={event => void handleVisitSourceUpload(event)} />
                </label>
              : <span className="upload-disabled" title={visitPdf.reason}>PDF extraction off</span>}
          </div>
          <div className="master-form-grid">
            <label>Assessment Performed?<select><option>Yes</option><option>No</option></select></label><label>Assessment / Collection Date *<input type="date"/></label>
            {kind==="vital"&&<><label>Height (cm) {selected.visit.toLowerCase().includes("screen")?"*":"— carried from screening"}<input type="number" value={values.Height||""} onChange={event=>{const height=event.target.value;setValues(current=>({...current,Height:height}));window.localStorage.setItem(`wyx-height/${trial}/${selected.subject}`,height);}} readOnly={!selected.visit.toLowerCase().includes("screen")} placeholder={!selected.visit.toLowerCase().includes("screen")?"Screening height":""}/></label><label>Weight (kg) *<input type="number" value={values.Weight||""} onChange={event=>setValues(current=>({...current,Weight:event.target.value}))}/></label><label>BMI (kg/m²) — auto-calculated<input value={bmi} readOnly className={bmi&&(Number(bmi)<18.5||Number(bmi)>30)?"calculated-warning":""}/></label></>}
            {kind==="chemistry"&&<><label>Age<input type="number" value={labContext.age} onChange={event=>setLabContext(current=>({...current,age:event.target.value}))}/></label><label>Current Weight (kg)<input type="number" value={labContext.weight} onChange={event=>setLabContext(current=>({...current,weight:event.target.value}))}/></label><label>Sex<select value={labContext.sex} onChange={event=>setLabContext(current=>({...current,sex:event.target.value}))}><option>Male</option><option>Female</option></select></label><label>Creatinine Clearance (mL/min) — Cockcroft-Gault<input value={creatinineClearance} readOnly/></label></>}
          </div>
          {uploadedFile && <p className="upload-preview">Attached source: <b>{uploadedFile}</b>{visitPdf.allowed?" · extracted values are filed automatically to eTMF at subject level":""}</p>}
          {extracting && <p className="extraction-status working">Extracting values from {uploadedFile} and filing the document to eTMF…</p>}
          {extraction && <div className="extraction-summary">
            <b>PDF data extraction · {extraction.fileName}</b>
            <p>{extraction.filled.length ? `${extraction.filled.length} item${extraction.filled.length === 1 ? "" : "s"} extracted and filled at ${extraction.at}: ${extraction.filled.map(item => `${item.label} ${item.value}`).join(" · ")}` : "No recognizable parameter values were found in this PDF — verify the document layout and enter the values manually."}</p>
          </div>}
          {filing && <div className="etmf-filing-result">
            <b>Filed to eTMF at subject level</b>
            <p>{filing.studyCode} / {filing.siteNumber} / {filing.subjectNumber} · <b>{filing.doc.name}</b> — {filing.createdSubject ? "study, site, and subject folders were generated automatically on first filing" : "filed into the existing subject folder"}</p>
            {onOpenEtmf && <button type="button" onClick={onOpenEtmf}>Open eTMF</button>}
          </div>}
          {uploadError && <p className="extraction-status error" role="alert">{uploadError}</p>}
          {extraction === null && !extracting && !uploadError && visitPdf.allowed && <p className="extraction-status hint">Administrator-enabled function: upload the visit PDF to extract the reported values into this form and file the source document to eTMF automatically.</p>}
          <div className="range-table">
            <div className="range-header"><b>Parameter</b><b>Normal range</b><b>Value</b><b>CTCAE Grade</b><b>Validation</b><b>Query</b></div>
            {rangeRows.map(row => {
              const rawValue=row.label==="BMI"?bmi:(values[row.label]||"");
              const warning = row.label==="BMI"?(rawValue&&(Number(rawValue)<18.5||Number(rawValue)>30)?"Outside normal range - verify and comment":""):warningFor(row);
              return <div className={`range-row ${warning ? "warn" : ""}`} key={row.label}>
                <span><b>{row.label}</b><small>{row.unit}</small></span>
                <span>{row.low ?? "–"} to {row.high ?? "–"}</span>
                <input type="number" step="any" value={rawValue} readOnly={row.label==="BMI"} onChange={event => setValues(current => ({ ...current, [row.label]: event.target.value }))} />
                <span className={`grade grade-${ctcaeGradeFor(row.label,rawValue)}`}>{kind==="hematology"||kind==="chemistry"?ctcaeGradeFor(row.label,rawValue):"N/A"}</span>
                <span className="range-result">{warning || (rawValue ? "Within range" : "Awaiting value")}</span>
                <span className="range-query"><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field={row.label} role={role} /></span>
              </div>;
            })}
          </div>
          <label className="clinical-comment">Clinical comment<textarea placeholder="Required when a clinically significant abnormality is confirmed" /></label>
          <footer><button>Save</button><button>Re-measure</button><button>Report Abnormality as AE</button><button>Verify Against Upload</button><button>Export</button></footer>
        </section>
      )}

      {isPhysicalExamForm&&<PhysicalExamForm trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} role={role}/>}

      {isLog(selected.form) && (
        <section className={`enhanced-card ${canEditCurrentLog?"":"review-only"}`}>
          <div className="card-head">
            <div><h2>Subject-level repeating log</h2><p>Available from every visit and retained centrally for this subject.</p></div>
            {!isTumorForm && !isLymphomaForm && canEditCurrentLog && <button type="button" onClick={isAeForm ? startNewAe : isTherapyForm ? addTherapy : isMedicationForm ? addMedication : addRecord}>+ Add {isTherapyForm ? "Therapy" : isMedicationForm ? "Medication" : "New"}</button>}
          </div>
          {!canEditCurrentLog&&<p className="read-only-notice">Review mode: records are read-only. Select an AE or SAE to review its details and add a comment or query. Only the CRC assigned to {selected.site} may edit the clinical record.</p>}
          {isLymphomaForm ? <LymphomaAssessment editable={canEditCurrentLog}/> : isTumorForm ? <div className="tumor-form">
            <fieldset><legend>A. RECIST 1.1 Assessment</legend>
              <label>Assessment Performed? *<select value={tumorMeta.performed} onChange={event => setTumorMeta(current => ({...current,performed:event.target.value}))}><option>Yes</option><option>No</option></select><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field="Tumor Assessment Performed" role={role} label="Q" /></label>
              {tumorMeta.performed === "No" && <label>If No, Reason<input value={tumorMeta.reason} onChange={event => setTumorMeta(current => ({...current,reason:event.target.value}))} /></label>}
              <label>Assessment Date *<input type="date" value={tumorMeta.date} onChange={event => setTumorMeta(current => ({...current,date:event.target.value}))} /><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field="Tumor Assessment Date" role={role} label="Q" /></label>
              <label>Timepoint<select value={tumorMeta.timepoint} onChange={event => setTumorMeta(current => ({...current,timepoint:event.target.value}))}>{["Screening / Baseline","Week 6","Week 12","Week 18","Week 24","Week 30","Week 36","Week 42","Week 48","End of Treatment","PD Repeat","Unscheduled"].map(item => <option key={item}>{item}</option>)}</select><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field="Tumor Assessment Timepoint" role={role} label="Q" /></label>
              <label>Imaging Method<select value={tumorMeta.method} onChange={event => setTumorMeta(current => ({...current,method:event.target.value}))}><option>Contrast-enhanced CT</option><option>Non-contrast CT</option><option>Contrast-enhanced MRI</option><option>MRI</option><option>Bone Scan</option><option>Chest X-ray</option><option>Other</option></select><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field="Tumor Imaging Method" role={role} label="Q" /></label>
              <label>Baseline Sum of Diameters (mm)<input type="number" min="0" value={tumorMeta.baselineSum} onChange={event => setTumorMeta(current => ({...current,baselineSum:event.target.value}))} placeholder="Auto from baseline if blank" /></label>
              <label>Nadir Sum of Diameters (mm)<input type="number" min="0" value={tumorMeta.nadirSum} onChange={event => setTumorMeta(current => ({...current,nadirSum:event.target.value}))} placeholder="Auto from prior assessments if blank" /></label>
            </fieldset>
            {tumorMeta.performed === "Yes" && <><fieldset><legend>B. Target Lesions - Maximum 5, Maximum 2 per Organ</legend>
              <label>Lesion Site<select value={targetDraft.site} onChange={event => setTargetDraft(current => ({...current,site:event.target.value}))}>{["Liver","Lung","Lymph Node","Bone","Brain","Adrenal","Kidney","Soft Tissue","Other"].map(item => <option key={item}>{item}</option>)}</select></label>
              <label>Site Description *<input value={targetDraft.description} onChange={event => setTargetDraft(current => ({...current,description:event.target.value}))} placeholder="Segment, lobe, side or anatomical detail" /></label>
              <label>Is Lymph Node?<select value={targetDraft.lymphNode} onChange={event => setTargetDraft(current => ({...current,lymphNode:event.target.value}))}><option>No</option><option>Yes</option></select></label>
              <label>Longest Diameter (mm) *<input type="number" min="0" value={targetDraft.longDiameter} onChange={event => setTargetDraft(current => ({...current,longDiameter:event.target.value}))} /></label>
              {targetDraft.lymphNode === "Yes" && <label>Short Axis Diameter (mm) *<input type="number" min="0" value={targetDraft.shortDiameter} onChange={event => setTargetDraft(current => ({...current,shortDiameter:event.target.value}))} /></label>}
              <label>Lesion Status<select value={targetDraft.status} onChange={event => setTargetDraft(current => ({...current,status:event.target.value}))}><option>Present and Measurable</option><option>Present but Not Measurable</option><option>Absent</option><option>Not Evaluable</option></select></label>
              <button type="button" onClick={addTargetLesion} disabled={targetLesions.length >= 5}>+ Add Target Lesion</button>
              <div className="lesion-list tumor-wide">{targetLesions.length === 0 ? <p>No target lesions entered.</p> : targetLesions.map(lesion => <div key={lesion.id}><b>TL-{lesion.id}</b><span>{lesion.site} - {lesion.description}</span><span>{lesion.lymphNode === "Yes" ? `${lesion.shortDiameter} mm short axis` : `${lesion.longDiameter} mm`}</span>{canEditCurrentLog&&<button onClick={() => setTargetLesions(current => current.filter(item => item.id !== lesion.id))}>Delete</button>}</div>)}</div>
            </fieldset>
            <fieldset><legend>C. Non-Target and New Lesions</legend>
              <label>Lesion Type<select value={otherDraft.type} onChange={event => setOtherDraft(current => ({...current,type:event.target.value}))}><option>Non-Target</option><option>New</option></select></label>
              <label>Lesion Site<select value={otherDraft.site} onChange={event => setOtherDraft(current => ({...current,site:event.target.value}))}>{["Liver","Lung","Lymph Node","Bone","Brain","Adrenal","Kidney","Soft Tissue","Other"].map(item => <option key={item}>{item}</option>)}</select></label>
              <label>Description *<input value={otherDraft.description} onChange={event => setOtherDraft(current => ({...current,description:event.target.value}))} /></label>
              {otherDraft.type === "Non-Target" && <label>Status<select value={otherDraft.status} onChange={event => setOtherDraft(current => ({...current,status:event.target.value}))}><option>Present</option><option>Absent</option><option>Unequivocal Progression</option><option>Not Evaluable</option></select></label>}
              <button type="button" onClick={addOtherLesion}>+ Add {otherDraft.type} Lesion</button>
              <div className="lesion-list tumor-wide">{nonTargetLesions.map(lesion => <div key={`nt-${lesion.id}`}><b>NT-{lesion.id}</b><span>{lesion.site} - {lesion.description}</span><span>{lesion.status}</span>{canEditCurrentLog&&<button onClick={() => setNonTargetLesions(current => current.filter(item => item.id !== lesion.id))}>Delete</button>}</div>)}{newLesions.map(lesion => <div className="new-lesion" key={`new-${lesion.id}`}><b>NEW-{lesion.id}</b><span>{lesion.site} - {lesion.description}</span><span>Automatic PD trigger</span>{canEditCurrentLog&&<button onClick={() => setNewLesions(current => current.filter(item => item.id !== lesion.id))}>Delete</button>}</div>)}</div>
            </fieldset>
            <section className={`recist-summary response-${recistResponse.toLowerCase().replace(" ","-")}`}><div><small>Current Sum</small><strong>{targetSum.toFixed(1)} mm</strong></div><div><small>Change from Baseline</small><strong>{baselineChange.toFixed(1)}%</strong></div><div><small>Change from Nadir</small><strong>{nadirChange.toFixed(1)}%</strong></div><div><small>RECIST 1.1 Response</small><strong>{recistResponse}</strong></div></section>
            <label className="tumor-comments">Assessment Comments<textarea value={tumorMeta.comments} onChange={event => setTumorMeta(current => ({...current,comments:event.target.value}))} /></label>
            <footer><button>Save Assessment</button><button className="submit-review">Submit for Review</button><button>Export</button><button>View Summary</button></footer></>}
          </div> : isTherapyForm ? <div className="therapy-form">
            <fieldset><legend>A. {therapyPhase} Identification</legend>
              <label>Therapy Category *<select value={therapy.category} onChange={event => setTherapy(current => ({...current,category:event.target.value}))}><option>Systemic Therapy</option><option>Surgery</option><option>Radiotherapy</option><option>Locoregional Therapy</option><option>Cell Therapy</option><option>Other</option></select></label>
              <label>Treatment Setting<select value={therapy.setting} onChange={event => setTherapy(current => ({...current,setting:event.target.value}))}><option>Neoadjuvant</option><option>Adjuvant</option><option>Definitive</option><option>Maintenance</option><option>Palliative</option><option>Salvage</option><option>Other</option></select></label>
              <label>Line of Therapy<input type="number" min="1" value={therapy.line} onChange={event => setTherapy(current => ({...current,line:event.target.value}))} /></label>
              <label>Indication / Cancer Type<input value={therapy.indication} onChange={event => setTherapy(current => ({...current,indication:event.target.value}))} /></label>
            </fieldset>
            {therapy.category === "Systemic Therapy" || therapy.category === "Cell Therapy" ? <fieldset><legend>B. Regimen and Administration</legend>
              <label>Regimen Name *<input value={therapy.regimen} onChange={event => setTherapy(current => ({...current,regimen:event.target.value}))} /></label>
              <label>Agents / Components<textarea value={therapy.agents} onChange={event => setTherapy(current => ({...current,agents:event.target.value}))} placeholder="List all drugs, biologics or cell products" /></label>
              <label>Dose<input value={therapy.dose} onChange={event => setTherapy(current => ({...current,dose:event.target.value}))} /></label>
              <label>Dose Unit<select value={therapy.unit} onChange={event => setTherapy(current => ({...current,unit:event.target.value}))}><option>mg</option><option>mg/m²</option><option>g</option><option>IU</option><option>cells</option><option>Other</option></select></label>
              <label>Frequency / Schedule<input value={therapy.frequency} onChange={event => setTherapy(current => ({...current,frequency:event.target.value}))} /></label>
              <label>Route<select value={therapy.route} onChange={event => setTherapy(current => ({...current,route:event.target.value}))}><option>Intravenous</option><option>Oral</option><option>Subcutaneous</option><option>Intratumoral</option><option>Other</option></select></label>
              <label>Number of Cycles<input type="number" min="0" value={therapy.cycles} onChange={event => setTherapy(current => ({...current,cycles:event.target.value}))} /></label>
            </fieldset> : null}
            {therapy.category === "Radiotherapy" && <fieldset><legend>B. Radiotherapy Details</legend>
              <label>Anatomical Site<input value={therapy.radiationSite} onChange={event => setTherapy(current => ({...current,radiationSite:event.target.value}))} /></label>
              <label>Total Dose / Fractions<input value={therapy.totalDose} onChange={event => setTherapy(current => ({...current,totalDose:event.target.value}))} placeholder="e.g. 50 Gy / 25 fractions" /></label>
            </fieldset>}
            {(therapy.category === "Surgery" || therapy.category === "Locoregional Therapy") && <fieldset><legend>B. Procedure Details</legend>
              <label>Procedure Name *<input value={therapy.surgeryProcedure} onChange={event => setTherapy(current => ({...current,surgeryProcedure:event.target.value}))} /></label>
              <label>Procedure / Tumor Site<input value={therapy.surgerySite} onChange={event => setTherapy(current => ({...current,surgerySite:event.target.value}))} /></label>
            </fieldset>}
            <fieldset><legend>C. Timing and Treatment Status</legend>
              <label>Start Date *<input type="date" value={therapy.start} onChange={event => setTherapy(current => ({...current,start:event.target.value}))} /></label>
              <label>Ongoing?<select value={therapy.ongoing} onChange={event => setTherapy(current => ({...current,ongoing:event.target.value}))}><option>No</option><option>Yes</option></select></label>
              {therapy.ongoing === "No" && <label>End Date<input type="date" value={therapy.end} onChange={event => setTherapy(current => ({...current,end:event.target.value}))} /></label>}
              {therapy.ongoing === "No" && <label>Reason Stopped<select value={therapy.stopReason} onChange={event => setTherapy(current => ({...current,stopReason:event.target.value}))}><option value="">Select</option><option>Completed Planned Therapy</option><option>Disease Progression</option><option>Adverse Event</option><option>Lack of Efficacy</option><option>Subject Decision</option><option>Physician Decision</option><option>Other</option></select></label>}
            </fieldset>
            <fieldset><legend>D. Response and Record Links</legend>
              <label>Best Response<select value={therapy.bestResponse} onChange={event => setTherapy(current => ({...current,bestResponse:event.target.value}))}><option>Not evaluated</option><option>Complete Response</option><option>Partial Response</option><option>Stable Disease</option><option>Progressive Disease</option><option>Not Evaluable</option></select></label>
              {therapy.bestResponse === "Progressive Disease" && <label>Progression Date<input type="date" value={therapy.progressionDate} onChange={event => setTherapy(current => ({...current,progressionDate:event.target.value}))} /></label>}
              <label>Link to Tumor Assessment<select value={therapy.linkedTumor} onChange={event => setTherapy(current => ({...current,linkedTumor:event.target.value}))}><option value="">Select assessment</option><option>TUM-001</option><option>TUM-002</option></select></label>
              <label>Link to Related AE<select value={therapy.linkedAe} onChange={event => setTherapy(current => ({...current,linkedAe:event.target.value}))}><option value="">None</option><option>AE-001</option><option>AE-002</option></select></label>
            </fieldset>
            <fieldset><legend>E. Provider, Verification and Documents</legend>
              <label>Treating Facility<input value={therapy.facility} onChange={event => setTherapy(current => ({...current,facility:event.target.value}))} /></label>
              <label>Treating Physician<input value={therapy.treatingPhysician} onChange={event => setTherapy(current => ({...current,treatingPhysician:event.target.value}))} /></label>
              <label>Captured At<select value={therapy.capturedAt} onChange={event => setTherapy(current => ({...current,capturedAt:event.target.value}))}><option>Screening</option><option>On-Treatment</option><option>End of Treatment</option><option>Follow-up</option><option>Survival Follow-up</option><option>Unscheduled Visit</option></select></label>
              <label>Source Verified?<select value={therapy.verified} onChange={event => setTherapy(current => ({...current,verified:event.target.value}))}><option>No</option><option>Yes</option></select></label>
              {therapy.verified === "Yes" && <label>Verification Date<input type="date" value={therapy.verifiedDate} onChange={event => setTherapy(current => ({...current,verifiedDate:event.target.value}))} /></label>}
              <label>Supporting Document<input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={event => setTherapy(current => ({...current,document:event.target.files?.[0]?.name || ""}))} /></label>
              <label className="therapy-wide">Comments<textarea value={therapy.comments} onChange={event => setTherapy(current => ({...current,comments:event.target.value}))} /></label>
            </fieldset>
            <button className="submit-review therapy-save" onClick={addTherapy}>Save {therapyPhase} Record</button>
          </div> : isMedicationForm ? <div className="medication-form">
            <fieldset><legend>A. Medication Identification</legend>
              <label>Medication Name *<input value={draftTerm} onChange={event => setDraftTerm(event.target.value)} maxLength={200} /></label>
              <label>Medication Type *<select value={medication.type} onChange={event => setMedication(current => ({...current,type:event.target.value}))}><option>Prior</option><option>Current</option></select></label>
              <label>Category<select value={medication.category} onChange={event => setMedication(current => ({...current,category:event.target.value}))}><option>Prescription</option><option>Over-the-Counter</option><option>Herbal / Supplement</option><option>Other</option></select></label>
              <label>ATC Code<input value={medication.atc} onChange={event => setMedication(current => ({...current,atc:event.target.value}))} maxLength={10} /></label>
            </fieldset>
            <fieldset><legend>B. Dosage Information</legend>
              <label>Dose *<input type="number" step="any" value={medication.dose} onChange={event => setMedication(current => ({...current,dose:event.target.value}))} /></label>
              <label>Dose Unit *<select value={medication.unit} onChange={event => setMedication(current => ({...current,unit:event.target.value}))}>{["mg","g","ug","mL","IU","uL","Vial","Tablet","Box","Drop","Spray","Capsule","Bottle","Unknown","Other"].map(item => <option key={item}>{item}</option>)}</select></label>
              {medication.unit === "Other" && <label>Other Unit<input value={medication.unitOther} onChange={event => setMedication(current => ({...current,unitOther:event.target.value}))} /></label>}
              <label>Frequency *<select value={medication.frequency} onChange={event => setMedication(current => ({...current,frequency:event.target.value}))}>{["Once daily","Twice daily","Three times daily","Four times daily","Every other day","Once weekly","Twice weekly","Every 4 hours","Every 6 hours","Every 8 hours","Every 12 hours","As needed (PRN)","Once","Unknown","Other"].map(item => <option key={item}>{item}</option>)}</select></label>
              {medication.frequency === "Other" && <label>Other Frequency<input value={medication.frequencyOther} onChange={event => setMedication(current => ({...current,frequencyOther:event.target.value}))} /></label>}
              <label>Route *<select value={medication.route} onChange={event => setMedication(current => ({...current,route:event.target.value}))}>{["Oral","Intravenous Bolus","Intravenous Drip","Intramuscular","Subcutaneous","Topical","Inhalation","Nasal","Ophthalmic","Rectal","Sublingual","Transdermal","Unknown","Other"].map(item => <option key={item}>{item}</option>)}</select></label>
              {medication.route === "Other" && <label>Other Route<input value={medication.routeOther} onChange={event => setMedication(current => ({...current,routeOther:event.target.value}))} /></label>}
            </fieldset>
            <fieldset><legend>C. Timing and Duration</legend>
              <label>Start Date *<input type="date" value={medication.start} onChange={event => setMedication(current => ({...current,start:event.target.value}))} /></label>
              <label>Is Ongoing? *<select value={medication.ongoing} onChange={event => setMedication(current => ({...current,ongoing:event.target.value}))}><option>Yes</option><option>No</option></select></label>
              {medication.ongoing === "No" && <label>End Date *<input type="date" value={medication.end} onChange={event => setMedication(current => ({...current,end:event.target.value}))} /></label>}
              <label>Duration<input readOnly value={medicationDuration} placeholder="Auto-calculated" /></label>
              {medication.ongoing === "No" && <label>Reason for Stopping<select value={medication.stopReason} onChange={event => setMedication(current => ({...current,stopReason:event.target.value}))}><option value="">Select</option><option>Completed Course</option><option>Adverse Event</option><option>Lack of Efficacy</option><option>Treatment Changed</option><option>Subject Decision</option><option>Other</option></select></label>}
            </fieldset>
            <fieldset><legend>D. Indications and Record Links</legend>
              <label>Indication 1 *<select value={medication.indication1} onChange={event => setMedication(current => ({...current,indication1:event.target.value}))}><option>Treat Adverse Event</option><option>Treat Medical History</option><option>Prophylaxis</option><option>Health Supplement</option><option>Other</option></select></label>
              <label>Indication 1 Details<input value={medication.indication1Detail} onChange={event => setMedication(current => ({...current,indication1Detail:event.target.value}))} /></label>
              {medication.indication1 === "Treat Adverse Event" && <label>Link to AE<select value={medication.aeLink} onChange={event => setMedication(current => ({...current,aeLink:event.target.value}))}><option value="">Select subject AE</option><option>AE-001</option><option>AE-002</option></select></label>}
              {medication.indication1 === "Treat Medical History" && <label>Link to Medical History<select value={medication.mhLink} onChange={event => setMedication(current => ({...current,mhLink:event.target.value}))}><option value="">Select history record</option><option>MH-001</option><option>MH-002</option></select></label>}
              <label>Indication 2<select value={medication.indication2} onChange={event => setMedication(current => ({...current,indication2:event.target.value}))}><option>None</option><option>Treat Adverse Event</option><option>Treat Medical History</option><option>Prophylaxis</option><option>Health Supplement</option><option>Other</option></select></label>
              {medication.indication2 !== "None" && <label>Indication 2 Details<input value={medication.indication2Detail} onChange={event => setMedication(current => ({...current,indication2Detail:event.target.value}))} /></label>}
            </fieldset>
            <fieldset><legend>E. Prescriber and Source</legend>
              <label>Prescriber<input value={medication.prescriber} onChange={event => setMedication(current => ({...current,prescriber:event.target.value}))} /></label>
              <label>Prescriber Specialty<select value={medication.specialty} onChange={event => setMedication(current => ({...current,specialty:event.target.value}))}><option>Oncology</option><option>Cardiology</option><option>Endocrinology</option><option>Primary Care</option><option>Other</option></select></label>
              <label>Site of Prescription<select value={medication.prescriptionSite} onChange={event => setMedication(current => ({...current,prescriptionSite:event.target.value}))}><option>Study Site</option><option>External Facility</option><option>Subject&apos;s Own</option></select></label>
              <label>Medication Source<select value={medication.source} onChange={event => setMedication(current => ({...current,source:event.target.value}))}><option>Study Drug</option><option>Commercial</option><option>Other</option></select></label>
            </fieldset>
            <fieldset><legend>F. Capture, Verification and Documents</legend>
              <label>Captured At<select value={medication.capturedAt} onChange={event => setMedication(current => ({...current,capturedAt:event.target.value}))}><option>Screening</option><option>On-Treatment</option><option>End of Treatment</option><option>Follow-up</option><option>Unscheduled Visit</option></select></label>
              <label>Captured By<input value={medication.capturedBy} onChange={event => setMedication(current => ({...current,capturedBy:event.target.value}))} /></label>
              <label>Date Captured<input type="date" value={medication.capturedDate} onChange={event => setMedication(current => ({...current,capturedDate:event.target.value}))} /></label>
              <label>Verified with Subject?<select value={medication.verified} onChange={event => setMedication(current => ({...current,verified:event.target.value}))}><option>No</option><option>Yes</option></select></label>
              {medication.verified === "Yes" && <label>Verified Date<input type="date" value={medication.verifiedDate} onChange={event => setMedication(current => ({...current,verifiedDate:event.target.value}))} /></label>}
              <label>Supporting Document<input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={event => setMedication(current => ({...current,attachment:event.target.files?.[0]?.name || ""}))} /></label>
              <label className="med-wide">Comments<textarea value={medication.comments} onChange={event => setMedication(current => ({...current,comments:event.target.value}))} maxLength={1999} /></label>
            </fieldset>
            <button className="submit-review medication-save" onClick={addMedication}>Save Medication to Subject Log</button>
          </div> : isAeForm && aeEditorOpen ? <div className="ae-detail-grid">
            <label>AE term<input value={draftTerm} onChange={event => setDraftTerm(event.target.value)} placeholder="Enter MedDRA-compatible event term" /></label>
            <label>Onset date<input type="date" value={aeDetail.onset} onChange={event => setAeDetail(current => ({...current,onset:event.target.value}))} /></label>
            <label>CTCAE grade<select value={draftGrade} onChange={event => setDraftGrade(event.target.value)}><option value="1">Grade 1</option><option value="2">Grade 2</option><option value="3">Grade 3</option><option value="4">Grade 4</option><option value="5">Grade 5</option></select></label>
            <label>Date of Worst Grade *<input type="date" value={aeDetail.worstGradeDate} onChange={event=>setAeDetail(current=>({...current,worstGradeDate:event.target.value}))}/></label>
            <label>Infusion Reaction?<select value={aeDetail.infusionReaction} onChange={event=>setAeDetail(current=>({...current,infusionReaction:event.target.value}))}><option>No</option><option>Yes</option></select></label>
            <label>Immune-Related?<select value={aeDetail.immuneRelated} onChange={event=>setAeDetail(current=>({...current,immuneRelated:event.target.value}))}><option>No</option><option>Yes</option></select></label>
            <label>Ongoing?<select value={aeDetail.ongoing} onChange={event => setAeDetail(current => ({...current,ongoing:event.target.value}))}><option>Yes</option><option>No</option></select></label>
            {aeDetail.ongoing === "No" && <label>Resolution date<input type="date" value={aeDetail.resolution} onChange={event => setAeDetail(current => ({...current,resolution:event.target.value}))} /></label>}
            <label>Serious AE?<select value={aeDetail.serious} onChange={event => setAeDetail(current => ({...current,serious:event.target.value}))}><option>No</option><option>Yes</option></select></label>
            <label>Relationship<select value={aeDetail.relationship} onChange={event => setAeDetail(current => ({...current,relationship:event.target.value}))}><option>Not related</option><option>Unlikely related</option><option>Possibly related</option><option>Probably related</option><option>Definitely related</option></select></label>
            <label>Action taken<select value={aeDetail.action} onChange={event => setAeDetail(current => ({...current,action:event.target.value}))}><option>None</option><option>Dose interrupted</option><option>Dose reduced</option><option>Treatment discontinued</option><option>Concomitant medication</option><option>Hospitalization</option></select></label>
            <label>Other Actions<select value={aeDetail.otherActions} onChange={event=>setAeDetail(current=>({...current,otherActions:event.target.value}))}><option>None</option><option>Concomitant Medication</option><option>Non-drug Therapy</option><option>Treatment Discontinued</option><option>Other</option></select></label>
            <label>Outcome<select value={aeDetail.outcome} onChange={event => setAeDetail(current => ({...current,outcome:event.target.value}))}><option>Ongoing</option><option>Recovered / resolved</option><option>Recovering / resolving</option><option>Resolved with sequelae</option><option>Fatal</option><option>Unknown</option></select></label>
            {aeDetail.outcome==="Resolved with sequelae"&&<label>Sequelae Description *<input value={aeDetail.sequelae} onChange={event=>setAeDetail(current=>({...current,sequelae:event.target.value}))}/></label>}
            <label className="ae-wide">Clinical comments<textarea value={aeDetail.comment} onChange={event => setAeDetail(current => ({...current,comment:event.target.value}))} placeholder="Management, treatment, course and supporting clinical detail" /></label>
            {aeDetail.serious === "Yes" && <fieldset className="sae-fields ae-wide"><legend>Serious Adverse Event / SUSAR Details — synchronized to PV</legend>
              <div className="sae-types"><b>Seriousness Criteria * (select all that apply)</b>{["Death","Life-threatening","Hospitalization / prolongation","Persistent disability","Congenital anomaly","Other medically important event"].map(type=><label key={type}><input type="checkbox" checked={aeDetail.saeTypes.includes(type)} onChange={()=>toggleSaeType(type)}/>{type}</label>)}</div>
              <label>Hospitalization / Prolongation?<select value={aeDetail.hospitalization} onChange={event => setAeDetail(current => ({...current,hospitalization:event.target.value}))}><option>No</option><option>Yes</option></select></label>
              <label>Life-threatening?<select value={aeDetail.lifeThreatening} onChange={event => setAeDetail(current => ({...current,lifeThreatening:event.target.value}))}><option>No</option><option>Yes</option></select></label>
              <label>Persistent Disability?<select value={aeDetail.disability} onChange={event=>setAeDetail(current=>({...current,disability:event.target.value}))}><option>No</option><option>Yes</option></select></label>
              <label>Congenital Anomaly?<select value={aeDetail.congenital} onChange={event=>setAeDetail(current=>({...current,congenital:event.target.value}))}><option>No</option><option>Yes</option></select></label>
              <label>Death?<select value={aeDetail.death} onChange={event => setAeDetail(current => ({...current,death:event.target.value}))}><option>No</option><option>Yes</option></select></label>
              {aeDetail.hospitalization==="Yes"&&<><label>Hospital Name *<input value={aeDetail.hospitalName} onChange={event=>setAeDetail(current=>({...current,hospitalName:event.target.value}))}/></label><label>Admission Date *<input type="date" value={aeDetail.admissionDate} onChange={event=>setAeDetail(current=>({...current,admissionDate:event.target.value}))}/></label><label>Discharge Date<input type="date" value={aeDetail.dischargeDate} onChange={event=>setAeDetail(current=>({...current,dischargeDate:event.target.value}))}/></label><label>Hospitalization Reason *<input value={aeDetail.hospitalizationReason} onChange={event=>setAeDetail(current=>({...current,hospitalizationReason:event.target.value}))}/></label></>}
              {aeDetail.death==="Yes"&&<><label>Date of Death *<input type="date" value={aeDetail.deathDate} onChange={event=>setAeDetail(current=>({...current,deathDate:event.target.value}))}/></label><label>Cause of Death *<input value={aeDetail.deathCause} onChange={event=>setAeDetail(current=>({...current,deathCause:event.target.value}))}/></label><label>Autopsy Performed?<select value={aeDetail.autopsy} onChange={event=>setAeDetail(current=>({...current,autopsy:event.target.value}))}><option>No</option><option>Yes</option></select></label>{aeDetail.autopsy==="Yes"&&<label>Autopsy Findings<textarea value={aeDetail.autopsyFindings} onChange={event=>setAeDetail(current=>({...current,autopsyFindings:event.target.value}))}/></label>}</>}
              <label>Other Serious Description<textarea value={aeDetail.otherSerious} onChange={event=>setAeDetail(current=>({...current,otherSerious:event.target.value}))}/></label>
              <label>Expectedness<select value={aeDetail.expectedness} onChange={event=>setAeDetail(current=>({...current,expectedness:event.target.value}))}><option>Expected</option><option>Unexpected</option><option>Unknown</option></select></label>
              <label>SUSAR / SUSAE?<select value={aeDetail.susar} onChange={event=>setAeDetail(current=>({...current,susar:event.target.value}))}><option>No</option><option>Yes</option><option>Pending Medical Review</option></select></label>
              <label>Initial Awareness Date/Time *<input type="datetime-local" value={aeDetail.awarenessDateTime} onChange={event=>setAeDetail(current=>({...current,awarenessDateTime:event.target.value}))}/></label>
              <label>Reporter Name<input value={aeDetail.reporterName} onChange={event=>setAeDetail(current=>({...current,reporterName:event.target.value}))}/></label>
              <label>Reporter Role<select value={aeDetail.reporterRole} onChange={event=>setAeDetail(current=>({...current,reporterRole:event.target.value}))}><option>CRC</option><option>Investigator</option><option>CRA</option><option>Medical Monitor</option><option>Other</option></select></label>
              <label>Follow-up Required?<select value={aeDetail.followUpRequired} onChange={event=>setAeDetail(current=>({...current,followUpRequired:event.target.value}))}><option>No</option><option>Yes</option></select></label>
              {aeDetail.followUpRequired==="Yes"&&<label>Follow-up Due Date<input type="date" value={aeDetail.followUpDate} onChange={event=>setAeDetail(current=>({...current,followUpDate:event.target.value}))}/></label>}
              <label className="sae-narrative">SAE Narrative *<textarea value={aeDetail.narrative} onChange={event=>setAeDetail(current=>({...current,narrative:event.target.value}))} placeholder="Clinical course, seriousness criteria, treatment, outcome, causality, expectedness and follow-up plan"/></label>
              <p className="pv-sync-note">PV synchronization: SAE and SUSAR/SUSAE records synchronize to the subject safety case after the log is saved. Non-serious AEs remain in EDC.</p>
            </fieldset>}
            <div className="ae-save-bar ae-wide">
              {aeValidationMessage&&<p role="alert">{aeValidationMessage}</p>}
              <span>Save adds this AE to the subject list immediately.</span>
              <button type="button" onClick={()=>{setAeEditorOpen(false);setAeValidationMessage("");setEditingAeId(null);}}>Cancel</button>
              <button type="button" className="submit-review" onClick={saveAeRecord}>Save</button>
            </div>
          </div> : !isAeForm ? <div className="log-entry">
              <input value={draftTerm} onChange={event => setDraftTerm(event.target.value)} placeholder="Clinical term, medication, therapy or assessment" />
              <select value={draftGrade} onChange={event => setDraftGrade(event.target.value)}><option value="1">Grade 1</option><option value="2">Grade 2</option><option value="3">Grade 3</option><option value="4">Grade 4</option><option value="N/A">N/A</option></select>
              <button onClick={addRecord}>Add record</button>
            </div> : null}
          {!isTumorForm && !isLymphomaForm && <>{isAeForm&&<div className="saved-list-head"><div><h3>Saved Adverse Events</h3><p>All persisted AE and SAE records for subject {selected.subject}</p></div><b>{records.length} AE{records.length===1?"":"s"}</b></div>}<div className="log-table">
            <div><b>#</b><b>{isTherapyForm ? "Therapy" : isMedicationForm ? "Medication" : "Term"}</b><b>{isTherapyForm ? "Type" : isMedicationForm ? "Dose" : "Grade"}</b><b>Status</b><b>Action</b></div>
            {records.length === 0 && <p>{isAeForm?"No saved adverse events for this subject. Complete the form above and select Save.":"No records yet. Use Add New to create the first entry."}</p>}
            {records.map(record => <div className={`saved-log-record ${selectedRecordId===record.id?"selected":""}`} key={record.id}>
              <div className="log-record-main clickable-record" role="button" tabIndex={0} onClick={()=>selectRecord(record)} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();selectRecord(record)}}}><span>{record.id}</span><span>{record.term}{record.serious === "Yes" && <small className="sae-badge">SAE</small>}<small>{record.onset&&`Onset ${record.onset} · `}{record.relationship} · {record.action} · {record.outcome}</small>{record.serious==="Yes"&&<small>{String(record.details?.expectedness||"")} · {String(record.details?.susar||"No")} SUSAR · {String(record.details?.pvSyncStatus||"Ready for PV synchronization")}</small>}{record.comment&&<small>CRC: {record.comment}</small>}</span><span>{record.grade}</span><span>{record.status}</span><span>{selectedRecordId===record.id?"Close":canEditAe?"Open / Edit":"Review"}</span></div>
              {(!isAeForm||selectedRecordId===record.id)&&<div className="record-review-panel">
                {isAeForm&&<div className="ae-review-details"><h4>Complete AE / SAE Record Details</h4><p><b>AE / SAE term</b><span>{record.term}</span></p><p><b>CTCAE grade</b><span>{record.grade}</span></p><p><b>Status</b><span>{record.status}</span></p><p><b>Onset</b><span>{record.onset||"—"}</span></p><p><b>Serious</b><span>{record.serious}</span></p><p><b>Relationship</b><span>{record.relationship||"—"}</span></p><p><b>Action taken</b><span>{record.action||"—"}</span></p><p><b>Outcome</b><span>{record.outcome||"—"}</span></p><p><b>Clinical comments</b><span>{record.comment||"—"}</span></p>{Object.entries(record.details||{}).filter(([key,value])=>key!=="pvSyncStatus"&&value!==""&&value!==null&&value!==undefined&&(!Array.isArray(value)||value.length>0)).map(([key,value])=><p key={key}><b>{detailLabel(key)}</b><span>{detailValue(value)}</span></p>)}<p><b>PV synchronization status</b><span>{String(record.details?.pvSyncStatus||"EDC only")}</span></p>{canSoftDeleteAe&&<div className="record-edit-actions"><span>{canEditAe?"Selected record is editable in the form above.":"Administrator control: clinical data remain read-only; deletion is recoverable and audited."}</span><button type="button" onClick={()=>deleteRecord(record.id)}>Soft Delete</button></div>}</div>}
                <div className="review-thread"><h4>Review Comments and Queries</h4><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field={`${selected.form} record #${record.id} — ${record.term}`} role={role} />{(record.reviewComments||[]).map((comment,index)=><p key={`${record.id}-${index}`}>{comment}</p>)}{!(record.reviewComments||[]).length&&<p>No review comments yet.</p>}<div><input value={reviewDrafts[record.id]||""} onChange={event=>setReviewDrafts(current=>({...current,[record.id]:event.target.value}))} placeholder="Write review comment or query"/><button onClick={()=>addReviewComment(record.id)}>Add Comment</button></div></div>
              </div>}
            </div>)}
          </div>{isAeForm&&<details className="audit-trail"><summary>AE Audit Trail ({auditEvents.length}) · Recoverable deleted records ({deletedRecords.length})</summary><div className="audit-content"><section><h4>Append-only action history</h4>{auditEvents.length===0?<p>No audited AE actions yet.</p>:auditEvents.slice().reverse().map(event=><p key={event.id}><b>{event.action} · AE #{event.recordId}</b><span>{event.actor} · {new Date(event.timestamp).toLocaleString()}</span><small>{event.detail}</small></p>)}</section><section><h4>Deleted records retained for recovery</h4>{deletedRecords.length===0?<p>No deleted AE/SAE records.</p>:deletedRecords.map(record=><div className="deleted-record" key={record.id}><span><b>AE #{record.id} · {record.term}</b><small>{record.serious==="Yes"?"SAE":"AE"} · Grade {record.grade} · {record.status}</small></span>{(role==="admin"||role==="dm")?<button type="button" onClick={()=>restoreRecord(record.id)}>Restore</button>:<em>Recovery restricted</em>}</div>)}</section></div></details>}</>}
          {!isTumorForm && !isLymphomaForm && <footer>{canEditLog&&!isAeForm&&<button className="submit-review" onClick={()=>saveSubjectLog()}>Save Log</button>}<button>View Summary</button><button>Export Log</button><button>Link to Visit</button><span className="log-save-status">{logSavedAt?`Saved ${logSavedAt}`:"No saved records"}</span></footer>}
        </section>
      )}

      {isEligibility(selected) && (
        <section className="enhanced-card eligibility-card">
          <div className="workflow-strip">
            {["Draft", "Pending Review", "In Review", "Approved"].map((step, index) => <span className={workflow === step ? "active" : ""} key={step}><b>{index + 1}</b>{step}</span>)}
          </div>
          <h2>Screening: demographics and protocol eligibility</h2>
          <p>CRC must complete every required demographic field and answer Yes or No for every criterion. The completion box is checked automatically when an answer is recorded.</p>
          <fieldset className="demographics-grid">
            <legend>Subject demographics</legend>
            <label>Subject Initials *<input value={demographics.initials} onChange={event => setDemographics(current => ({...current, initials: event.target.value}))} disabled={role === "medical"} /><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field="Subject Initials" role={role} label="Q" /></label>
            <label>Date of Birth *<input type="date" value={demographics.birthDate} onChange={event => setDemographics(current => ({...current, birthDate: event.target.value}))} disabled={role === "medical"} /><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field="Date of Birth" role={role} label="Q" /></label>
            <label>Sex at Birth *<select value={demographics.sex} onChange={event => setDemographics(current => ({...current, sex: event.target.value}))} disabled={role === "medical"}><option value="">Select</option><option>Female</option><option>Male</option><option>Intersex</option><option>Unknown</option></select><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field="Sex at Birth" role={role} label="Q" /></label>
            <label>Race *<select value={demographics.race} onChange={event => setDemographics(current => ({...current, race: event.target.value}))} disabled={role === "medical"}><option value="">Select</option><option>Asian</option><option>Black or African American</option><option>White</option><option>American Indian or Alaska Native</option><option>Native Hawaiian or Other Pacific Islander</option><option>Other</option></select><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field="Race" role={role} label="Q" /></label>
            <label>Ethnicity *<select value={demographics.ethnicity} onChange={event => setDemographics(current => ({...current, ethnicity: event.target.value}))} disabled={role === "medical"}><option value="">Select</option><option>Hispanic or Latino</option><option>Not Hispanic or Latino</option><option>Not reported</option><option>Unknown</option></select><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field="Ethnicity" role={role} label="Q" /></label>
          </fieldset>
          <div className="criteria-list">
            <div className="criteria-heading"><b>Done</b><b>Protocol criterion</b><b>Answer</b><b>CRC comment</b></div>
            {criteria.map((criterion, index) => <div className="criterion-row" key={criterion}>
              <input type="checkbox" checked={Boolean(criteriaAnswers[index])} readOnly aria-label={`Criterion ${index + 1} completed`} />
              <span><b>{index + 1}.</b> {criterion} <ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field={`I/E Criterion ${index + 1}`} role={role} /></span>
              <span className="yes-no">
                <label><input type="checkbox" checked={criteriaAnswers[index] === "Yes"} onChange={() => setCriteriaAnswers(current => ({...current, [index]: "Yes"}))} disabled={role === "medical"} />Yes</label>
                <label><input type="checkbox" checked={criteriaAnswers[index] === "No"} onChange={() => setCriteriaAnswers(current => ({...current, [index]: "No"}))} disabled={role === "medical"} />No</label>
              </span>
              <input value={criteriaComments[index] || ""} onChange={event => setCriteriaComments(current => ({...current, [index]: event.target.value}))} placeholder="CRC comment" disabled={role === "medical"} />
            </div>)}
          </div>
          <label className="upload-control eligibility-upload">Upload Supporting Documents
            <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png" />
          </label>
          <div className="eligibility-actions">
            {role === "medical"
              ? <><label className="medical-review-comment">Medical Monitor Comment<textarea value={medicalComment} onChange={event => setMedicalComment(event.target.value)} placeholder="Review comment, clarification, or approval rationale" /></label><button onClick={() => { saveScreening(); changeWorkflow("In Review"); }}>Start Review</button><button className="approve" disabled={workflow !== "Pending Review" && workflow !== "In Review"} onClick={() => { saveScreening(); changeWorkflow("Approved"); onEligibilityApproved?.(); }}>Confirm Eligible and Enroll</button><button onClick={() => { saveScreening(); changeWorkflow("Information Requested"); }}>Write Query / Request Information</button></>
              : <><span className={`completion-state ${screeningComplete ? "complete" : ""}`}>{screeningComplete ? "All required screening fields complete" : "Complete all demographics and Yes/No answers to submit"}</span><button className="submit-review" disabled={!screeningComplete} onClick={() => { saveScreening(); changeWorkflow("Pending Review"); }}>Done — Submit for Medical Monitor Review</button></>}
          </div>
        </section>
      )}

      {!rangeRows.length && !isLog(selected.form) && !isEligibility(selected) && !isPhysicalExamForm && (
        <section className="enhanced-card standard-crf">
          <h2>Protocol CRF</h2>
          <label><span><b>Assessment performed?</b><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field="Assessment performed" role={role} label="Q" /></span><select><option>Yes</option><option>No</option><option>Not applicable</option></select></label>
          <label><span><b>Assessment / event date</b><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field="Assessment / event date" role={role} label="Q" /></span><input type="date" /></label>
          <label><span><b>Result or status</b><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field="Result or status" role={role} label="Q" /></span><textarea placeholder="Enter protocol-required result" /></label>
          <label><span><b>Clinically significant?</b><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field="Clinically significant" role={role} label="Q" /></span><select><option>No</option><option>Yes</option></select></label>
          <label><span><b>Comments</b><ItemQueryButton trial={trial} site={selected.site} subject={selected.subject} visit={selected.visit} form={selected.form} field="Comments" role={role} label="Q" /></span><textarea /></label>
          <footer><button>Save Draft</button><button className="submit-review">Submit</button><button>Open Query</button></footer>
        </section>
      )}
      {!isEligibility(selected)&&selected.visit!=="Subject-Level Logs"&&(role==="crc"||role==="admin")&&availableVisits.length>0&&onOpenVisit&&onCreateUnscheduled&&onDiscontinue&&<VisitCompletionWorkflow subject={selected.subject} currentVisit={selected.visit} availableVisits={availableVisits} onOpenVisit={onOpenVisit} onCreateUnscheduled={onCreateUnscheduled} onDiscontinue={onDiscontinue}/>}
    </article>
  );
}
