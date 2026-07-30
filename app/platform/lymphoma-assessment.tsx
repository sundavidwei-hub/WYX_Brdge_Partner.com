"use client";

import { useMemo, useState } from "react";

type LymphomaLesion = {
  id: number;
  type: string;
  site: string;
  description: string;
  longAxis: number;
  shortAxis: number;
  suv: number;
  deauville: number;
  status: string;
};

type OtherLesion = {
  id: number;
  type: string;
  site: string;
  description: string;
  status: string;
  deauville: number;
};

export default function LymphomaAssessment({editable=true}:{editable?:boolean}) {
  const [meta, setMeta] = useState({ performed: "Yes", reason: "", date: "", timepoint: "Screening / Baseline", modality: "PET/CT", version: "2016", overallDeauville: "3", baselineSpd: "", nadirSpd: "", pdAction: "Continue Treatment", comments: "" });
  const [lesions, setLesions] = useState<LymphomaLesion[]>([]);
  const [nonTargets, setNonTargets] = useState<OtherLesion[]>([]);
  const [newLesions, setNewLesions] = useState<OtherLesion[]>([]);
  const [draft, setDraft] = useState({ type: "Nodal", site: "Cervical", description: "", longAxis: "", shortAxis: "", suv: "", deauville: "3", status: "Present and Measurable" });
  const [other, setOther] = useState({ type: "Non-Target", lesionType: "Nodal", site: "Cervical", description: "", status: "Present", deauville: "3" });
  const [marrow, setMarrow] = useState({ performed: "No", method: "PET/CT only", petResult: "Normal", biopsy: "No", biopsySite: "Iliac Crest", biopsyResult: "Normal", ihc: "No", flow: "No", overall: "Not Assessed" });
  const [organs, setOrgans] = useState({ spleenAssessed: "No", spleenLength: "", spleenStatus: "Not Evaluable", liverAssessed: "No", liverSize: "", liverStatus: "Not Evaluable" });

  const spd = lesions.reduce((total, lesion) => total + lesion.longAxis * lesion.shortAxis, 0);
  const baselineSpd = Number(meta.baselineSpd) || spd;
  const nadirSpd = Number(meta.nadirSpd) || Math.min(baselineSpd || spd, spd);
  const baselineChange = baselineSpd ? ((spd - baselineSpd) / baselineSpd) * 100 : 0;
  const nadirChange = nadirSpd ? ((spd - nadirSpd) / nadirSpd) * 100 : 0;
  const overallDeauville = Number(meta.overallDeauville);

  const response = useMemo(() => {
    if (!lesions.length) return "Not Evaluable";
    if (newLesions.length) return "PD";
    const allResolved = lesions.every(lesion => lesion.status === "Absent" || (lesion.type === "Nodal" && lesion.shortAxis < 10));
    const nonTargetsResolved = nonTargets.every(lesion => lesion.status === "Absent");
    if (allResolved && nonTargetsResolved && overallDeauville <= 3 && marrow.overall !== "Positive") return "CR";
    if (baselineChange <= -50 && overallDeauville <= 5) return "PR";
    if ((nadirChange >= 25 && spd - nadirSpd >= 5) || nonTargets.some(lesion => lesion.status === "Unequivocal Progression")) return "PD";
    return "SD";
  }, [lesions, newLesions, nonTargets, overallDeauville, marrow.overall, baselineChange, nadirChange, spd, nadirSpd]);

  const addTarget = () => {
    const longAxis = Number(draft.longAxis);
    const shortAxis = Number(draft.shortAxis);
    if (!draft.description.trim() || !longAxis || !shortAxis || lesions.length >= 6) return;
    setLesions(current => [...current, { id: current.length + 1, type: draft.type, site: draft.site, description: draft.description.trim(), longAxis, shortAxis: shortAxis || 0, suv: Number(draft.suv) || 0, deauville: Number(draft.deauville), status: draft.status }]);
    setDraft({ type: "Nodal", site: "Cervical", description: "", longAxis: "", shortAxis: "", suv: "", deauville: "3", status: "Present and Measurable" });
  };

  const addOther = () => {
    if (!other.description.trim()) return;
    const target = other.type === "New" ? newLesions : nonTargets;
    const record = { id: target.length + 1, type: other.lesionType, site: other.site, description: other.description.trim(), status: other.type === "New" ? "New" : other.status, deauville: Number(other.deauville) };
    if (other.type === "New") setNewLesions(current => [...current, record]);
    else setNonTargets(current => [...current, record]);
    setOther({ type: "Non-Target", lesionType: "Nodal", site: "Cervical", description: "", status: "Present", deauville: "3" });
  };

  return <div className="lymphoma-form">
    <fieldset><legend>A. Lugano Assessment</legend>
      <label>Assessment Performed? *<select value={meta.performed} onChange={event => setMeta(current => ({...current,performed:event.target.value}))}><option>Yes</option><option>No</option></select></label>
      {meta.performed === "No" && <label>If No, Reason<input value={meta.reason} onChange={event => setMeta(current => ({...current,reason:event.target.value}))} /></label>}
      <label>Assessment Date *<input type="date" value={meta.date} onChange={event => setMeta(current => ({...current,date:event.target.value}))} /></label>
      <label>Timepoint<select value={meta.timepoint} onChange={event => setMeta(current => ({...current,timepoint:event.target.value}))}>{["Screening / Baseline","Week 6","Week 12","Week 18","Week 24","Week 30","Week 36","Week 42","Week 48","End of Treatment","PD Repeat","Unscheduled"].map(item => <option key={item}>{item}</option>)}</select></label>
      <label>Imaging Modality<select value={meta.modality} onChange={event => setMeta(current => ({...current,modality:event.target.value}))}><option>PET/CT</option><option>CT only</option><option>MRI</option><option>PET/MRI</option></select></label>
      <label>Lugano Version<select value={meta.version} onChange={event => setMeta(current => ({...current,version:event.target.value}))}><option>2014</option><option>2016</option></select></label>
      <label>Overall Deauville Score<select value={meta.overallDeauville} onChange={event => setMeta(current => ({...current,overallDeauville:event.target.value}))}>{[1,2,3,4,5].map(item => <option key={item}>{item}</option>)}</select></label>
      <label>Baseline SPD (mm²)<input type="number" min="0" value={meta.baselineSpd} onChange={event => setMeta(current => ({...current,baselineSpd:event.target.value}))} placeholder="Auto from baseline if blank" /></label>
      <label>Nadir SPD (mm²)<input type="number" min="0" value={meta.nadirSpd} onChange={event => setMeta(current => ({...current,nadirSpd:event.target.value}))} placeholder="Auto from prior visits if blank" /></label>
    </fieldset>

    {meta.performed === "Yes" && <><fieldset><legend>B. Target Lesions - Maximum 6</legend>
      <label>Lesion Type<select value={draft.type} onChange={event => setDraft(current => ({...current,type:event.target.value}))}><option>Nodal</option><option>Extranodal</option></select></label>
      <label>Lesion Site<select value={draft.site} onChange={event => setDraft(current => ({...current,site:event.target.value}))}>{["Cervical","Supraclavicular","Axillary","Mediastinal","Hilar","Retroperitoneal","Mesenteric","Inguinal","Liver","Spleen","Bone Marrow","Lung","Bone","Other"].map(item => <option key={item}>{item}</option>)}</select></label>
      <label>Site Description *<input value={draft.description} onChange={event => setDraft(current => ({...current,description:event.target.value}))} /></label>
      <label>Long Axis LDi (mm) *<input type="number" min="0" value={draft.longAxis} onChange={event => setDraft(current => ({...current,longAxis:event.target.value}))} /></label>
      <label>Perpendicular Diameter (mm) *<input type="number" min="0" value={draft.shortAxis} onChange={event => setDraft(current => ({...current,shortAxis:event.target.value}))} /></label>
      <label>SUVmax<input type="number" min="0" step="any" value={draft.suv} onChange={event => setDraft(current => ({...current,suv:event.target.value}))} /></label>
      <label>Deauville Score<select value={draft.deauville} onChange={event => setDraft(current => ({...current,deauville:event.target.value}))}>{[1,2,3,4,5].map(item => <option key={item}>{item}</option>)}</select></label>
      <label>Lesion Status<select value={draft.status} onChange={event => setDraft(current => ({...current,status:event.target.value}))}><option>Present and Measurable</option><option>Present but Not Measurable</option><option>Absent</option><option>Not Evaluable</option></select></label>
      <button onClick={addTarget} disabled={lesions.length >= 6}>+ Add Target Lesion</button>
      {draft.longAxis && Number(draft.longAxis) < (draft.type === "Nodal" ? 15 : 10) && <p className="form-query">Measurement query: a target {draft.type.toLowerCase()} lesion should have a long diameter of at least {draft.type === "Nodal" ? "15" : "10"} mm.</p>}
      <div className="lesion-list lymphoma-wide">{lesions.length === 0 ? <p>No lymphoma target lesions entered.</p> : lesions.map(lesion => <div key={lesion.id}><b>LYM-{lesion.id}</b><span>{lesion.type} · {lesion.site} · {lesion.description}</span><span>{lesion.longAxis} × {lesion.shortAxis} = {lesion.longAxis * lesion.shortAxis} mm² · DS {lesion.deauville}</span>{editable&&<button onClick={() => setLesions(current => current.filter(item => item.id !== lesion.id))}>Delete</button>}</div>)}</div>
    </fieldset>

    <fieldset><legend>C. Non-Target and New Lesions</legend>
      <label>Lesion Group<select value={other.type} onChange={event => setOther(current => ({...current,type:event.target.value}))}><option>Non-Target</option><option>New</option></select></label>
      <label>Lesion Type<select value={other.lesionType} onChange={event => setOther(current => ({...current,lesionType:event.target.value}))}><option>Nodal</option><option>Extranodal</option></select></label>
      <label>Site<input value={other.site} onChange={event => setOther(current => ({...current,site:event.target.value}))} /></label>
      <label>Description *<input value={other.description} onChange={event => setOther(current => ({...current,description:event.target.value}))} /></label>
      {other.type === "Non-Target" && <label>Status<select value={other.status} onChange={event => setOther(current => ({...current,status:event.target.value}))}><option>Present</option><option>Absent</option><option>Unequivocal Progression</option><option>Not Evaluable</option></select></label>}
      <label>Deauville Score<select value={other.deauville} onChange={event => setOther(current => ({...current,deauville:event.target.value}))}>{[1,2,3,4,5].map(item => <option key={item}>{item}</option>)}</select></label>
      <button onClick={addOther}>+ Add {other.type} Lesion</button>
      <div className="lesion-list lymphoma-wide">{nonTargets.map(item => <div key={`nt-${item.id}`}><b>NT-{item.id}</b><span>{item.type} · {item.site} · {item.description}</span><span>{item.status} · DS {item.deauville}</span>{editable&&<button onClick={() => setNonTargets(current => current.filter(row => row.id !== item.id))}>Delete</button>}</div>)}{newLesions.map(item => <div className="new-lesion" key={`new-${item.id}`}><b>NEW-{item.id}</b><span>{item.type} · {item.site} · {item.description}</span><span>Automatic PD trigger</span>{editable&&<button onClick={() => setNewLesions(current => current.filter(row => row.id !== item.id))}>Delete</button>}</div>)}</div>
    </fieldset>

    <fieldset><legend>D. Bone Marrow Assessment</legend>
      <label>Bone Marrow Assessed?<select value={marrow.performed} onChange={event => setMarrow(current => ({...current,performed:event.target.value}))}><option>No</option><option>Yes</option></select></label>
      {marrow.performed === "Yes" && <><label>Method<select value={marrow.method} onChange={event => setMarrow(current => ({...current,method:event.target.value}))}><option>PET/CT only</option><option>Biopsy only</option><option>PET/CT + Biopsy</option></select></label><label>PET/CT Result<select value={marrow.petResult} onChange={event => setMarrow(current => ({...current,petResult:event.target.value}))}><option>Normal</option><option>Abnormal - involvement suspected</option><option>Equivocal</option></select></label><label>Biopsy Performed?<select value={marrow.biopsy} onChange={event => setMarrow(current => ({...current,biopsy:event.target.value}))}><option>No</option><option>Yes</option></select></label>{marrow.biopsy === "Yes" && <><label>Biopsy Site<select value={marrow.biopsySite} onChange={event => setMarrow(current => ({...current,biopsySite:event.target.value}))}><option>Iliac Crest</option><option>Sternum</option><option>Other</option></select></label><label>Biopsy Result<select value={marrow.biopsyResult} onChange={event => setMarrow(current => ({...current,biopsyResult:event.target.value}))}><option>Normal</option><option>Nodular Involvement</option><option>Diffuse Involvement</option><option>Mixed</option><option>Equivocal</option></select></label><label>IHC Performed?<select value={marrow.ihc} onChange={event => setMarrow(current => ({...current,ihc:event.target.value}))}><option>No</option><option>Yes</option></select></label><label>Flow Cytometry Performed?<select value={marrow.flow} onChange={event => setMarrow(current => ({...current,flow:event.target.value}))}><option>No</option><option>Yes</option></select></label></>}</>}
      <label>Overall Marrow Status<select value={marrow.overall} onChange={event => setMarrow(current => ({...current,overall:event.target.value}))}><option>Not Assessed</option><option>Negative</option><option>Positive</option></select></label>
    </fieldset>

    <fieldset><legend>E. Spleen and Liver Assessment</legend>
      <label>Spleen Assessed?<select value={organs.spleenAssessed} onChange={event => setOrgans(current => ({...current,spleenAssessed:event.target.value}))}><option>No</option><option>Yes</option></select></label>
      {organs.spleenAssessed === "Yes" && <><label>Splenic Vertical Length (cm)<input type="number" min="0" step="any" value={organs.spleenLength} onChange={event => setOrgans(current => ({...current,spleenLength:event.target.value}))} /></label><label>Spleen Status<select value={organs.spleenStatus} onChange={event => setOrgans(current => ({...current,spleenStatus:event.target.value}))}><option>Normal</option><option>Enlarged</option><option>Nodules Present</option><option>Not Evaluable</option></select></label></>}
      <label>Liver Assessed?<select value={organs.liverAssessed} onChange={event => setOrgans(current => ({...current,liverAssessed:event.target.value}))}><option>No</option><option>Yes</option></select></label>
      {organs.liverAssessed === "Yes" && <><label>Liver Size Below Costal Margin (cm)<input type="number" min="0" step="any" value={organs.liverSize} onChange={event => setOrgans(current => ({...current,liverSize:event.target.value}))} /></label><label>Liver Status<select value={organs.liverStatus} onChange={event => setOrgans(current => ({...current,liverStatus:event.target.value}))}><option>Normal</option><option>Enlarged</option><option>Nodules Present</option><option>Not Evaluable</option></select></label></>}
    </fieldset>

    <section className={`recist-summary response-${response.toLowerCase().replace(" ","-")}`}><div><small>Current SPD</small><strong>{spd.toFixed(1)} mm²</strong></div><div><small>Change from Baseline</small><strong>{baselineChange.toFixed(1)}%</strong></div><div><small>Overall Deauville</small><strong>{meta.overallDeauville}</strong></div><div><small>Lugano Response</small><strong>{response}</strong></div></section>
    {response === "PD" && <label>PD Subject Action<select value={meta.pdAction} onChange={event => setMeta(current => ({...current,pdAction:event.target.value}))}><option>Continue Treatment</option><option>Terminate Treatment</option><option>Confirmatory Scan Planned</option></select></label>}
    <label className="lymphoma-comments">Assessment Comments<textarea value={meta.comments} onChange={event => setMeta(current => ({...current,comments:event.target.value}))} /></label>
    <footer><button>Save Assessment</button><button className="submit-review">Submit for Review</button><button>Export</button><button>View Summary</button></footer></>}
  </div>;
}
