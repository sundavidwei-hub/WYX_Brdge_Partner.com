"use client";

import { useEffect, useMemo, useState } from "react";

type SelectedEdc = {
  site: string;
  subject: string;
  visit: string;
  form: string;
};

type Props = {
  selected: SelectedEdc;
  trial: string;
  role: string;
};

type RangeDefinition = {
  label: string;
  unit: string;
  low?: number;
  high?: number;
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
    { label: "WBC", unit: "x10³/µL", low: 3.5, high: 10.5 },
    { label: "ANC", unit: "x10³/µL", low: 1.5, high: 8 },
    { label: "Platelets", unit: "x10³/µL", low: 150, high: 400 },
    { label: "RBC", unit: "x10⁶/µL", low: 4.2, high: 5.8 },
    { label: "Lymphocytes", unit: "x10³/µL", low: 1, high: 4.8 },
    { label: "HCT", unit: "%", low: 35, high: 50 },
  ],
  chemistry: [
    { label: "Creatinine", unit: "mg/dL", low: 0.6, high: 1.2 },
    { label: "BUN", unit: "mg/dL", low: 7, high: 20 },
    { label: "Total Bilirubin", unit: "mg/dL", low: 0.1, high: 1.2 },
    { label: "AST", unit: "U/L", low: 10, high: 40 },
    { label: "ALT", unit: "U/L", low: 10, high: 40 },
    { label: "ALP", unit: "U/L", low: 30, high: 120 },
    { label: "Albumin", unit: "g/dL", low: 3.5, high: 5 },
    { label: "Sodium", unit: "mmol/L", low: 136, high: 145 },
    { label: "Potassium", unit: "mmol/L", low: 3.5, high: 5 },
    { label: "Calcium", unit: "mg/dL", low: 8.5, high: 10.5 },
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
  "Adverse Event",
  "Non-Drug Therapy",
  "Tumor Assessment",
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
  selected.form.includes("Inclusion") ||
  selected.form.includes("Eligibility") ||
  selected.form.includes("Medical Monitor");

const isLog = (form: string) => logForms.some(label => form.includes(label));

export default function EnhancedEdcCrf({ selected, trial, role }: Props) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [records, setRecords] = useState<Array<{ id: number; term: string; status: string; grade: string; onset: string; serious: string; relationship: string; action: string; outcome: string; comment: string }>>([]);
  const [draftTerm, setDraftTerm] = useState("");
  const [draftGrade, setDraftGrade] = useState("1");
  const [aeDetail, setAeDetail] = useState({ onset: "", ongoing: "Yes", resolution: "", serious: "No", relationship: "Not related", action: "None", outcome: "Ongoing", comment: "", hospitalization: "", lifeThreatening: "No", death: "No" });
  const [workflow, setWorkflow] = useState("Draft");
  const [uploadedFile, setUploadedFile] = useState("");
  const kind = formKind(selected.form);
  const isAeForm = selected.form.includes("Adverse Event");
  const rangeRows = useMemo(() => ranges[kind] || [], [kind]);

  useEffect(() => {
    setValues({});
    setRecords([]);
    setDraftTerm("");
    setAeDetail({ onset: "", ongoing: "Yes", resolution: "", serious: "No", relationship: "Not related", action: "None", outcome: "Ongoing", comment: "", hospitalization: "", lifeThreatening: "No", death: "No" });
    setWorkflow("Draft");
    setUploadedFile("");
  }, [selected.site, selected.subject, selected.visit, selected.form]);

  const addRecord = () => {
    if (!draftTerm.trim()) return;
    setRecords(current => [
      ...current,
      { id: current.length + 1, term: draftTerm.trim(), status: aeDetail.ongoing === "Yes" ? "Ongoing" : aeDetail.outcome, grade: draftGrade, onset: aeDetail.onset, serious: aeDetail.serious, relationship: aeDetail.relationship, action: aeDetail.action, outcome: aeDetail.outcome, comment: aeDetail.comment },
    ]);
    setDraftTerm("");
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

  const criteria = trial === "EAL-HCC-001"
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

  return (
    <article className="document-only enhanced-crf">
      <header className="enhanced-head">
        <div>
          <p>{trial} / {selected.site} / {selected.subject} / {selected.visit}</p>
          <h1>{selected.form}</h1>
        </div>
        <span className="enhanced-status">{workflow}</span>
      </header>

      {rangeRows.length > 0 && (
        <section className="enhanced-card">
          <div className="card-head">
            <div><h2>Validated clinical measurements</h2><p>Normal ranges are preloaded and checked as values are entered.</p></div>
            <label className="upload-control">Upload Lab Report
              <input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={event => setUploadedFile(event.target.files?.[0]?.name || "")} />
            </label>
          </div>
          {uploadedFile && <p className="upload-preview">Attached source: <b>{uploadedFile}</b> · ready for preview and version tracking</p>}
          <div className="range-table">
            <div className="range-header"><b>Parameter</b><b>Normal range</b><b>Value</b><b>Validation</b></div>
            {rangeRows.map(row => {
              const warning = warningFor(row);
              return <div className={`range-row ${warning ? "warn" : ""}`} key={row.label}>
                <span><b>{row.label}</b><small>{row.unit}</small></span>
                <span>{row.low ?? "–"} to {row.high ?? "–"}</span>
                <input type="number" step="any" value={values[row.label] || ""} onChange={event => setValues(current => ({ ...current, [row.label]: event.target.value }))} />
                <span className="range-result">{warning || (values[row.label] ? "Within range" : "Awaiting value")}</span>
              </div>;
            })}
          </div>
          <label className="clinical-comment">Clinical comment<textarea placeholder="Required when a clinically significant abnormality is confirmed" /></label>
        </section>
      )}

      {isLog(selected.form) && (
        <section className="enhanced-card">
          <div className="card-head">
            <div><h2>Subject-level repeating log</h2><p>Available from every visit and retained centrally for this subject.</p></div>
            <button onClick={addRecord}>+ Add New</button>
          </div>
          {isAeForm ? <div className="ae-detail-grid">
            <label>AE term<input value={draftTerm} onChange={event => setDraftTerm(event.target.value)} placeholder="Enter MedDRA-compatible event term" /></label>
            <label>Onset date<input type="date" value={aeDetail.onset} onChange={event => setAeDetail(current => ({...current,onset:event.target.value}))} /></label>
            <label>CTCAE grade<select value={draftGrade} onChange={event => setDraftGrade(event.target.value)}><option value="1">Grade 1</option><option value="2">Grade 2</option><option value="3">Grade 3</option><option value="4">Grade 4</option><option value="5">Grade 5</option></select></label>
            <label>Ongoing?<select value={aeDetail.ongoing} onChange={event => setAeDetail(current => ({...current,ongoing:event.target.value}))}><option>Yes</option><option>No</option></select></label>
            {aeDetail.ongoing === "No" && <label>Resolution date<input type="date" value={aeDetail.resolution} onChange={event => setAeDetail(current => ({...current,resolution:event.target.value}))} /></label>}
            <label>Serious AE?<select value={aeDetail.serious} onChange={event => setAeDetail(current => ({...current,serious:event.target.value}))}><option>No</option><option>Yes</option></select></label>
            <label>Relationship<select value={aeDetail.relationship} onChange={event => setAeDetail(current => ({...current,relationship:event.target.value}))}><option>Not related</option><option>Unlikely related</option><option>Possibly related</option><option>Probably related</option><option>Definitely related</option></select></label>
            <label>Action taken<select value={aeDetail.action} onChange={event => setAeDetail(current => ({...current,action:event.target.value}))}><option>None</option><option>Dose interrupted</option><option>Dose reduced</option><option>Treatment discontinued</option><option>Concomitant medication</option><option>Hospitalization</option></select></label>
            <label>Outcome<select value={aeDetail.outcome} onChange={event => setAeDetail(current => ({...current,outcome:event.target.value}))}><option>Ongoing</option><option>Recovered / resolved</option><option>Recovering / resolving</option><option>Resolved with sequelae</option><option>Fatal</option><option>Unknown</option></select></label>
            <label className="ae-wide">Clinical comments<textarea value={aeDetail.comment} onChange={event => setAeDetail(current => ({...current,comment:event.target.value}))} placeholder="Management, treatment, course and supporting clinical detail" /></label>
            {aeDetail.serious === "Yes" && <fieldset className="sae-fields ae-wide"><legend>Serious adverse event details - synchronized to PV</legend><label>Hospitalization / prolongation?<select value={aeDetail.hospitalization} onChange={event => setAeDetail(current => ({...current,hospitalization:event.target.value}))}><option value="">Select</option><option>Yes</option><option>No</option></select></label><label>Life-threatening?<select value={aeDetail.lifeThreatening} onChange={event => setAeDetail(current => ({...current,lifeThreatening:event.target.value}))}><option>No</option><option>Yes</option></select></label><label>Death?<select value={aeDetail.death} onChange={event => setAeDetail(current => ({...current,death:event.target.value}))}><option>No</option><option>Yes</option></select></label><label>Initial awareness date/time<input type="datetime-local" /></label><label>SAE narrative<textarea placeholder="Describe seriousness criterion, treatment, follow-up and reporter assessment" /></label></fieldset>}
            <button className="submit-review ae-wide" onClick={addRecord}>Add AE to Subject Log</button>
          </div> : <div className="log-entry">
              <input value={draftTerm} onChange={event => setDraftTerm(event.target.value)} placeholder="Clinical term, medication, therapy or assessment" />
              <select value={draftGrade} onChange={event => setDraftGrade(event.target.value)}><option value="1">Grade 1</option><option value="2">Grade 2</option><option value="3">Grade 3</option><option value="4">Grade 4</option><option value="N/A">N/A</option></select>
              <button onClick={addRecord}>Add record</button>
            </div>}
          <div className="log-table">
            <div><b>#</b><b>Term</b><b>Grade</b><b>Status</b><b>Action</b></div>
            {records.length === 0 && <p>No records yet. Use Add New to create the first entry.</p>}
            {records.map(record => <div key={record.id}><span>{record.id}</span><span>{record.term}{record.serious === "Yes" && <small className="sae-badge">SAE</small>}</span><span>{record.grade}</span><span>{record.status}</span><button onClick={() => setRecords(current => current.filter(item => item.id !== record.id))}>Delete</button></div>)}
          </div>
          <footer><button>View Summary</button><button>Export Log</button><button>Link to Visit</button></footer>
        </section>
      )}

      {isEligibility(selected) && (
        <section className="enhanced-card eligibility-card">
          <div className="workflow-strip">
            {["Draft", "Pending Review", "In Review", "Approved"].map((step, index) => <span className={workflow === step ? "active" : ""} key={step}><b>{index + 1}</b>{step}</span>)}
          </div>
          <h2>Protocol eligibility criteria</h2>
          <p>CRC must answer every item before submission. Medical Monitor approval activates enrollment and IWRS randomization.</p>
          <div className="criteria-list">
            {criteria.map((criterion, index) => <label key={criterion}><span><b>{index + 1}.</b>{criterion}</span><select defaultValue=""><option value="" disabled>Select</option><option>Yes - verified</option><option>No</option><option>Information requested</option></select><input placeholder="Comment" /></label>)}
          </div>
          <label className="upload-control eligibility-upload">Upload Supporting Documents
            <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png" />
          </label>
          <div className="eligibility-actions">
            {role === "medical"
              ? <><button onClick={() => setWorkflow("In Review")}>Start Review</button><button className="approve" onClick={() => setWorkflow("Approved")}>Approve and Notify Site</button><button onClick={() => setWorkflow("Info Requested")}>Request Information</button></>
              : <button className="submit-review" onClick={() => setWorkflow("Pending Review")}>Submit for Medical Monitor Review</button>}
          </div>
        </section>
      )}

      {!rangeRows.length && !isLog(selected.form) && !isEligibility(selected) && (
        <section className="enhanced-card standard-crf">
          <h2>Protocol CRF</h2>
          <label>Assessment performed?<select><option>Yes</option><option>No</option><option>Not applicable</option></select></label>
          <label>Assessment / event date<input type="date" /></label>
          <label>Result or status<textarea placeholder="Enter protocol-required result" /></label>
          <label>Clinically significant?<select><option>No</option><option>Yes</option></select></label>
          <label>Comments<textarea /></label>
          <footer><button>Save Draft</button><button className="submit-review">Submit</button><button>Open Query</button></footer>
        </section>
      )}
    </article>
  );
}
