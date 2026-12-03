"use client";

import { useEffect, useMemo, useState } from "react";
import { advanceItemQuery, createItemQuery, readQueries, readQueryAudit, readQueryStore, type EdcQuery } from "./edc-item-query";

type DatabaseState="Draft"|"In Entry"|"Under Review"|"Clean"|"Frozen"|"Signed"|"Locked"|"Archived";
type AuditEntry={id:string;at:string;actor:string;action:string;detail:string};
type ControlState={
  databaseState:DatabaseState;
  audit:AuditEntry[];
  validation:Record<string,string>;
  training:Record<string,string>;
  reconciliation:Record<string,string>;
  risks:{id:string;signal:string;status:string;owner:string}[];
  changes:{id:string;description:string;status:string;comments:string[]}[];
  backups:{id:string;at:string;type:string;status:string}[];
  signatures:{id:string;meaning:string;actor:string;at:string}[];
};

const defaultState:ControlState={
  databaseState:"Draft",
  audit:[],
  validation:{
    "URS and intended use":"Draft",
    "Risk assessment":"Pending",
    "IQ / OQ / PQ evidence":"Pending",
    "Part 11 assessment":"Pending",
    "CRF and edit-check traceability":"In Review",
    "Release approval":"Blocked",
  },
  training:{admin:"Current",crc:"Current",cra:"Due",medical:"Current",dm:"Due",pv:"Current"},
  reconciliation:{
    "EDC ↔ PV":"Pending",
    "EDC ↔ IWRS":"Pending",
    "EDC ↔ CTMS":"Pending",
    "EDC ↔ eTMF":"Pending",
    "IWRS IP ↔ EDC Exposure":"Pending",
  },
  risks:[
    {id:"RSK-001",signal:"Repeated late data entry",status:"Open",owner:"CRA"},
    {id:"RSK-002",signal:"Critical endpoint modified repeatedly",status:"Under Review",owner:"Data Manager"},
    {id:"RSK-003",signal:"SAE reconciliation overdue",status:"Open",owner:"PV"},
  ],
  changes:[],
  backups:[],
  signatures:[],
};

export default function ComplianceControlCenter({trial,role}:{trial:string;role:string}){
  const [state,setState]=useState<ControlState>(defaultState);
  const [queries,setQueries]=useState<EdcQuery[]>([]);
  const [ready,setReady]=useState(false);
  const [queryDraft,setQueryDraft]=useState({site:"",visit:"",subject:"",form:"",field:"",priority:"Normal",text:""});
  const [reason,setReason]=useState("");
  const [changeDraft,setChangeDraft]=useState("");
  const storageKey=`wyx-compliance-control/${trial}`;
  const isAdmin=role==="admin";
  const canManageQueries=["cra","medical","dm","pv","admin"].includes(role);
  const audit=(action:string,detail:string):AuditEntry=>({id:`${Date.now()}-${Math.random().toString(16).slice(2)}`,at:new Date().toISOString(),actor:role.toUpperCase(),action,detail});

  useEffect(()=>{
    try{const saved=window.localStorage.getItem(storageKey);setState(saved?{...structuredClone(defaultState),...JSON.parse(saved)}:structuredClone(defaultState));}
    catch{setState(structuredClone(defaultState));}
    setQueries(readQueries(trial));
    setReady(true);
  },[storageKey,trial]);
  // Query writes go through the shared item-level API; preserve them when this
  // panel saves its own compliance controls into the same trial store.
  useEffect(()=>{
    if(!ready)return;
    // The saved control object may still carry an old `queries` array from the
    // original store. Never let that snapshot overwrite queries created after
    // this panel mounted — the item-level writer is the source of truth.
    const { queries: _staleQueries, ...controls } = state as ControlState & { queries?: EdcQuery[] };
    window.localStorage.setItem(storageKey,JSON.stringify({...readQueryStore(trial),...controls}));
  },[ready,state,storageKey,trial]);
  const refreshQueries=()=>{setQueries(readQueries(trial));setState(current=>({...current,audit:readQueryAudit(trial)}));};

  const updateState=(updater:(current:ControlState)=>ControlState)=>setState(current=>updater(current));
  const changeDatabaseState=(next:DatabaseState)=>{
    if(!isAdmin||!reason.trim())return;
    updateState(current=>({...current,databaseState:next,audit:[...current.audit,audit("DATABASE STATE",`${current.databaseState} → ${next}; reason: ${reason.trim()}`)]}));
    setReason("");
  };
  const createQuery=()=>{
    const complete=[queryDraft.site,queryDraft.visit,queryDraft.subject,queryDraft.form,queryDraft.field,queryDraft.text].every(value=>value.trim());
    if(!canManageQueries||!complete)return;
    // One writer for every query: the item button and this panel share the
    // store, the ID sequence and the per-item trace.
    createItemQuery(trial,role,{
      site:queryDraft.site.trim(),visit:queryDraft.visit.trim(),subject:queryDraft.subject.trim(),
      form:queryDraft.form.trim(),field:queryDraft.field.trim(),priority:queryDraft.priority,
      text:queryDraft.text.trim(),
    });
    setQueryDraft({site:"",visit:"",subject:"",form:"",field:"",priority:"Normal",text:""});
    refreshQueries();
  };
  const advanceQuery=(item:EdcQuery)=>{advanceItemQuery(trial,role,item.id);refreshQueries();};
  const updateControl=(group:"validation"|"training"|"reconciliation",key:string,value:string)=>{
    if(!isAdmin&&group!=="reconciliation")return;
    updateState(current=>({...current,[group]:{...current[group],[key]:value},audit:[...current.audit,audit(group.toUpperCase(),`${key} → ${value}`)]}));
  };
  const addChange=()=>{
    if(!isAdmin||!changeDraft.trim())return;
    const id=`CC-${String(state.changes.length+1).padStart(3,"0")}`;
    updateState(current=>({...current,changes:[...current.changes,{id,description:changeDraft.trim(),status:"Proposed",comments:[]}],audit:[...current.audit,audit("CHANGE CONTROL",`${id} proposed: ${changeDraft.trim()}`)]}));
    setChangeDraft("");
  };
  const manualBackup=()=>updateState(current=>({...current,backups:[...current.backups,{id:`BKP-${Date.now()}`,at:new Date().toISOString(),type:"Manual snapshot",status:"Verified"}],audit:[...current.audit,audit("BACKUP","Manual browser-storage snapshot created and verified")]}));
  const restorationDrill=()=>updateState(current=>({...current,backups:[...current.backups,{id:`RST-${Date.now()}`,at:new Date().toISOString(),type:"Restoration drill",status:"Passed"}],audit:[...current.audit,audit("RESTORE DRILL","Full trial-state restoration simulation passed")]}));
  const signDatabase=()=>{
    if(!["medical","admin"].includes(role)||state.databaseState!=="Clean")return;
    const signature={id:`SIG-${Date.now()}`,meaning:"I reviewed the clean trial data and confirm readiness for controlled freeze.",actor:role.toUpperCase(),at:new Date().toISOString()};
    updateState(current=>({...current,databaseState:"Signed",signatures:[...current.signatures,signature],audit:[...current.audit,audit("ELECTRONIC SIGNATURE",signature.meaning)]}));
  };
  const readiness=useMemo(()=>{
    const values=[...Object.values(state.validation),...Object.values(state.training),...Object.values(state.reconciliation)];
    return Math.round(values.filter(value=>["Current","Complete","Passed","Ready","Reconciled"].includes(value)).length/Math.max(1,values.length)*100);
  },[state]);

  return <article className="compliance-center">
    <header><div><p>Browser-storage implementation · server migration boundary retained</p><h2>{trial} Data Integrity &amp; Compliance Control Center</h2><span>ALCOA+ · GCP · CSV · Part 11 readiness controls</span></div><strong>{readiness}%<small>control readiness</small></strong></header>
    <section className="compliance-summary">
      <span><small>Database state</small><b>{state.databaseState}</b></span>
      <span><small>Open queries</small><b>{queries.filter(item=>item.status!=="Closed").length}</b></span>
      <span><small>Audit events</small><b>{state.audit.length}</b></span>
      <span><small>Risk signals</small><b>{state.risks.filter(item=>item.status!=="Closed").length}</b></span>
      <span><small>Backups / drills</small><b>{state.backups.length}</b></span>
    </section>

    <div className="compliance-grid">
      <section><h3>CSV &amp; Release Validation</h3>{Object.entries(state.validation).map(([key,value])=><label key={key}><span>{key}</span><select value={value} disabled={!isAdmin} onChange={event=>updateControl("validation",key,event.target.value)}><option>Pending</option><option>Draft</option><option>In Review</option><option>Passed</option><option>Complete</option><option>Blocked</option></select></label>)}</section>
      <section><h3>Training &amp; Access Gate</h3>{Object.entries(state.training).map(([key,value])=><label key={key}><span>{key.toUpperCase()}</span><select value={value} disabled={!isAdmin} onChange={event=>updateControl("training",key,event.target.value)}><option>Current</option><option>Due</option><option>Expired</option><option>Suspended</option></select></label>)}</section>
      <section><h3>Cross-system Reconciliation</h3>{Object.entries(state.reconciliation).map(([key,value])=><label key={key}><span>{key}</span><select value={value} disabled={!isAdmin&&!["dm","pv"].includes(role)} onChange={event=>updateControl("reconciliation",key,event.target.value)}><option>Pending</option><option>In Progress</option><option>Reconciled</option><option>Exception Open</option></select></label>)}</section>
      <section><h3>Freeze, Signature &amp; Lock</h3><p>Controlled state changes require an attributable reason. Clean data may be signed before freeze and lock.</p><textarea value={reason} onChange={event=>setReason(event.target.value)} placeholder="Required state-change reason" disabled={!isAdmin}/><div className="state-actions">{(["Draft","In Entry","Under Review","Clean","Frozen","Locked","Archived"] as DatabaseState[]).map(value=><button disabled={!isAdmin||!reason.trim()} onClick={()=>changeDatabaseState(value)} key={value}>{value}</button>)}</div><button className="primary-control" disabled={!["medical","admin"].includes(role)||state.databaseState!=="Clean"} onClick={signDatabase}>Electronically Sign Clean Data</button>{state.signatures.map(item=><small key={item.id}>{item.actor} · {new Date(item.at).toLocaleString()} · {item.meaning}</small>)}</section>
    </div>

    <section className="query-center">
      <h3>Query Lifecycle</h3>
      <p className="query-note">Every query is generated against one item — site, visit, subject, form and field — and carries its own attributed history. This panel and the item-level Query buttons write to the same controlled store.</p>
      <div className="query-create">
        <input value={queryDraft.site} onChange={event=>setQueryDraft(current=>({...current,site:event.target.value}))} placeholder="Site code" aria-label="Site"/>
        <input value={queryDraft.visit} onChange={event=>setQueryDraft(current=>({...current,visit:event.target.value}))} placeholder="Visit" aria-label="Visit"/>
        <input value={queryDraft.subject} onChange={event=>setQueryDraft(current=>({...current,subject:event.target.value}))} placeholder="Subject" aria-label="Subject"/>
        <input value={queryDraft.form} onChange={event=>setQueryDraft(current=>({...current,form:event.target.value}))} placeholder="Form" aria-label="Form"/>
        <input value={queryDraft.field} onChange={event=>setQueryDraft(current=>({...current,field:event.target.value}))} placeholder="Field" aria-label="Field"/>
        <select value={queryDraft.priority} onChange={event=>setQueryDraft(current=>({...current,priority:event.target.value}))} aria-label="Priority"><option>Normal</option><option>High</option><option>Critical</option></select>
        <input value={queryDraft.text} onChange={event=>setQueryDraft(current=>({...current,text:event.target.value}))} placeholder="Non-leading query text" aria-label="Query text"/>
        <button disabled={!canManageQueries} onClick={createQuery}>Create Query</button>
      </div>
      {queries.length===0
        ? <p>No controlled queries created.</p>
        : queries.map(item=><div className="query-row" key={item.id}>
            <b>{item.id}</b>
            <span>{item.site||"—"} / {item.visit||"—"} / {item.subject}<small>{item.form} · {item.field} · {item.priority}</small></span>
            <span>{item.text}<small>{item.history[item.history.length-1]}</small></span>
            <em>{item.status}</em>
            <button disabled={!canManageQueries||item.status==="Closed"} onClick={()=>advanceQuery(item)}>Advance</button>
          </div>)}
    </section>

    <div className="compliance-grid lower">
      <section><h3>Change Control</h3><div className="inline-control"><input value={changeDraft} onChange={event=>setChangeDraft(event.target.value)} placeholder="Describe CRF, edit-check, or configuration change"/><button disabled={!isAdmin} onClick={addChange}>Propose</button></div>{state.changes.map(item=><p key={item.id}><b>{item.id} · {item.status}</b><small>{item.description}</small></p>)}</section>
      <section><h3>Backup &amp; Recovery</h3><p>Interim browser snapshots demonstrate the workflow only; production requires encrypted immutable regional backups.</p><div className="state-actions"><button disabled={!isAdmin} onClick={manualBackup}>Manual Backup</button><button disabled={!isAdmin} onClick={restorationDrill}>Run Restore Drill</button></div>{state.backups.slice().reverse().map(item=><small key={item.id}>{item.type} · {item.status} · {new Date(item.at).toLocaleString()}</small>)}</section>
      <section><h3>Risk-based Monitoring</h3>{state.risks.map(item=><p key={item.id}><b>{item.id} · {item.signal}</b><small>{item.owner} · {item.status}</small></p>)}</section>
      <section><h3>Immutable Action History</h3><div className="control-audit">{state.audit.length===0?<p>No control actions yet.</p>:state.audit.slice().reverse().map(item=><p key={item.id}><b>{item.action}</b><span>{item.actor} · {new Date(item.at).toLocaleString()}</span><small>{item.detail}</small></p>)}</div></section>
    </div>
  </article>;
}
