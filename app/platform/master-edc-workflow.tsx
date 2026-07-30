"use client";

import { useMemo, useState } from "react";

const bodySystems = ["Appearance","Skin","Eye","Ear / Nose / Throat","Head / Neck","Heart","Chest / Lung","Abdomen","Extremities","Lymph Nodes","Musculoskeletal","Neurological","Other"];
const unscheduledReasons = ["Adverse Event","Serious Adverse Event","Laboratory Abnormality","ECG Abnormality","Clinical Concern","Subject Request","Sponsor Request","Other"];
const unscheduledAssessments = ["Physical Examination","Vital Signs","ECOG Performance Status","12-Lead ECG","Hematology","Serum Chemistry","Adverse Event Assessment"];

export function PhysicalExamForm() {
  const [performed,setPerformed]=useState("Yes");
  const [examDate,setExamDate]=useState("");
  const [ecog,setEcog]=useState("");
  const [rows,setRows]=useState<Record<string,{result:string;comment:string}>>(()=>Object.fromEntries(bodySystems.map(system=>[system,{result:"",comment:""}])));
  const incomplete=performed==="Yes"&&(!examDate||!ecog||bodySystems.some(system=>!rows[system].result||(rows[system].result==="Abnormal - CS"&&!rows[system].comment)));
  return <section className="enhanced-card master-exam">
    <div className="card-head"><div><h2>Physical Examination and ECOG</h2><p>All 13 body systems are reviewed. A description is required for clinically significant findings.</p></div><span className={incomplete?"master-pending":"master-complete"}>{incomplete?"Incomplete":"Complete"}</span></div>
    <div className="master-form-grid">
      <label>Physical Exam Performed?<select value={performed} onChange={event=>setPerformed(event.target.value)}><option>Yes</option><option>No</option></select></label>
      {performed==="No"?<label>Reason Not Performed *<input required /></label>:<><label>Exam Date *<input type="date" value={examDate} onChange={event=>setExamDate(event.target.value)}/></label><label>ECOG Performance Status *<select value={ecog} onChange={event=>setEcog(event.target.value)}><option value="">Select</option>{[0,1,2,3,4,5].map(score=><option key={score}>{score}</option>)}</select></label></>}
    </div>
    {performed==="Yes"&&<div className="exam-table"><div><b>Body System</b><b>Result</b><b>Required description for CS / reason if not done</b></div>{bodySystems.map(system=><div key={system}><span>{system}</span><select value={rows[system].result} onChange={event=>setRows(current=>({...current,[system]:{...current[system],result:event.target.value}}))}><option value="">Select</option><option>Normal</option><option>Abnormal - NCS</option><option>Abnormal - CS</option><option>Not Done</option></select><input value={rows[system].comment} onChange={event=>setRows(current=>({...current,[system]:{...current[system],comment:event.target.value}}))} placeholder={rows[system].result==="Abnormal - CS"?"Required clinical description":rows[system].result==="Not Done"?"Required reason":"Comment"}/></div>)}</div>}
    <footer><button>Save</button><button>Edit</button><button className="submit-review" disabled={incomplete}>Mark Complete</button><button>Export</button></footer>
  </section>;
}

type VisitWorkflowProps = {
  subject: string;
  currentVisit: string;
  availableVisits: string[];
  onOpenVisit: (visit:string)=>void;
  onCreateUnscheduled: (date:string,reason:string,assessments:string[])=>void;
  onDiscontinue: (reason:string)=>void;
};

export function VisitCompletionWorkflow({subject,currentVisit,availableVisits,onOpenVisit,onCreateUnscheduled,onDiscontinue}:VisitWorkflowProps){
  const [visitDate,setVisitDate]=useState("");
  const [complete,setComplete]=useState<Record<string,boolean>>({});
  const [decision,setDecision]=useState("");
  const [differentVisit,setDifferentVisit]=useState("");
  const [unscheduledDate,setUnscheduledDate]=useState("");
  const [unscheduledReason,setUnscheduledReason]=useState("");
  const [otherReason,setOtherReason]=useState("");
  const [assessments,setAssessments]=useState<string[]>([]);
  const [discontinueReason,setDiscontinueReason]=useState("");
  const [created,setCreated]=useState("");
  const currentIndex=availableVisits.indexOf(currentVisit);
  const nextVisit=availableVisits[currentIndex+1]||"End of Treatment";
  const isEot=/End of Treatment|Early Termination/i.test(currentVisit);
  const isSafety=/Safety Follow-up 1|30-Day Safety/i.test(currentVisit);
  const isSecondSafety=/Safety Follow-up 2/i.test(currentVisit);
  const checklist=useMemo(()=>["Visit Date","Physical Examination","Vital Signs","ECOG Performance Status","12-Lead ECG","Hematology","Serum Chemistry","Coagulation","Study Drug Administration","Adverse Events Reviewed","Concomitant Medications Reviewed"],[]);
  const allComplete=Boolean(visitDate)&&checklist.every(item=>item==="Visit Date"||complete[item]);
  const dateWindow=useMemo(()=>{
    if(!visitDate)return null;
    const base=new Date(`${visitDate}T00:00:00`);
    const interval=isEot?30:isSafety||isSecondSafety?90:14;
    const tolerance=isEot?7:isSafety||isSecondSafety?14:3;
    const expected=new Date(base);expected.setDate(expected.getDate()+interval);
    const earliest=new Date(expected);earliest.setDate(earliest.getDate()-tolerance);
    const latest=new Date(expected);latest.setDate(latest.getDate()+tolerance);
    return {expected:expected.toLocaleDateString(),earliest:earliest.toLocaleDateString(),latest:latest.toLocaleDateString()};
  },[visitDate,isEot,isSafety,isSecondSafety]);
  const toggleAssessment=(item:string)=>setAssessments(current=>current.includes(item)?current.filter(value=>value!==item):[...current,item]);
  const schedule=(visit:string)=>{onOpenVisit(visit);setCreated(`${visit} created and opened.`)};
  return <section className="enhanced-card visit-workflow">
    <div className="card-head"><div><h2>Visit Completion Workflow</h2><p>{currentVisit} · Subject {subject}</p></div><span className={allComplete?"master-complete":"master-pending"}>{allComplete?"Ready":"Required data pending"}</span></div>
    <label className="visit-date">Visit Date *<input type="date" value={visitDate} onChange={event=>setVisitDate(event.target.value)}/></label>
    <div className="visit-checklist">{checklist.map(item=><label key={item}><input type="checkbox" checked={item==="Visit Date"?Boolean(visitDate):Boolean(complete[item])} disabled={item==="Visit Date"} onChange={event=>setComplete(current=>({...current,[item]:event.target.checked}))}/><span>{item}</span><b>{item==="Visit Date"?(visitDate?"Completed":"Pending"):complete[item]?"Completed":"Pending"}</b></label>)}</div>
    {!allComplete&&<p className="workflow-warning">Required assessments, AE review, and medication review must be completed before the next visit can be created.</p>}
    {allComplete&&<div className="next-visit-panel">
      <h3>{isEot?"This is the End of Treatment visit. Has the subject completed treatment?":isSafety?"Safety Follow-up 1 has been completed. Proceed to the next follow-up?":isSecondSafety?"Safety Follow-up 2 has been completed. Schedule Survival Follow-up?":"All required data for this visit has been entered. Is the subject ready to proceed to the next scheduled visit?"}</h3>
      <div className="decision-buttons"><button className={decision==="next"?"active":""} onClick={()=>setDecision("next")}>✓ Proceed</button><button className={decision==="different"?"active":""} onClick={()=>setDecision("different")}>Different Visit</button><button className={decision==="unscheduled"?"active":""} onClick={()=>setDecision("unscheduled")}>Unscheduled</button><button className={decision==="discontinue"?"active danger":""} onClick={()=>setDecision("discontinue")}>Discontinue</button></div>
      {decision==="next"&&<div className="workflow-detail"><p>The next scheduled visit is <b>{nextVisit}</b>.</p>{dateWindow&&<p>Expected date: <b>{dateWindow.expected}</b> · Protocol window: {dateWindow.earliest} to {dateWindow.latest}</p>}<button className="submit-review" onClick={()=>schedule(nextVisit)}>Create and Open Next Visit</button></div>}
      {decision==="different"&&<div className="workflow-detail"><label>Select the next visit<select value={differentVisit} onChange={event=>setDifferentVisit(event.target.value)}><option value="">Select visit</option>{availableVisits.filter(visit=>visit!==currentVisit).map(visit=><option key={visit}>{visit}</option>)}</select></label><button disabled={!differentVisit} onClick={()=>schedule(differentVisit)}>Create Selected Visit</button></div>}
      {decision==="unscheduled"&&<div className="workflow-detail unscheduled-grid"><label>Reason *<select value={unscheduledReason} onChange={event=>setUnscheduledReason(event.target.value)}><option value="">Select reason</option>{unscheduledReasons.map(reason=><option key={reason}>{reason}</option>)}</select></label>{unscheduledReason==="Other"&&<label>Specify Other Reason *<input value={otherReason} onChange={event=>setOtherReason(event.target.value)}/></label>}<label>Unscheduled Visit Date *<input type="date" value={unscheduledDate} onChange={event=>setUnscheduledDate(event.target.value)}/></label><fieldset><legend>Assessments to perform</legend>{unscheduledAssessments.map(item=><label key={item}><input type="checkbox" checked={assessments.includes(item)} onChange={()=>toggleAssessment(item)}/>{item}</label>)}</fieldset><button className="submit-review" disabled={!unscheduledDate||!unscheduledReason||(unscheduledReason==="Other"&&!otherReason)||!assessments.length} onClick={()=>{onCreateUnscheduled(unscheduledDate,unscheduledReason==="Other"?otherReason:unscheduledReason,assessments);setCreated("Unscheduled visit created. The regular treatment schedule remains available.");}}>Create Unscheduled Visit</button></div>}
      {decision==="discontinue"&&<div className="workflow-detail"><label>Primary reason for discontinuation *<select value={discontinueReason} onChange={event=>setDiscontinueReason(event.target.value)}><option value="">Select reason</option>{["Adverse Event","Disease Progression","Withdrawal of Consent","Lost to Follow-up","Physician Decision","Death","Other"].map(reason=><option key={reason}>{reason}</option>)}</select></label><button className="danger-action" disabled={!discontinueReason} onClick={()=>{onDiscontinue(discontinueReason);setCreated("End of Treatment visit opened. Complete all required EOT assessments.");}}>Confirm and Open End of Treatment</button></div>}
      {created&&<p className="workflow-success">{created}</p>}
    </div>}
  </section>;
}
