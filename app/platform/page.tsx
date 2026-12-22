"use client";

import { useEffect, useRef, useState } from "react";
import "./platform.css";
import { EtmfFolderPanel, EtmfTreeNav } from "./etmf-explorer";
import { displayName, registerRemoteBlobResolver, useEtmfFileSystem, type EtmfEntry } from "./etmf-tree";
import { edcSitesByTrial, type EdcSite } from "./edc-navigation";
import { wyxTemplateFields } from "./edc-template";
import EnhancedEdcCrf, { type ScreeningRecord } from "./enhanced-edc-crf";
import ComplianceControlCenter from "./compliance-control-center";
import QueryTree, { QuerySummaryCard, scopedSites } from "./edc-query-center";
import { CrcEdcOverview, CrcInsightDetail, EDC_INSIGHT_LABELS, insightsForRole, type CrcInsight } from "./crc-edc-overview";
import { useCrcSupport } from "./crc-support";
import { buildStudyDocTree, loadFiledDocs, studyCodeFor, type EtmfFiledDoc } from "./etmf-filing";
import { loadVisitPdfControlsFor, saveVisitPdfControls, type VisitPdfControlSettings } from "./visit-pdf-controls";
import { websiteContentRegistry, websiteContentGroups, headingFontOptions, bodyFontOptions } from "./website-content";
import { extractPdfText } from "./pdf-extract";
import { buildRegistration, buildTrialFromProtocol, formatFileSize, generalTemplateSummary, loadProtocolRegistry, parseProtocol, saveProtocolRegistry, type ProtocolMetadata, type ProtocolRegistration } from "./protocol-trial";
import { DEMO_INHERITED_CONFIG_KEYS, DEMO_PASSWORD, DEMO_SANDBOX_PREFIX, TRIAL_CATALOG_KEY, TRIAL_RENAME_AUDIT_KEY, baseTrialName, displaySubjectId, renamedTrialName as resolveRenamedTrial, canAccessModule, canManageCtmsPiSite, clearDemoSandbox, clearPlatformSession, downloadDemoArchive, installDemoSandbox, migrateTrialKeysFromAudit, rawLocalStorage, readPlatformSession, roleTier, updatePlatformSession, writePlatformSession, type AccessTier } from "./platform-access";
import { recordActivity, getActivities, clearActivities, type ActivityEntry } from "./activity-log";
import CtmsSitePiManager, { CTMS_PI_SITE_LABELS, type CtmsSection } from "./ctms-site-pi";
import { saveProtocolVisitTemplate } from "./ctms-visit-report";
import EmailAccountsPanel from "./email-accounts";
import { applySharedWorkspace, clearReviewParam, currentReviewCode, ensureSharedBlob, fetchSharedMetadata, fetchSharedWorkspace, hasRestoredWorkspace, isPublisherBrowser, publishSharedWorkspace, rememberReviewCode, reviewCodeFromUrl, reviewUrl, sharedBlobUrl, sharedReviewAppliedAt, type PublishProgress, type SharedMetadata } from "./shared-state";
import { applyGlobalTrialConfig, fetchGlobalTrialConfig, saveGlobalTrialConfig } from "./trial-config";
import AccessRequestsPanel from "./access-requests";
import EfficacyPanel from "./efficacy-panel";
import { changeWorkingPassword, claimWorkingInvite, fetchWorkingProfile, issueApproverToken, loginWorkingAccess, passwordPolicyError, requestWorkingAccess, type WorkingAccount, type WorkingAuthResult } from "./working-access";

/**
 * Install the demo sandbox before React mounts so every module that reads
 * `wyx-*` keys during its first render sees the isolated namespace. Session
 * restoration itself happens in an effect after hydration, which keeps the
 * server HTML and the first client render identical (no React #418).
 */
const bootSession = typeof window !== "undefined" ? readPlatformSession() : null;
if (bootSession?.tier === "demo") installDemoSandbox(); else migrateTrialKeysFromAudit();

const modules = [
  { id:"ctms", label:"CTMS", short:"CTM", color:"#45b987" },
  { id:"edc", label:"EDC", short:"EDC", color:"#4285f4" },
  { id:"etmf", label:"eTMF", short:"TMF", color:"#9c7be8" },
  { id:"iwrs", label:"IWRS", short:"IWR", color:"#e7b84b" },
  { id:"pv", label:"PV", short:"PV", color:"#ff725e" },
  { id:"training", label:"Training", short:"TRN", color:"#2aa8a0" },
  { id:"email", label:"Email", short:"MAIL", color:"#5b7cfa" },
  { id:"activity", label:"Activity Log", short:"LOG", color:"#6b7a89" },
];

const trials = ["WYX", "EAL-HCC-001", "WYX-301"];
const trialAssignments: Record<string, string[]> = {
  admin: trials,
  pm: trials,
  crc: ["EAL-HCC-001"],
  cra: ["EAL-HCC-001", "WYX-301"],
  medical: ["EAL-HCC-001", "WYX-301"],
  dm: ["EAL-HCC-001", "WYX-301"],
  pv: ["EAL-HCC-001", "WYX-301"],
};

const seesAllTrials = (role: string) => role === "admin" || role === "pm";

const data: Record<string, {title:string; subtitle:string; metrics:string[][]; tasks:string[][]}> = {
  overview:{title:"Study command center",subtitle:"WYX-301 · Phase III · Global Oncology",metrics:[["42","Active sites"],["73%","Enrollment"],["18","Open queries"],["3","Critical actions"]],tasks:[["PV","Medical review due","2h"],["eTMF","Missing IP accountability log","Today"],["CTMS","Site 104 activation risk","Tomorrow"],["IWRS","Resupply forecast exception","2 days"]]},
  edc:{title:"Electronic Data Capture",subtitle:"CRC screening → Medical Monitor eligibility → complete subject workspace",metrics:[["286","Eligible subjects"],["6","Clinical log types"],["18","Open queries"],["4","SAE/SUSAE in PV"]],tasks:[["I/E","Demographics and every I/E item answered","Required"],["MM","Review, comment/query and eligibility confirmation","Controlled"],["MED","Medical history, prior and ongoing treatment","Active"],["SOA","Protocol visits and scheduled activities","Active"]]},
  queries:{title:"Data queries",subtitle:"Item-level query tree, scoped by role and assigned sites",metrics:[],tasks:[]},
  pv:{title:"Pharmacovigilance",subtitle:"Poster-aligned safety case processing, regulatory reporting and oversight",metrics:[["27","Safety cases"],["4","SAE active"],["2","Medical review"],["100%","On-time reports"]],tasks:[["SAE","Case PV-2026-027 · Pneumonitis","7-day"],["ACK","FDA / EMA / CDE acknowledgement monitoring","Active"],["FU","Site, lab and medical follow-up queue","Due today"],["RPT","Page-specific controlled reports","Ready"]]},
  etmf:{title:"Trial Master File",subtitle:"Completeness and inspection readiness",metrics:[["1,842","Documents"],["96%","Completeness"],["12","QC pending"],["4","Overdue"]],tasks:[["Essential","Site 108 delegation log","Missing"],["QC","Monitoring visit report · Site 204","Review"],["Milestone","Interim analysis filing set","82%"]]},
  iwrs:{title:"Randomization & Supply",subtitle:"Site accountability, laboratory kits and inventory reconciliation",metrics:[["286","Randomized"],["1,204","Kits available"],["8","Shipments active"],["1","Open discrepancy"]],tasks:[["IP","Site IP Accountability Log","Current"],["LAB","Laboratory Kits Log by subject and visit","Current"],["REC","Monthly physical inventory reconciliation","Action"],["SHIP","CN-SH-204 · In customs","Track"]]},
  ctms:{title:"Clinical Trial Management",subtitle:"Sites, milestones, vendors, and operational risk",metrics:[["48","Sites planned"],["42","Sites active"],["7","Milestones due"],["3","High risks"]],tasks:[["Site","Site 104 activation delayed","High"],["Vendor","Central lab KPI below target","Review"],["Visit","Monitoring visit · Site 205","Friday"]]},
  activity:{title:"System activity log",subtitle:"Every user action, with date and time, across all databases",metrics:[],tasks:[]},
  email:{title:"Email accounts",subtitle:"Admin-managed company addresses on wyxbionexus.com",metrics:[],tasks:[]},
  training:{title:"Training & Qualification",subtitle:"Controlled courses, examinations and role qualifications with audit evidence",metrics:[["3","Published courses"],["1","Active exam"],["5","Question bank items"],["0","Overdue retraining"]],tasks:[["QMS","QMS-002 qualification assessment","Open"],["CTMS","Site-initiation training prerequisite","Active"],["PV","AE/SAE reporting reconciliation","Active"],["Event","TRAINING_QUALIFICATION_CONFIRMED → outbox","Live"]]},
};

const databaseNavigation: Record<string,{label:string;scope:string;count:string}[]> = {
  pv:[
    {label:"Study Safety Case Log",scope:"Study level",count:"SAE / SUSAR"},
    {label:"Expedited Reporting Queue",scope:"Study level",count:"7 / 15 day"},
    {label:"Follow-up & Medical Review",scope:"Study level",count:"Open"},
    {label:"Submissions & Acknowledgements",scope:"Study level",count:"ACK"},
    {label:"Aggregate Reports",scope:"Study level",count:"DSUR / PBRER"},
    {label:"Signal Management",scope:"Study level",count:"Active"},
    {label:"EDC–PV Reconciliation",scope:"Study level",count:"Controlled"},
    {label:"PV Audit Trail",scope:"Study level",count:"All events"},
  ],
  iwrs:[
    {label:"Randomization Log",scope:"Study level",count:"Subjects"},
    {label:"Site IP Accountability",scope:"Site level",count:"IP"},
    {label:"Site Laboratory Kits",scope:"Site level",count:"Kits"},
    {label:"Inventory Reconciliation",scope:"Site level",count:"Monthly"},
    {label:"Shipments & Resupply",scope:"Study level",count:"Open"},
    {label:"Emergency Unblinding",scope:"Study level",count:"Restricted"},
    {label:"IWRS Audit Trail",scope:"Study level",count:"All events"},
  ],
  ctms:[
    {label:"Protocol Upload & EDC Trial Setup",scope:"Study level",count:"Protocols"},
    {label:"Study Setup & Milestones",scope:"Study level",count:"Timeline"},
    {label:CTMS_PI_SITE_LABELS.activation,scope:"Study level",count:"SIV"},
    {label:CTMS_PI_SITE_LABELS.pi,scope:"System level",count:"PI"},
    {label:CTMS_PI_SITE_LABELS.site,scope:"System level",count:"Sites"},
    {label:"Countries, Regions & Sites",scope:"Study level",count:"Sites"},
    {label:"Site Activation",scope:"Site level",count:"Startup"},
    {label:"Enrollment Tracking",scope:"Study level",count:"Subjects"},
    {label:"Oncology Efficacy",scope:"Study level",count:"Swim / Waterfall"},
    {label:CTMS_PI_SITE_LABELS.visits,scope:"Site level",count:"CRA"},
    {label:"Risks, Issues & Actions",scope:"Study level",count:"Open"},
    {label:"Vendors & Payments",scope:"Study level",count:"Finance"},
    {label:"CTMS Reports",scope:"Study level",count:"Exports"},
    {label:"CTMS Audit Trail",scope:"Study level",count:"All events"},
  ],
  training:[
    {label:"Course Catalog",scope:"System level",count:"Controlled"},
    {label:"Question Bank",scope:"System level",count:"Items"},
    {label:"Examinations",scope:"System level",count:"Scored"},
    {label:"Training Plans & Assignments",scope:"Role level",count:"Assigned"},
    {label:"Qualifications",scope:"Role level",count:"Confirmed"},
    {label:"Integration Outbox",scope:"System level",count:"Events"},
    {label:"Training Audit Trail",scope:"System level",count:"All events"},
  ],
};

/** Administrator function tabs. The left navigation pane is unchanged; these
 *  are the horizontal tabs under the top Database selector. CTMS deliberately
 *  starts with Overview and Trial Management, then keeps the existing CTMS
 *  register functions. */
const adminFunctionTabs: Record<string,{label:string}[]> = {
  overview:[{label:"Overview"}],
  queries:[{label:"Overview"}],
  activity:[{label:"Overview"}],
  email:[{label:"Overview"}],
  edc:[{label:"Overview"},{label:"Subjects"},{label:"Visits"},{label:"Queries"},{label:"Review"}],
  etmf:[{label:"Overview"},{label:"SOP Library"},{label:"Filing"},{label:"QC"}],
  ctms:[{label:"Overview"},{label:"Trial Management"},...(databaseNavigation.ctms||[])],
  // PV, IWRS and Training functions are already exposed in the left navigation
  // pane, so the horizontal bar intentionally shows only Overview for them.
  pv:[{label:"Overview"}],
  iwrs:[{label:"Overview"}],
  training:[{label:"Overview"}],
};

/** Scope labels for administrator function tabs that are not full databases.
 *  Kept separate from databaseNavigation so the left navigation pane is not
 *  altered: EDC and eTMF remain leaf databases in the tree, while their
 *  function tabs still open a titled workspace. */
const adminFunctionScopes: Record<string,Record<string,string>> = {
  edc:{Subjects:"Study level",Visits:"Study level",Queries:"Study level",Review:"Study level"},
  etmf:{"SOP Library":"System level",Filing:"Study level",QC:"Study level"},
};

type PvCase = {storageKey:string;recordId:number;subject:string;term:string;grade:string;status:string;serious:string;expectedness:string;susar:string;sync:string;comments:string[];onset:string;relationship:string;action:string;outcome:string;clinicalComment:string;details:Record<string,unknown>};

const templateVisitNames = new Set([
  "Screening",
  "Treatment Cycles",
  "End of Treatment",
  "Safety Follow-up",
  "Survival Follow-up",
  "Unscheduled Visit",
  "Post-Treatment Subsequent Therapies",
  "Study End",
]);

const edcFieldsFor = (visit: string, form = "") => {
  if (/^\d{3} · /.test(form)) {
    return wyxTemplateFields(form.replace(/^\d{3} · /, ""));
  }
  if (visit === "Subject-Level Logs") {
    return [
      "Record Type",
      "Clinical Term / Treatment",
      "Diagnosis or Indication",
      "CTCAE Grade",
      "Start Date",
      "Ongoing?",
      "End Date",
      "Serious?",
      "Relationship to Study Treatment",
      "Action Taken",
      "Outcome",
      "Source Document Verified?",
      "Comments",
    ];
  }
  if (visit.startsWith("Screening")) {
    return [
      "Assessment Date",
      "Demographics Complete",
      "Inclusion Criteria Complete",
      "Exclusion Criteria Complete",
      "Medical Monitor Eligibility",
      "Vital Signs Complete",
      "Physical Examination Complete",
      "CBC / Hematology Complete",
      "Serum Chemistry Complete",
      "Coagulation Complete",
      "Urinalysis / Stool Routine Complete",
      "12-Lead ECG Complete",
      "Tumor Imaging Complete",
      "Screening Status",
    ];
  }
  if (
    visit.startsWith("W") ||
    visit === "End of Treatment" ||
    visit === "Early Termination" ||
    visit.startsWith("Follow-up") ||
    visit === "End of Study" ||
    visit === "Unscheduled Visit"
  ) {
    return [
      "Visit Date",
      "Visit Performed?",
      "Temperature (°C)",
      "Pulse (bpm)",
      "Respiratory Rate",
      "Systolic Blood Pressure",
      "Diastolic Blood Pressure",
      "Weight (kg)",
      "Physical Examination Result",
      "ECOG Performance Status",
      "CBC / Hematology Result",
      "Serum Chemistry Result",
      "Coagulation Result",
      "Urinalysis / Stool Routine Result",
      "12-Lead ECG Result",
      "Clinically Significant Abnormality?",
      "Concomitant Medications Reviewed?",
      "Protocol Procedures Complete?",
      "Visit Outcome",
      "Comments",
    ];
  }
  if (templateVisitNames.has(visit)) {
    return wyxTemplateFields(visit);
  }
  return visit==="Screen"
  ? ["Visit Date","Demographics Complete","Inclusion Criteria Complete","Exclusion Criteria Complete","Medical Monitor Eligibility","Screening Status"]
  : visit==="Treatment Visits"
    ? ["Visit Date","Treatment Administered","Dose and Cycle","Laboratory Review","Adverse Event Review","Ongoing Medication Review"]
    : ["Contact Date","Survival Status","Ongoing Adverse Events","New Anticancer Therapy","Follow-up Outcome","Investigator Comments"];
};

const loginAccounts = [
  ["admin","System Administrator"],
  ["pm","Project Manager (PM)"],
  ["crc","Clinical Research Coordinator (CRC)"],
  ["cra","Clinical Research Associate (CRA)"],
  ["medical","Medical Monitor"],
  ["dm","Data Manager"],
  ["pv","PV Specialist"],
];
const roleAvatarLabel = (role: string) => role === "crc" || role === "cra" ? role.toUpperCase() : role.slice(0,2).toUpperCase();

type SopDocument = {
  section: string;
  file: string;
  label: string;
  url: string;
  source: "library" | "uploaded";
  mime?: string;
  size?: number;
  entryId?: string;
};

type SelectedEdc = {
  site: string;
  subject: string;
  visit: string;
  form: string;
};

type CrfGuideline = {
  generatedAt: string;
  generatedBy: string;
  formCount: number;
  visitCount: number;
  sections: {title:string;content:string}[];
};

type CrfReviewItem = {
  id: string;
  clinicalFunction: string;
  visit: string;
  form: string;
  status: "Pending Review"|"In Review"|"Ready";
  comments: string[];
};

type OfflineMutation = {id:string;createdAt:string;actorRole:string;trial:string;module:string;action:"LOCAL_DATA_CHANGE";changes:Record<string,string|null>;status:"pending"|"conflict"};
const offlineQueueKey="wyx-offline-sync-queue-v1";
const offlineLastSyncKey="wyx-offline-last-sync-v1";
const trackedLocalState=()=>{const state:Record<string,string>={};for(let index=0;index<window.localStorage.length;index+=1){const key=window.localStorage.key(index);if(!key||!key.startsWith("wyx-")||key===offlineQueueKey||key===offlineLastSyncKey||(DEMO_INHERITED_CONFIG_KEYS as readonly string[]).includes(key))continue;state[key]=window.localStorage.getItem(key)||"";}return state};
const applyTrialRenames=<T,>(source:Record<string,T>):Record<string,T>=>Object.fromEntries(Object.entries(source||{}).map(([key,value])=>[resolveRenamedTrial(key),value]));

const companyWebsiteUrl = "/wyx-company.html";
const platformHostname = typeof window !== "undefined" ? window.location.hostname : "";
const trainingSystemUrl =
  platformHostname === "localhost" || platformHostname === "127.0.0.1"
    ? "http://localhost:3001"
    : "https://training.wyxbionexus.com";

export default function Platform(){
  const [authenticated,setAuthenticated]=useState(false); const [loginRole,setLoginRole]=useState("crc"); const [loginPassword,setLoginPassword]=useState(""); const [loginError,setLoginError]=useState(""); const [accessTier,setAccessTier]=useState<AccessTier|null>(null); const [signingIn,setSigningIn]=useState(false); const [demoArchiveNote,setDemoArchiveNote]=useState(""); const [active,setActive]=useState("overview"); const [trial,setTrial]=useState("WYX"); const [selectedSop,setSelectedSop]=useState<SopDocument|null>(null); const [edcOpen,setEdcOpen]=useState(true); const [edcSite,setEdcSite]=useState(""); const [edcSubject,setEdcSubject]=useState(""); const [edcVisit,setEdcVisit]=useState(""); const [selectedEdc,setSelectedEdc]=useState<SelectedEdc|null>(null); const [selectedModuleItem,setSelectedModuleItem]=useState(""); const [activeFunctionTab,setActiveFunctionTab]=useState("Overview"); const [pvCases,setPvCases]=useState<PvCase[]>([]); const [selectedPvCase,setSelectedPvCase]=useState(""); const [pvReviewDraft,setPvReviewDraft]=useState(""); const [pvContext,setPvContext]=useState<{key:string;x:number;y:number}|null>(null); const [pvRevision,setPvRevision]=useState(0); const [trialSites,setTrialSites]=useState<Record<string,EdcSite[]>>(()=>structuredClone(edcSitesByTrial)); const [eligibilityWorkflow,setEligibilityWorkflow]=useState<Record<string,string>>({}); const [screeningRecords,setScreeningRecords]=useState<Record<string,ScreeningRecord>>({}); const [activatedVisits,setActivatedVisits]=useState<Record<string,string[]>>({}); const [crfGuidelines,setCrfGuidelines]=useState<Record<string,CrfGuideline>>({}); const [crfReviewLists,setCrfReviewLists]=useState<Record<string,CrfReviewItem[]>>({}); const [crfReviewDrafts,setCrfReviewDrafts]=useState<Record<string,string>>({}); const [launchControlsReady,setLaunchControlsReady]=useState(false); const [edcStorageReady,setEdcStorageReady]=useState(false); const [records,setRecords]=useState<Record<string,number>>({mh:0,medication:0,baseline:0,ae:0,sae:0,ip:0,lab:0,reconciliation:0,pvReport:0}); const view=data[active]||data.overview;
  const [loginMode,setLoginMode]=useState<"demo"|"working"|"staff">("demo");
  const [workingEmail,setWorkingEmail]=useState(""); const [workingPassword,setWorkingPassword]=useState("");
  const [requestOpen,setRequestOpen]=useState(false); const [requestName,setRequestName]=useState(""); const [requestRole,setRequestRole]=useState("crc"); const [requestNote,setRequestNote]=useState(""); const [requestMessage,setRequestMessage]=useState(""); const [requestBusy,setRequestBusy]=useState(false);
  const [workingAccount,setWorkingAccount]=useState<WorkingAccount|null>(null); const [workingSessionToken,setWorkingSessionToken]=useState(""); const [workingTrials,setWorkingTrials]=useState<string[]>([]); const [workingSites,setWorkingSites]=useState<string[]>([]);   const [approverToken,setApproverToken]=useState(""); const [sourceSyncHead,setSourceSyncHead]=useState(""); const [sourceSyncLast,setSourceSyncLast]=useState(""); const [sourceSyncBusy,setSourceSyncBusy]=useState(false); const [sourceSyncMessage,setSourceSyncMessage]=useState("");
  const [pendingPasswordChange,setPendingPasswordChange]=useState(false); const [newPassword,setNewPassword]=useState(""); const [confirmPassword,setConfirmPassword]=useState(""); const [passwordMessage,setPasswordMessage]=useState("");
const [wcLines,setWcLines]=useState<Record<string,string[]>>({}); const [wcSlots,setWcSlots]=useState<Record<string,{lines:string[];original:string[]}>>({}); const [wcFonts,setWcFonts]=useState<{heading:string;body:string}>({heading:"",body:""}); const [wcStatus,setWcStatus]=useState(""); const [wcPreviewReload,setWcPreviewReload]=useState(0); const wcLoadedRef=useRef(false); const wcPreviewRef=useRef<HTMLIFrameElement|null>(null); const wcPreviewTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const [trialCatalog,setTrialCatalog]=useState<string[]>(trials); const [roleTrialAssignments,setRoleTrialAssignments]=useState<Record<string,string[]>>(trialAssignments); const [newTrialName,setNewTrialName]=useState(""); const [renamedTrialName,setRenamedTrialName]=useState(""); const [trialAdminMessage,setTrialAdminMessage]=useState(""); const [navTrialsOpen,setNavTrialsOpen]=useState(true); const [trialMenu,setTrialMenu]=useState<{trial:string;x:number;y:number}|null>(null); const [trialMenuName,setTrialMenuName]=useState(""); const [protocolMeta,setProtocolMeta]=useState<ProtocolMetadata|null>(null); const [protocolBusy,setProtocolBusy]=useState(false); const [protocolTrialName,setProtocolTrialName]=useState(""); const [protocolRegistry,setProtocolRegistry]=useState<ProtocolRegistration[]>([]); const protocolInputRef=useRef<HTMLInputElement|null>(null);
  const [etmfDocs,setEtmfDocs]=useState<EtmfFiledDoc[]>([]); const [etmfStudyOpen,setEtmfStudyOpen]=useState(true); const [etmfSiteOpen,setEtmfSiteOpen]=useState<Record<string,boolean>>({}); const [etmfSubjectOpen,setEtmfSubjectOpen]=useState<Record<string,boolean>>({}); const [selectedStudyDoc,setSelectedStudyDoc]=useState<EtmfFiledDoc|null>(null);
  const [visitPdfSettings,setVisitPdfSettings]=useState<VisitPdfControlSettings>(()=>loadVisitPdfControlsFor("EAL-HCC-001")); const [visitPdfMessage,setVisitPdfMessage]=useState("");
  const allowedTrials=accessTier==="working"&&workingTrials.length
    ? workingTrials.filter(item=>trialCatalog.includes(item))
    : seesAllTrials(loginRole)?trialCatalog:(roleTrialAssignments[loginRole]||trialAssignments[loginRole]||[]).filter(item=>trialCatalog.includes(item));
  const [serverAvailable,setServerAvailable]=useState(true); const [syncing,setSyncing]=useState(false); const [syncQueue,setSyncQueue]=useState<OfflineMutation[]>([]); const [lastSyncAt,setLastSyncAt]=useState(""); const [globalTrialConfigReady,setGlobalTrialConfigReady]=useState(false); const trackedStateRef=useRef<Record<string,string>>({});
  const [crcNavOpen,setCrcNavOpen]=useState(true);
  const etmfStudyTree=etmfDocs.length?buildStudyDocTree(etmfDocs,studyCodeFor(trial)):null;
  const edcSites=(trialSites[trial]||[]).filter(site=>{
    if(loginRole==="pm")return true;
    if(accessTier==="working"){
      if(!workingSites.length)return true;
      const assigned=new Set(workingSites.map(item=>item.toLowerCase()));
      return assigned.has(site.code.toLowerCase())||assigned.has(site.name.toLowerCase());
    }
    if(loginRole!=="crc"&&loginRole!=="cra")return true;
    return scopedSites(loginRole,trial,trialSites[trial]||[]).some(item=>item.code===site.code);
  });
  const canManageEtmf = loginRole === "admin";
  const canManagePiSite = canManageCtmsPiSite(loginRole);
  const piSiteLabels = Object.values(CTMS_PI_SITE_LABELS) as string[];
  const visibleDatabaseNavigation = active==="ctms"&&loginRole==="cra"
    ? (databaseNavigation.ctms||[]).filter(item=>piSiteLabels.includes(item.label))
    : databaseNavigation[active];
  const queriesFunctionActive=active==="edc"&&selectedModuleItem==="Queries";
  const selectedFunctionScope=(visibleDatabaseNavigation||[]).find(item=>item.label===selectedModuleItem)?.scope||adminFunctionScopes[active]?.[selectedModuleItem]||"Study level";
  const functionWorkspaceReady=Boolean(selectedModuleItem)&&Boolean(visibleDatabaseNavigation||adminFunctionScopes[active]);
  const edcRoleWorkspace=loginRole==="crc"||loginRole==="cra"||loginRole==="pm";
  const edcRoleOverview=active==="edc"&&edcRoleWorkspace&&!selectedEdc&&!selectedModuleItem;
  // CRC and CRA EDC workspaces are the assigned-site panel set only; legacy
  // generic EDC overview cards are not shown beneath the panels.
  const edcRoleLegacyHidden=edcRoleWorkspace&&active==="edc"&&!selectedEdc;
  const edcRoleInsights=insightsForRole(loginRole);
  const edcRoleDetail=edcRoleWorkspace?edcRoleInsights.find(item=>item===selectedModuleItem&&item!=="Queries")||null:null;
  const edcRoleSites=edcSites;
  const edcRoleSupport=useCrcSupport({enabled:edcRoleOverview||Boolean(edcRoleDetail),trial,sites:edcRoleSites,approverToken,sessionToken:workingSessionToken});
  const etmfFs = useEtmfFileSystem({ canManage: canManageEtmf, actor: loginRole, scope: accessTier === "demo" ? "demo" : "staff" });
  const openEtmfEntry = async (entry: EtmfEntry) => {
    const url = await etmfFs.resolveUrl(entry);
    if (!url) {
      etmfFs.flash(
        entry.unavailable
          ? `"${displayName(entry)}" is listed as metadata only — its original file is no longer on the publishing host. Re-upload it from the source device to make it readable here.`
          : `The content of "${displayName(entry)}" is not published to the shared workspace yet. Ask the administrator to publish the remaining documents.`,
      );
      return;
    }
    setSelectedSop({
      section: entry.parentId || "",
      file: entry.name,
      label: displayName(entry),
      url,
      source: entry.source === "library" ? "library" : "uploaded",
      mime: entry.mime,
      size: entry.size,
      entryId: entry.id,
    });
  };
  useEffect(()=>{if("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js?v=3");},[]);
  useEffect(()=>{if(selectedModuleItem)setActiveFunctionTab(selectedModuleItem)},[selectedModuleItem]);
  useEffect(()=>{
    let cancelled=false;
    (async()=>{
      let applied=false;
      try{
        const globalConfig=await fetchGlobalTrialConfig();
        if(globalConfig&&!cancelled){
          applyGlobalTrialConfig(globalConfig);
          setTrialCatalog(globalConfig.trials);
          if(globalConfig.assignments)setRoleTrialAssignments(globalConfig.assignments);
          applied=true;
        }
      }catch{ /* fall back to browser-local catalog */ }
      if(!applied&&!cancelled){
        try{const saved=JSON.parse(window.localStorage.getItem(TRIAL_CATALOG_KEY)||"{}");if(Array.isArray(saved.trials)&&saved.trials.length)setTrialCatalog(saved.trials);if(saved.assignments)setRoleTrialAssignments(saved.assignments)}catch{}
      }
      if(!cancelled)setGlobalTrialConfigReady(true);
    })();
    return ()=>{cancelled=true};
  },[]);
  useEffect(()=>{if(!globalTrialConfigReady)return;window.localStorage.setItem(TRIAL_CATALOG_KEY,JSON.stringify({trials:trialCatalog,assignments:roleTrialAssignments,updatedAt:new Date().toISOString()}))},[trialCatalog,roleTrialAssignments,globalTrialConfigReady]);
  useEffect(()=>{setProtocolRegistry(loadProtocolRegistry())},[]);
  const [activities,setActivities]=useState<ActivityEntry[]>([]); const [activityDb,setActivityDb]=useState("");
  useEffect(()=>{ if(active!=="activity")return; setActivities(getActivities({database:activityDb||undefined})); },[active,activityDb]);

  /* Shared review workspace: publish from one browser, restore on any signed-in device. */
  const [sharePassword,setSharePassword]=useState("");
  const [shareCode,setShareCode]=useState(currentReviewCode());
  const [shareMeta,setShareMeta]=useState<SharedMetadata|null>(null);
  const [shareBusy,setShareBusy]=useState(false);
  const [shareMessage,setShareMessage]=useState("");
  const [shareProgress,setShareProgress]=useState<PublishProgress|null>(null);
  const [shareSyncAll,setShareSyncAll]=useState(true);
  const [reviewReady,setReviewReady]=useState(false);
  const reviewEffectRef=useRef(false);

  // A reviewer's browser holds the published metadata only. When a document is
  // opened, the eTMF filesystem asks this resolver for the missing bytes.
  useEffect(()=>{registerRemoteBlobResolver(ensureSharedBlob,sharedBlobUrl);return()=>registerRemoteBlobResolver(null)},[]);

  const restoreWorkspace=async(code:string)=>{
    const workspace=await fetchSharedWorkspace(code);
    setShareMeta({published:true,publishedAt:workspace.publishedAt,publishedBy:workspace.publishedBy,counts:workspace.counts});
    if(sharedReviewAppliedAt()!==workspace.publishedAt){
      await applySharedWorkspace(workspace);
      setReviewReady(true);
      window.location.reload();
    }else setReviewReady(true);
  };
  useEffect(()=>{
    if(reviewEffectRef.current)return;
    reviewEffectRef.current=true;
    let cancelled=false;
    void (async()=>{
      let meta:SharedMetadata|null=null;
      try{meta=await fetchSharedMetadata();if(!cancelled)setShareMeta(meta)}catch{/* server unavailable */}
      const linkCode=reviewCodeFromUrl();
      const code=currentReviewCode();
      if(!cancelled)setShareCode(code);
      if(!code||!meta?.published)return;
      // The publishing browser must never overwrite its own work by accident.
      // A browser holding fewer eTMF files than the published snapshot is a
      // fresh reviewer (or one still on the pristine seeded library); a browser
      // holding at least as many files without a restore marker is the source.
      if(!linkCode&&isPublisherBrowser())return;
      if(!linkCode&&!hasRestoredWorkspace()){
        let localFiles=0;
        try{const tree=JSON.parse(window.localStorage.getItem("wyx-etmf-tree-v3")||"[]");localFiles=Array.isArray(tree)?tree.filter((item:{kind?:string})=>item?.kind==="file").length:0}catch{localFiles=0}
        if(localFiles>=(meta.counts?.files||0))return;
      }
      if(!linkCode&&sharedReviewAppliedAt()===meta.publishedAt){setReviewReady(true);return}
      try{
        if(!cancelled)setShareMessage("Loading the published workspace…");
        await restoreWorkspace(code);
        if(!cancelled)setShareMessage("");
      }catch(error){
        if(!cancelled)setShareMessage(error instanceof Error?error.message:"This published workspace could not be loaded.");
      }
    })();
    return()=>{cancelled=true};
  },[]);
  const publishWorkspace=async()=>{
    if(shareBusy)return;
    setShareBusy(true);setShareMessage("");setShareProgress(null);
    try{
      recordActivity({database:"Platform",action:"Published shared review workspace",detail:"Other devices can restore this workspace from the private review link"});
      const result=await publishSharedWorkspace(sharePassword,{
        maxUploadBytes:shareSyncAll?Number.MAX_SAFE_INTEGER:undefined,
        onProgress:progress=>setShareProgress(progress),
      });
      setShareCode(result.reviewCode);setShareMeta(result);setSharePassword("");rememberReviewCode(result.reviewCode);
      if(reviewCodeFromUrl())clearReviewParam();
      setActivities(getActivities({database:activityDb||undefined}));
      const pending=result.pending||0;
      setShareMessage(`Published ${result.counts?.files||0} eTMF files, ${result.counts?.blobs||0} documents available to reviewers, ${result.counts?.activity||0} activity events.${pending>0?` ${pending} large documents are listed but their content stays on this device — click Publish again to continue the upload.`:" All published documents are readable on other devices."}`);
    }catch(error){setShareMessage(error instanceof Error?error.message:"Publish failed.")}
    finally{setShareBusy(false);setShareProgress(null)}
  };
  const reloadSharedWorkspace=async()=>{
    if(!shareCode){setShareMessage("Open the private review link first.");return}
    if(shareBusy)return;
    setShareBusy(true);setShareMessage("");
    try{
      await restoreWorkspace(shareCode);
      setShareMessage("Shared workspace restored. Reloading…");
      window.location.reload();
    }catch(error){setShareMessage(error instanceof Error?error.message:"Unable to restore the shared workspace.");setShareBusy(false)}
  };
  const copyReviewLink=async()=>{
    try{await navigator.clipboard.writeText(reviewUrl(shareCode));setShareMessage("Review link copied to clipboard.")}
    catch{setShareMessage("Clipboard blocked — select the link below and copy it manually.")}
  };
  // Restore an existing session only after hydration. The server always renders
  // the sign-in screen, so the first client render must do the same.
  useEffect(()=>{
    const session=readPlatformSession();
    if(!session)return;
    if(session.tier==="working"){
      if(!session.sessionToken)return;
      void fetchWorkingProfile(session.sessionToken).then(result=>{
        const account=result.account;
        setWorkingAccount(account);setWorkingSessionToken(result.sessionToken);
        setWorkingTrials(account.trials||[]);setWorkingSites(account.sites||[]);
        setLoginRole(account.role);    setAccessTier("working");setActive(account.role==="crc"||account.role==="cra"?"edc":"overview");
        setTrial(account.trials?.[0]||session.trial||"WYX");
        updatePlatformSession({sessionToken:result.sessionToken,role:account.role,trial:account.trials?.[0]||session.trial,accountTrials:account.trials,accountSites:account.sites});
        if(result.mustChangePassword){setPendingPasswordChange(true);return}
        setAuthenticated(true);
      }).catch(()=>clearPlatformSession());
      return;
    }
    setAuthenticated(true);
    setLoginRole(session.role||"admin");
    setApproverToken(session.approverToken||"");
    setAccessTier(session.tier??null);
    setActive(session.tier==="demo"||(session.role||"")==="crc"||(session.role||"")==="cra"?"edc":"overview");
    setTrial(session.trial||"WYX");
  },[]);
  useEffect(()=>{
    if(typeof window==="undefined")return;
    const token=new URLSearchParams(window.location.search).get("invite");
    if(!token)return;
    window.history.replaceState({},document.title,window.location.pathname);
    void claimWorkingInvite(token).then(result=>{
      setLoginMode("working");setWorkingEmail(result.account.email);
      setWorkingAccount(result.account);setWorkingSessionToken(result.sessionToken);
      setWorkingTrials(result.account.trials||[]);setWorkingSites(result.account.sites||[]);
      setLoginRole(result.account.role);setAccessTier("working");setActive(result.account.role==="crc"||result.account.role==="cra"?"edc":"overview");setTrial(result.account.trials?.[0]||"WYX");
      setLoginError("");
      if(result.mustChangePassword){setPendingPasswordChange(true);return}
      writePlatformSession({tier:"working",role:result.account.role,trial:result.account.trials?.[0]||"WYX",startedAt:new Date().toISOString(),accountId:result.account.id,sessionToken:result.sessionToken,accountTrials:result.account.trials,accountSites:result.account.sites});
      setAuthenticated(true);
    }).catch(error=>{setLoginMode("working");setLoginError(error instanceof Error?error.message:"This invitation link could not be used.")});
  },[]);
  useEffect(()=>{setRenamedTrialName(trial)},[trial]);
  // A saved session can point at a trial that an admin has since renamed or
  // removed. Move it onto the first assigned trial instead of showing a stale
  // name that no longer exists in the catalog.
  useEffect(()=>{
    if(!authenticated||!allowedTrials.length||allowedTrials.includes(trial))return;
    const mapped=resolveRenamedTrial(trial);
    const next=allowedTrials.includes(mapped)?mapped:allowedTrials[0];
    setTrial(next);
    updatePlatformSession({role:loginRole,trial:next});
  },[authenticated,allowedTrials,trial,loginRole,accessTier]);
  useEffect(()=>{
    if(!authenticated||!accessTier)return;
    const session=readPlatformSession();
    if(session?.trial===trial)return;
    updatePlatformSession({role:loginRole,trial});
  },[authenticated,accessTier,loginRole,trial]);
  useEffect(()=>{
    if(!trialMenu)return;
    const close=()=>setTrialMenu(null);
    const onKey=(event:KeyboardEvent)=>{if(event.key==="Escape")close()};
    window.addEventListener("click",close);
    window.addEventListener("keydown",onKey);
    return()=>{window.removeEventListener("click",close);window.removeEventListener("keydown",onKey)};
  },[trialMenu]);
  useEffect(()=>{try{setSyncQueue(JSON.parse(window.localStorage.getItem(offlineQueueKey)||"[]"));setLastSyncAt(window.localStorage.getItem(offlineLastSyncKey)||"")}catch{setSyncQueue([])}trackedStateRef.current=trackedLocalState()},[]);
  useEffect(()=>{window.localStorage.setItem(offlineQueueKey,JSON.stringify(syncQueue))},[syncQueue]);
  useEffect(()=>{if(!authenticated)return;const captureChanges=()=>{if(accessTier==="demo"){trackedStateRef.current=trackedLocalState();return}const current=trackedLocalState();const previous=trackedStateRef.current;const changes:Record<string,string|null>={};for(const key of new Set([...Object.keys(previous),...Object.keys(current)])){if(previous[key]!==current[key])changes[key]=current[key]??null}trackedStateRef.current=current;if(!Object.keys(changes).length)return;setSyncQueue(queue=>[...queue,{id:`${Date.now()}-${crypto.randomUUID?.()||Math.random().toString(16).slice(2)}`,createdAt:new Date().toISOString(),actorRole:loginRole,trial,module:active,action:"LOCAL_DATA_CHANGE",changes,status:"pending"}])};const timer=window.setInterval(captureChanges,800);return()=>window.clearInterval(timer)},[authenticated,loginRole,trial,active,accessTier]);
  const synchronizeOfflineChanges=async()=>{if(syncing)return;if(accessTier==="demo"){setServerAvailable(true);return}if(!syncQueue.length){try{const response=await fetch("/api/offline-sync",{cache:"no-store"});setServerAvailable(response.ok)}catch{setServerAvailable(false)}return}setSyncing(true);try{const response=await fetch("/api/offline-sync",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mutations:syncQueue})});if(!response.ok)throw new Error("sync unavailable");const result=await response.json() as {accepted?:string[];conflicts?:string[];serverTime?:string};const accepted=new Set(result.accepted||[]);const conflicts=new Set(result.conflicts||[]);setSyncQueue(queue=>queue.filter(item=>!accepted.has(item.id)).map(item=>conflicts.has(item.id)?{...item,status:"conflict"}:item));const syncedAt=result.serverTime||new Date().toISOString();setLastSyncAt(syncedAt);window.localStorage.setItem(offlineLastSyncKey,syncedAt);setServerAvailable(true)}catch{setServerAvailable(false)}finally{setSyncing(false)}};
  useEffect(()=>{if(!authenticated)return;const online=()=>{setServerAvailable(true);void synchronizeOfflineChanges()};const offline=()=>setServerAvailable(false);window.addEventListener("online",online);window.addEventListener("offline",offline);const timer=window.setInterval(()=>void synchronizeOfflineChanges(),5000);void synchronizeOfflineChanges();return()=>{window.removeEventListener("online",online);window.removeEventListener("offline",offline);window.clearInterval(timer)}},[authenticated,syncQueue.length]);
  useEffect(()=>{
    try {
      const saved=window.localStorage.getItem("wyx-edc-demo-state-v1");
      if(saved){
        const parsed=JSON.parse(saved);
        if(parsed.trialSites)setTrialSites(applyTrialRenames(parsed.trialSites));
        if(parsed.eligibilityWorkflow)setEligibilityWorkflow(applyTrialRenames(parsed.eligibilityWorkflow));
        if(parsed.screeningRecords)setScreeningRecords(applyTrialRenames(parsed.screeningRecords));
        if(parsed.activatedVisits)setActivatedVisits(applyTrialRenames(parsed.activatedVisits));
      }
    } catch {}
    setTrialSites(current=>applyTrialRenames(current));
    setEligibilityWorkflow(current=>applyTrialRenames(current));
    setScreeningRecords(current=>applyTrialRenames(current));
    setActivatedVisits(current=>applyTrialRenames(current));
    setEdcStorageReady(true);
  },[]);
  useEffect(()=>{
    if(!edcStorageReady)return;
    window.localStorage.setItem("wyx-edc-demo-state-v1",JSON.stringify({trialSites,eligibilityWorkflow,screeningRecords,activatedVisits}));
  },[edcStorageReady,trialSites,eligibilityWorkflow,screeningRecords,activatedVisits]);
  useEffect(()=>{
    try{
      const saved=JSON.parse(window.localStorage.getItem("wyx-crf-launch-controls-v1")||"{}");
      setCrfGuidelines(applyTrialRenames(saved.guidelines||{}));
      setCrfReviewLists(applyTrialRenames(saved.reviewLists||{}));
    }catch{setCrfGuidelines({});setCrfReviewLists({});}
    setLaunchControlsReady(true);
  },[]);
  useEffect(()=>{
    if(!launchControlsReady)return;
    window.localStorage.setItem("wyx-crf-launch-controls-v1",JSON.stringify({guidelines:crfGuidelines,reviewLists:crfReviewLists}));
  },[launchControlsReady,crfGuidelines,crfReviewLists]);
  useEffect(()=>{
    if(active!=="pv")return;
    const cases:PvCase[]=[];
    for(let index=0;index<window.localStorage.length;index+=1){
      const key=window.localStorage.key(index);
      if(!key?.startsWith(`wyx-subject-log/${trial}/`)||!key.includes("adverse-event"))continue;
      try{
        const parsed=JSON.parse(window.localStorage.getItem(key)||"{}");
        const subject=key.split("/")[2]||"Unknown";
        for(const record of parsed.records||[]){
          if(record.serious!=="Yes"&&record.details?.susar!=="Yes")continue;
          cases.push({storageKey:key,recordId:record.id,subject,term:record.term,grade:record.grade,status:record.status,serious:record.serious,expectedness:String(record.details?.expectedness||"Unknown"),susar:String(record.details?.susar||"No"),sync:String(record.details?.pvSyncStatus||"Ready for PV synchronization"),comments:record.reviewComments||[],onset:record.onset||"",relationship:record.relationship||"",action:record.action||"",outcome:record.outcome||"",clinicalComment:record.comment||"",details:record.details||{}});
        }
      }catch{}
    }
    setPvCases(cases);
  },[active,trial,selectedModuleItem,pvRevision]);
  const addPvReviewComment=(item:PvCase)=>{
    const note=pvReviewDraft.trim();
    if(!note)return;
    try{
      const parsed=JSON.parse(window.localStorage.getItem(item.storageKey)||"{}");
      const comment=`${loginRole.toUpperCase()}: ${note}`;
      parsed.records=(parsed.records||[]).map((record:{id:number;reviewComments?:string[]})=>record.id===item.recordId?{...record,reviewComments:[...(record.reviewComments||[]),comment]}:record);
      parsed.auditEvents=[...(parsed.auditEvents||[]),{id:`${Date.now()}-${Math.random().toString(16).slice(2)}`,timestamp:new Date().toISOString(),actor:loginRole.toUpperCase(),action:"PV REVIEW COMMENT / QUERY",recordId:item.recordId,detail:note}];
      parsed.savedAt=new Date().toLocaleString();
      window.localStorage.setItem(item.storageKey,JSON.stringify(parsed));
      recordActivity({database:"PV",action:"Added safety case review comment",detail:`${item.subject} · AE #${item.recordId}`});
setPvReviewDraft("");setPvContext(null);setPvRevision(current=>current+1);
    }catch{}
  };
  useEffect(()=>{const close=()=>{setPvContext(null)};window.addEventListener("click",close);window.addEventListener("keydown",close);return()=>{window.removeEventListener("click",close);window.removeEventListener("keydown",close)}},[]);
  useEffect(()=>{if(trial==="WYX"){setEdcSite("WYX Template");setEdcSubject("Protocol Visit Library")}else{setEdcSite("");setEdcSubject("")}setEdcVisit("");setSelectedEdc(null);setSelectedModuleItem("");setSelectedPvCase("");setPvReviewDraft("")},[trial]);
  useEffect(()=>{setVisitPdfSettings(loadVisitPdfControlsFor(trial));setVisitPdfMessage("")},[trial]);
  useEffect(()=>{if(active==="etmf"){setEtmfDocs(loadFiledDocs());setSelectedStudyDoc(null)}},[active,trial]);
  const toggleVisitPdf=(patch:Partial<VisitPdfControlSettings>)=>{
    if(loginRole!=="admin")return;
    const next={...loadVisitPdfControlsFor(trial),...patch,updatedBy:"ADMIN",updatedAt:new Date().toISOString()};
    saveVisitPdfControls(trial,next);
    setVisitPdfSettings(next);
    setVisitPdfMessage(`Saved — ${next.enabled?"function enabled":"function disabled"} · assigned to ${next.roles.length?next.roles.map(item=>item.toUpperCase()).join(", "):"no role"}${next.sites.length?` · sites ${next.sites.join(", ")}`:" · all sites"}`);
  };
  const toggleVisitPdfRole=(roleToToggle:string)=>{const current=loadVisitPdfControlsFor(trial);toggleVisitPdf({roles:current.roles.includes(roleToToggle)?current.roles.filter(item=>item!==roleToToggle):[...current.roles,roleToToggle]})};
  const toggleVisitPdfSite=(siteCode:string)=>{const current=loadVisitPdfControlsFor(trial);toggleVisitPdf({sites:current.sites.includes(siteCode)?current.sites.filter(item=>item!==siteCode):[...current.sites,siteCode]})};
  const defaultView=accessTier==="demo"||loginRole==="crc"||loginRole==="cra"||loginRole==="pm"?"edc":"overview";
  const moduleAllowed=(moduleId:string)=>canAccessModule(accessTier,moduleId,loginRole);
  const scopeLabelForCrc=()=>edcRoleSites.length===1?`site ${edcRoleSites[0].code}`:`${edcRoleSites.length} sites`;
  const openCrcInsight=(insight:CrcInsight)=>{
    setActive("edc");setSelectedEdc(null);setSelectedSop(null);setSelectedStudyDoc(null);
    setSelectedModuleItem(insight);setActiveFunctionTab(insight);
    recordActivity({database:"EDC",action:`Opened ${insight}`,detail:`${trial} · ${loginRole.toUpperCase()} · ${scopeLabelForCrc()}`});
    window.scrollTo({top:0,behavior:"smooth"});
  };
  const goPlatformHome=()=>{setActive(defaultView);setTrial(allowedTrials[0]||"WYX")};
  const goModuleHome=()=>{setSelectedSop(null);setSelectedEdc(null);setSelectedStudyDoc(null);setSelectedModuleItem("");setActiveFunctionTab("Overview");setEdcSite(trial==="WYX"?"WYX Template":"");setEdcSubject(trial==="WYX"?"Protocol Visit Library":"");setEdcVisit("");window.scrollTo({top:0,behavior:"smooth"})};
  const selectDatabase=(database:string)=>{setActive(database&&moduleAllowed(database)?database:defaultView);setSelectedSop(null);setSelectedEdc(null);setSelectedModuleItem("");setActiveFunctionTab("Overview");setEdcSite(trial==="WYX"?"WYX Template":"");setEdcSubject(trial==="WYX"?"Protocol Visit Library":"");setEdcVisit("")};
  const openEdcQueries=()=>{if(!moduleAllowed("edc"))return;setActive("edc");setSelectedEdc(null);setSelectedSop(null);setSelectedModuleItem("Queries");setActiveFunctionTab("Queries");window.scrollTo({top:0,behavior:"smooth"})};
  const openQueryItem=(query:{site?:string;subject:string;visit?:string;form:string})=>{
    if(!moduleAllowed("edc"))return;
    setActive("edc");setSelectedSop(null);setSelectedModuleItem("");
    setEdcSite(query.site||"");setEdcSubject(query.subject);setEdcVisit(query.visit||"");
    setSelectedEdc({site:query.site||"",subject:query.subject,visit:query.visit||"Screening",form:query.form});
    window.scrollTo({top:0,behavior:"smooth"});
  };
 useEffect(()=>{if(!authenticated||loginRole!=="admin"||wcLoadedRef.current)return;wcLoadedRef.current=true;fetch("/api/site-content",{cache:"no-store"}).then(response=>response.ok?response.json():null).then((data:{slots?:Record<string,{original:string[];current:string[]}>;fonts?:{heading?:string;body?:string}}|null)=>{if(!data)return;const slots:Record<string,{lines:string[];original:string[]}>={};const lines:Record<string,string[]>={};for(const entry of websiteContentRegistry){const slot=data.slots?.[entry.key];const original=slot?.original?.length?slot.original:entry.original;const current=slot?.current?.length?slot.current:original;slots[entry.key]={lines:current,original};lines[entry.key]=current.slice()}setWcSlots(slots);setWcLines(lines);setWcFonts({heading:data.fonts?.heading||"",body:data.fonts?.body||""});setWcStatus("")}).catch(()=>{})},[authenticated,loginRole]);
 const previewDraft=()=>{const texts:Record<string,string>={};for(const entry of websiteContentRegistry){const lines=wcLines[entry.key];if(lines)texts[entry.key]=lines.join("\n")}return {texts,fonts:{heading:wcFonts.heading,body:wcFonts.body}}};
 const postPreview=(target?:HTMLIFrameElement|null)=>{const frame=target??wcPreviewRef.current;if(!frame||!frame.contentWindow)return;if(!Object.keys(wcLines).length)return;frame.contentWindow.postMessage({wyxDraft:previewDraft()},"*")};
 const saveWebsiteContent=async(override?:{texts?:Record<string,string[]>;fonts?:{heading:string;body:string}})=>{setWcStatus("Saving");try{const draft=override?.texts!==undefined?{texts:override.texts,fonts:override.fonts??wcFonts}:previewDraft();const response=await fetch("/api/site-content",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({texts:draft.texts,fonts:draft.fonts,updatedBy:loginRole})});if(!response.ok)throw new Error();const result=await response.json() as {savedAt?:string;customized?:number;slots?:Record<string,{original:string[];current:string[]}>;fonts?:{heading?:string;body?:string}};if(result.slots){const slots:Record<string,{lines:string[];original:string[]}>={};const lines:Record<string,string[]>={};for(const entry of websiteContentRegistry){const slot=result.slots[entry.key];if(!slot)continue;slots[entry.key]={lines:slot.current,original:slot.original};lines[entry.key]=slot.current.slice()}setWcSlots(slots);setWcLines(lines)}setWcFonts({heading:result.fonts?.heading||"",body:result.fonts?.body||""});setWcPreviewReload(current=>current+1);const edited=result.customized??0;setWcStatus(`${edited===0?"No wording changed — the website keeps its original copy":`Published ${edited} edited field${edited===1?"":"s"}`}${result.savedAt?` · ${new Date(result.savedAt).toLocaleTimeString()}`:""} — live on the public website.`);recordActivity({database:"Platform",action:"Published website content",detail:`${edited} field(s) edited`});}catch{setWcStatus("Save failed — server unavailable.")}};
 useEffect(()=>{if(loginRole!=="admin")return;if(wcPreviewTimer.current)clearTimeout(wcPreviewTimer.current);wcPreviewTimer.current=setTimeout(()=>postPreview(),350);return()=>{if(wcPreviewTimer.current)clearTimeout(wcPreviewTimer.current)}},[wcLines,wcFonts,loginRole]);
  const crfDefinitionsFrom=(sites:EdcSite[]|undefined)=>{
    const definitions:{visit:string;form:string}[]=[];
    for(const site of sites||[]){
      for(const subject of site.subjects.slice(0,1)){
        for(const visit of subject.visits)for(const form of visit.forms)definitions.push({visit:visit.name,form});
      }
    }
    return Array.from(new Map(definitions.map(item=>[`${item.visit}/${item.form}`,item])).values());
  };
  const trialCrfDefinitions=(trialId:string)=>crfDefinitionsFrom(trialSites[trialId]);
  const clinicalFunctionFor=(visit:string,form:string)=>{
    const value=`${visit} ${form}`.toLowerCase();
    if(/adverse|sae|safety/.test(value))return "Safety / Pharmacovigilance";
    if(/lab|cbc|chemistry|urinalysis|coagulation/.test(value))return "Laboratory";
    if(/tumor|lymphoma|imaging|response/.test(value))return "Oncology Assessment";
    if(/drug|dose|treatment|medication|therapy/.test(value))return "Treatment";
    if(/screen|eligib|inclusion|exclusion|demographic/.test(value))return "Screening / Medical";
    if(/iwrs|random/.test(value))return "Randomization";
    return "Clinical Operations / Data Management";
  };
  const generateCrfGuideline=()=>{
    if(loginRole!=="admin")return;
    const definitions=trialCrfDefinitions(trial);
    const visits=new Set(definitions.map(item=>item.visit));
    setCrfGuidelines(current=>({...current,[trial]:{generatedAt:new Date().toISOString(),generatedBy:"ADMIN",formCount:definitions.length,visitCount:visits.size,sections:[
      {title:"Purpose and Scope",content:`Controlled CRF completion instructions for ${trial}, covering ${visits.size} visit groups and ${definitions.length} CRFs.`},
      {title:"General Completion Rules",content:"Enter attributable source-supported data; complete required fields; use protocol-defined units, dates, terminology, and missing-data reasons; never overwrite the audit history."},
      {title:"Subject and Visit Workflow",content:"CRC completes assigned-site CRFs. Eligibility requires Medical Monitor approval. Protocol visits activate sequentially. Corrections require reason, timestamp, and audit attribution."},
      {title:"Safety Data",content:"Record baseline conditions before treatment. Enter new or worsened events in AE Log. Complete all SAE details when Serious is Yes. SAE and SUSAR/SUSAE records synchronize to PV."},
      {title:"Review and Query Management",content:"Authorized roles review complete record details and add comments or queries. Only the assigned CRC edits clinical data. Administrator soft deletion is recoverable and audited."},
      {title:"Completion and Sign-off",content:"Resolve required fields, validation checks, open queries, missing pages, protocol deviations, and cross-system reconciliation before form and database lock."},
    ]}}));
    recordActivity({database:"EDC",action:"Generated CRF completion guideline",detail:trial});
  };
  const generateCrfReviewList=(trialId?:string,sites?:EdcSite[])=>{
    if(loginRole!=="admin")return;
    const target=trialId??trial;
    const items=crfDefinitionsFrom(sites??trialSites[target]).map((definition,index):CrfReviewItem=>({id:`CRF-${String(index+1).padStart(3,"0")}`,clinicalFunction:clinicalFunctionFor(definition.visit,definition.form),visit:definition.visit,form:definition.form,status:"Pending Review",comments:[]}));
    recordActivity({database:"EDC",action:"Generated pre-launch CRF review list",detail:target});
setCrfReviewLists(current=>({...current,[target]:items}));
  };
  const addCrfReviewComment=(itemId:string)=>{
    const key=`${trial}/${itemId}`;
    const note=crfReviewDrafts[key]?.trim();
    if(!note)return;
    setCrfReviewLists(current=>({...current,[trial]:(current[trial]||[]).map(item=>item.id===itemId?{...item,status:item.status==="Ready"?"Ready":"In Review",comments:[...item.comments,`${loginRole.toUpperCase()} · ${new Date().toLocaleString()}: ${note}`]}:item)}));
    recordActivity({database:"EDC",action:"Added CRF review comment",detail:itemId});
setCrfReviewDrafts(current=>({...current,[key]:""}));
  };
  const setCrfReviewStatus=(itemId:string,status:CrfReviewItem["status"])=>{
    if(loginRole!=="admin")return;
    setCrfReviewLists(current=>({...current,[trial]:(current[trial]||[]).map(item=>item.id===itemId?{...item,status}:item)}));
  };
  const workflowKey=(subjectId:string)=>`${trial}/${subjectId}`;
  const initialActivatedVisitNames=(subject:EdcSite["subjects"][number])=>{
    const logs=subject.visits.filter(visit=>visit.name==="Subject-Level Logs").map(visit=>visit.name);
    const screening=subject.visits.filter(visit=>visit.name.toLowerCase().includes("screen")).map(visit=>visit.name);
    const firstTreatment=subject.visits.find(visit=>visit.name!=="Subject-Level Logs"&&!visit.name.toLowerCase().includes("screen"));
    return [...logs,...screening,...(firstTreatment?[firstTreatment.name]:[])];
  };
  const visibleVisitsFor=(subject:EdcSite["subjects"][number])=>{
    if(subject.status==="Screening")return [{name:"Screening",forms:["Screening: Demographics & Eligibility"]}];
    const key=workflowKey(subject.id);
    const activeNames=activatedVisits[key]||(eligibilityWorkflow[key]==="Approved"?initialActivatedVisitNames(subject):null);
    return activeNames?subject.visits.filter(visit=>activeNames.includes(visit.name)):subject.visits;
  };
  const createNewSubject=()=>{
    if(loginRole!=="crc"&&loginRole!=="admin")return;
    const targetSite=edcSites.find(site=>site.code===edcSite)||edcSites[0];
    if(!targetSite)return;
    const siteNumber=targetSite.code.match(/\d+/)?.[0]||"000";
    const existingSequences=targetSite.subjects.map(subject=>Number(subject.id.match(/(\d{3})$/)?.[1]||0));
    const nextSequence=String(Math.max(0,...existingSequences)+1).padStart(3,"0");
    const trialBase=baseTrialName(trial);
    const trialPrefix=trialBase==="EAL-HCC-001"?"EAL":trialBase==="WYX"?"WYX":trialBase.replace(/[^A-Za-z0-9]/g,"");
    const subjectId=`${trialPrefix}-${siteNumber}-${nextSequence}`;
    const sourceVisits=structuredClone(targetSite.subjects[0]?.visits||[]);
    const newSubject={id:subjectId,status:"Screening" as const,visits:sourceVisits};
    setTrialSites(current=>({...current,[trial]:(current[trial]||[]).map(site=>site.code===targetSite.code?{...site,subjects:[...site.subjects,newSubject]}:site)}));
    setEligibilityWorkflow(current=>({...current,[workflowKey(subjectId)]:"Draft"}));
    recordActivity({database:"EDC",action:"Registered new subject",detail:subjectId});
setEdcOpen(true);setEdcSite(targetSite.code);setEdcSubject(subjectId);setEdcVisit("Screening");setSelectedEdc({site:targetSite.code,subject:subjectId,visit:"Screening",form:"Screening: Demographics & Eligibility"});
  };
  const approveSubjectEligibility=(subjectId:string)=>{
    const subject=edcSites.flatMap(site=>site.subjects).find(item=>item.id===subjectId);
    setTrialSites(current=>({...current,[trial]:(current[trial]||[]).map(site=>({...site,subjects:site.subjects.map(subject=>subject.id===subjectId?{...subject,status:"Eligible" as const}:subject)}))}));
    setEligibilityWorkflow(current=>({...current,[workflowKey(subjectId)]:"Approved"}));
    if(subject)setActivatedVisits(current=>({...current,[workflowKey(subjectId)]:initialActivatedVisitNames(subject)}));
    recordActivity({database:"EDC",action:"Approved subject eligibility",detail:subjectId});
  };
  const selectedSubjectRecord=edcSites.flatMap(site=>site.subjects).find(subject=>subject.id===selectedEdc?.subject);
  const availableVisitNames=selectedSubjectRecord?.visits.map(visit=>visit.name)||[];
  const openSubjectVisit=(visitName:string)=>{
    const visit=selectedSubjectRecord?.visits.find(item=>item.name===visitName);
    if(!selectedEdc||!visit)return;
    setActivatedVisits(current=>({...current,[workflowKey(selectedEdc.subject)]:Array.from(new Set([...(current[workflowKey(selectedEdc.subject)]||initialActivatedVisitNames(selectedSubjectRecord)),visit.name]))}));
    setEdcVisit(visit.name);
    setSelectedEdc({...selectedEdc,visit:visit.name,form:visit.forms[0]||"Visit Date"});
  };
  const createUnscheduledVisit=(date:string,reason:string,assessments:string[])=>{
    if(!selectedEdc)return;
    const visitName=`Unscheduled Visit · ${date}`;
    const forms=["Visit Date",...assessments,"Reason for Unscheduled Visit"];
    setTrialSites(current=>({...current,[trial]:(current[trial]||[]).map(site=>({...site,subjects:site.subjects.map(subject=>subject.id===selectedEdc.subject?{...subject,visits:[...subject.visits.filter(visit=>visit.name!==visitName),{name:visitName,forms}]}:subject)}))}));
    setActivatedVisits(current=>({...current,[workflowKey(selectedEdc.subject)]:Array.from(new Set([...(current[workflowKey(selectedEdc.subject)]||initialActivatedVisitNames(selectedSubjectRecord!)),visitName]))}));
    setEdcVisit(visitName);
    setSelectedEdc({...selectedEdc,visit:visitName,form:forms[0]});
    recordActivity({database:"EDC",action:"Created unscheduled visit",detail:`${selectedEdc.subject} · ${visitName}`});
setRecords(current=>({...current,[`unscheduled/${selectedEdc.subject}/${date}/${reason}`]:assessments.length}));
  };
  const discontinueSubject=(reason:string)=>{
    if(!selectedEdc)return;
    setTrialSites(current=>({...current,[trial]:(current[trial]||[]).map(site=>({...site,subjects:site.subjects.map(subject=>subject.id===selectedEdc.subject?{...subject,status:"Follow-up" as const}:subject)}))}));
    const eot=selectedSubjectRecord?.visits.find(visit=>/End of Treatment|Early Termination/i.test(visit.name));
    if(eot){setActivatedVisits(current=>({...current,[workflowKey(selectedEdc.subject)]:Array.from(new Set([...(current[workflowKey(selectedEdc.subject)]||initialActivatedVisitNames(selectedSubjectRecord!)),eot.name]))}));setEdcVisit(eot.name);setSelectedEdc({...selectedEdc,visit:eot.name,form:eot.forms[0]||"End of Treatment"});}
    recordActivity({database:"EDC",action:"Discontinued subject",detail:selectedEdc.subject});
setRecords(current=>({...current,[`discontinued/${selectedEdc.subject}/${reason}`]:1}));
  };
  const selectTrialForNavigation=(name:string)=>{
    if(name===trial)return;
    setTrial(name);setRenamedTrialName(name);
    setEdcSite("");setEdcSubject("");setEdcVisit("");setSelectedEdc(null);
    setSelectedSop(null);setSelectedStudyDoc(null);setSelectedModuleItem("");
    setEtmfStudyOpen(true);setEtmfSiteOpen({});setEtmfSubjectOpen({});
  };
  const normalizeTrialName=(value:string)=>value.trim().replace(/\s+/g," ");
  const createTrial=()=>{
    if(loginRole!=="admin")return;
    const name=normalizeTrialName(newTrialName);
    if(!name){setTrialAdminMessage("Enter a trial name.");return}
    if(trialCatalog.some(item=>item.toLowerCase()===name.toLowerCase())){setTrialAdminMessage("That trial already exists.");return}
    const nextCatalog=[...trialCatalog,name];
    const nextAssignments={...roleTrialAssignments,admin:[...new Set([...(roleTrialAssignments.admin||[]),name])]};
    setTrialCatalog(nextCatalog);setRoleTrialAssignments(nextAssignments);setTrialSites(current=>({...current,[name]:[]}));setTrial(name);setNewTrialName("");setRenamedTrialName(name);recordActivity({database:"CTMS",action:"Created trial",detail:name});
    void saveGlobalTrialConfig({trials:nextCatalog,assignments:nextAssignments},loginRole,loginPassword);
setTrialAdminMessage(`${name} created and synchronized as a shared trial across all five databases.`);
  };
  const readProtocolFile=async(file:File)=>{
    if(loginRole!=="admin")return;
    setProtocolBusy(true);setProtocolMeta(null);setTrialAdminMessage("");
    try{
      const text=await extractPdfText(file);
      const metadata=parseProtocol(text,{name:file.name,size:file.size});
      setProtocolMeta(metadata);
      setProtocolTrialName(current=>current.trim()?current:metadata.protocolNumber||"");
      const found=[metadata.protocolNumber,metadata.phase,metadata.version].filter(Boolean).join(" · ");
      setTrialAdminMessage(`Protocol ${file.name} read${found?` — ${found}`:""}. ${metadata.visitTerms.length} visit term${metadata.visitTerms.length===1?"":"s"} detected for confirmation.`);
    }catch{
      setTrialAdminMessage("That PDF could not be read. Upload a text-based protocol PDF rather than a scanned image.");
    }finally{setProtocolBusy(false)}
  };
  const handleProtocolInput=(event:React.ChangeEvent<HTMLInputElement>)=>{const file=event.target.files?.[0];event.target.value="";if(!file)return;if(file.type!=="application/pdf"){setTrialAdminMessage("Protocol upload must be a PDF.");return}void readProtocolFile(file)};
  const createTrialFromProtocol=()=>{
    if(loginRole!=="admin")return;
    const name=normalizeTrialName(protocolTrialName);
    if(!protocolMeta){setTrialAdminMessage("Upload the protocol PDF first.");return}
    if(!name){setTrialAdminMessage("Enter the new trial name, or let the protocol number fill it.");return}
    if(trialCatalog.some(item=>item.toLowerCase()===name.toLowerCase())){setTrialAdminMessage("That trial already exists.");return}
    const summary=generalTemplateSummary();
    const sites=buildTrialFromProtocol(protocolMeta);
    const nextCatalog=[...trialCatalog,name];
    const nextAssignments={...roleTrialAssignments,admin:[...new Set([...(roleTrialAssignments.admin||[]),name])]};
    setTrialCatalog(nextCatalog);
    setRoleTrialAssignments(nextAssignments);
    void saveGlobalTrialConfig({trials:nextCatalog,assignments:nextAssignments},loginRole,loginPassword);
    setTrialSites(current=>({...current,[name]:sites}));
    const registration=buildRegistration(name,protocolMeta,loginRole.toUpperCase(),["EDC","PV","eTMF","IWRS","CTMS"]);
    const nextRegistry=[...protocolRegistry,registration];
    setProtocolRegistry(nextRegistry);saveProtocolRegistry(nextRegistry);
    const visitTemplate=saveProtocolVisitTemplate(name,protocolMeta,loginRole.toUpperCase());
    generateCrfReviewList(name,sites);
    setTrial(name);setRenamedTrialName(name);setEdcSite("Protocol Library");setEdcSubject("Protocol Visit Library");setEdcVisit("");
    recordActivity({database:"CTMS",action:"Created trial from protocol",detail:name});
setTrialAdminMessage(`${name} created from ${protocolMeta.fileName}. EDC was generated from the ${summary.source}: ${summary.visitGroups} visit groups and ${summary.crfCount} CRFs in the ${name} protocol visit library, with a pre-launch CRF review list ready for cross-functional sign-off. The PSV, SIV, IMV and COV templates were forked to v${visitTemplate.version} for protocol-specific site-visit checks.`);
    setProtocolMeta(null);setProtocolTrialName("");
  };
  const renameTrial=(targetName?:string,replacementName?:string):boolean=>{
    if(loginRole!=="admin")return false;
    const oldName=normalizeTrialName(targetName??trial);const nextName=normalizeTrialName(replacementName??renamedTrialName);
    if(!oldName){setTrialAdminMessage("Select the trial to rename.");return false}
    if(!nextName){setTrialAdminMessage("Enter the replacement trial name.");return false}
    if(oldName==="WYX"){setTrialAdminMessage("WYX is the protected system template and cannot be renamed.");return false}
    if(nextName!==oldName&&trialCatalog.some(item=>item.toLowerCase()===nextName.toLowerCase())){setTrialAdminMessage("That trial name is already in use.");return false}
    if(nextName===oldName){setTrialAdminMessage("No name change was made.");return false}
    const renameKeys=<T,>(source:Record<string,T>)=>Object.fromEntries(Object.entries(source).map(([key,value])=>[key===oldName?nextName:key.startsWith(`${oldName}/`)?`${nextName}${key.slice(oldName.length)}`:key,value])) as Record<string,T>;
    const nextCatalog=trialCatalog.map(item=>item===oldName?nextName:item);
    const nextAssignments=Object.fromEntries(Object.entries(roleTrialAssignments).map(([role,names])=>[role,names.map(item=>item===oldName?nextName:item)]));
    setTrialCatalog(nextCatalog);setRoleTrialAssignments(nextAssignments);
    setTrialSites(renameKeys);setEligibilityWorkflow(renameKeys);setScreeningRecords(renameKeys);setActivatedVisits(renameKeys);setCrfGuidelines(renameKeys);setCrfReviewLists(renameKeys);
    const keys=Array.from({length:window.localStorage.length},(_,index)=>window.localStorage.key(index)).filter((key):key is string=>Boolean(key));
    const renameKey=(key:string)=>key.replaceAll(`/${oldName}/`,`/${nextName}/`).replace(new RegExp(`/${oldName.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}$`),`/${nextName}`);
    for(const key of keys){if(key===offlineQueueKey||key===offlineLastSyncKey)continue;const replacementKey=renameKey(key);if(replacementKey!==key){const value=window.localStorage.getItem(key);if(value!==null)window.localStorage.setItem(replacementKey,value);window.localStorage.removeItem(key)}}
    const renameAudit=[...(JSON.parse(window.localStorage.getItem(TRIAL_RENAME_AUDIT_KEY)||"[]") as {oldName:string;newName:string;actor?:string;at?:string;scope?:string[]}[]),{oldName,newName:nextName,actor:"ADMIN",at:new Date().toISOString(),scope:["EDC","PV","eTMF","IWRS","CTMS"]}];
    window.localStorage.setItem(TRIAL_RENAME_AUDIT_KEY,JSON.stringify(renameAudit));
    rawLocalStorage()?.setItem(TRIAL_RENAME_AUDIT_KEY,JSON.stringify(renameAudit));
    void saveGlobalTrialConfig({trials:nextCatalog,assignments:nextAssignments,audit:renameAudit},loginRole,loginPassword);
    // Demo CRC/CRA data lives behind a prefixed namespace that the shim hides.
    // Migrate those trial keys too, otherwise the renamed study opens empty.
    const raw=rawLocalStorage();
    if(raw){
      for(const key of Array.from({length:raw.length},(_,index)=>raw.key(index)).filter((key):key is string=>Boolean(key)&&key.startsWith(DEMO_SANDBOX_PREFIX))){
        const suffix=key.slice(DEMO_SANDBOX_PREFIX.length);
        if((DEMO_INHERITED_CONFIG_KEYS as readonly string[]).includes(suffix))continue;
        const nextSuffix=renameKey(suffix);
        if(nextSuffix===suffix)continue;
        const value=raw.getItem(key);
        if(value!==null)raw.setItem(`${DEMO_SANDBOX_PREFIX}${nextSuffix}`,value);
        raw.removeItem(key);
      }
    }
    window.dispatchEvent(new Event("wyx-ctms-pi-site-change"));
    window.dispatchEvent(new Event("wyx-ctms-visit-change"));
    setTrial(nextName);setRenamedTrialName(nextName);recordActivity({database:"CTMS",action:"Renamed trial",detail:`${oldName} → ${nextName}`});
    setTrialAdminMessage(`${oldName} renamed to ${nextName}. Linked database records and assignments were migrated.`);
    return true;
  };
  const openCtmsSection=(section:CtmsSection)=>{
    setSelectedEdc(null);setSelectedSop(null);setSelectedStudyDoc(null);
    setSelectedModuleItem(CTMS_PI_SITE_LABELS[section]);
  };
  const addActivatedSiteToTrial=(site:{code:string;name:string})=>{
    setTrialSites(current=>{
      const existing=current[trial]||[];
      if(existing.some(item=>item.code===site.code||item.name.trim().toLowerCase()===site.name.trim().toLowerCase()))return current;
      return {...current,[trial]:[...existing,{code:site.code,name:site.name,subjects:[]}]};
    });
  };
  const moduleName=active==="overview"?"WYX Unified Platform":`WYX ${modules.find(m=>m.id===active)?.label}`;
  const contextPvCase=pvContext?pvCases.find(item=>`${item.storageKey}/${item.recordId}`===pvContext.key):null;
  const pvDetailLabel=(key:string)=>key.replace(/([A-Z])/g," $1").replace(/^./,character=>character.toUpperCase()).replace("Sae","SAE").replace("Susar","SUSAR").replace("Pv","PV");
  const pvDetailValue=(value:unknown)=>Array.isArray(value)?value.join(", "):typeof value==="boolean"?(value?"Yes":"No"):String(value??"");
  const signIn=async(event:React.FormEvent)=>{
    event.preventDefault();
    if(signingIn)return;
    const tier=roleTier(loginRole);
    if(!tier){setLoginError("This account is not enabled for sign-in.");return}
    setSigningIn(true);
    let granted=false;
    let serverMessage="";
    try{
      const response=await fetch("/api/platform-access",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({role:loginRole,password:loginPassword}),cache:"no-store"});
      if(response.ok){const result=await response.json() as {ok?:boolean;tier?:AccessTier;reviewCode?:string};granted=Boolean(result.ok)&&result.tier===tier;if(granted&&result.reviewCode)rememberReviewCode(result.reviewCode)}
      else if(response.status===503){
        // The demo credential is public and works without the server so a sales
        // demonstration never breaks. The administrator credential never does.
        if(tier==="demo")granted=loginPassword===DEMO_PASSWORD;
        else serverMessage="The credential service is not configured on this server. Company sign-in is unavailable.";
      }
      else if(response.status===429){serverMessage="Too many sign-in attempts. Wait a few minutes and try again."}
    }catch{
      if(tier==="demo")granted=loginPassword===DEMO_PASSWORD;
      else serverMessage="The platform server is unreachable. Company administrator sign-in requires a connection to the WYX server.";
    }
    setSigningIn(false);
    if(!granted){setLoginError(serverMessage||(tier==="demo"?"Incorrect demonstration password. CRC and CRA accounts use the demonstration credential.":"Incorrect administrator password."));return}
    const assignedTrials=seesAllTrials(loginRole)?trialCatalog:(roleTrialAssignments[loginRole]||trialAssignments[loginRole]||[]);
    const firstAssignedTrial=assignedTrials[0];
    if(!firstAssignedTrial){setLoginError("No trial is assigned to this account.");return}
    setLoginError("");
    let nextApproverToken="";
    if(tier==="staff"&&(loginRole==="admin"||loginRole==="pm")){
      try{nextApproverToken=(await issueApproverToken(loginRole,loginPassword)).approverToken}catch{nextApproverToken=""}
    }
    setApproverToken(nextApproverToken);
    writePlatformSession({tier,role:loginRole,trial:firstAssignedTrial,startedAt:new Date().toISOString(),approverToken:nextApproverToken});
    if(tier==="demo")installDemoSandbox();
    // Reload so every module re-initialises inside the correct storage namespace.
    setAccessTier(tier);setTrial(firstAssignedTrial);setActive(tier==="demo"?"edc":"overview");setEdcSite("");setEdcSubject("");setEdcVisit("");setSelectedEdc(null);setAuthenticated(true);
    recordActivity({database:"Platform",action:"Signed in",detail:`Role: ${loginRole.toUpperCase()}`});
  };
  const applyWorkingAuth=(result:WorkingAuthResult)=>{
    setWorkingAccount(result.account);setWorkingSessionToken(result.sessionToken);
    setWorkingTrials(result.account.trials||[]);setWorkingSites(result.account.sites||[]);
    setLoginRole(result.account.role);setAccessTier("working");setLoginError("");
    setPasswordMessage("");setNewPassword("");setConfirmPassword("");
    if(result.mustChangePassword){setPendingPasswordChange(true);return}
    setPendingPasswordChange(false);
    const firstTrial=result.account.trials?.[0]||"WYX";
    writePlatformSession({tier:"working",role:result.account.role,trial:firstTrial,startedAt:new Date().toISOString(),accountId:result.account.id,sessionToken:result.sessionToken,accountTrials:result.account.trials,accountSites:result.account.sites});
    setTrial(firstTrial);setActive(result.account.role==="crc"||result.account.role==="cra"?"edc":"overview");setAuthenticated(true);
  };
  const workingSignIn=async(event:React.FormEvent)=>{
    event.preventDefault();setLoginError("");
    try{applyWorkingAuth(await loginWorkingAccess(workingEmail,workingPassword))}
    catch(error){setLoginError(error instanceof Error?error.message:"Working sign-in is unavailable.")}
  };
  const submitAccessRequest=async(event:React.FormEvent)=>{
    event.preventDefault();setRequestBusy(true);setRequestMessage("");
    try{
      const result=await requestWorkingAccess({name:requestName,email:workingEmail,role:requestRole,note:requestNote});
      setRequestMessage(result.emailSent?"Request sent to the WYX study team. An administrator or PM will review it.":"Request recorded. Email delivery is not configured on this server; contact support@wyxbionexus.com.");
      setRequestName("");setRequestNote("");
    }catch(error){setRequestMessage(error instanceof Error?error.message:"The request could not be sent.")}
    finally{setRequestBusy(false)}
  };
  const submitPasswordChange=async(event:React.FormEvent)=>{
    event.preventDefault();setPasswordMessage("");
    const policy=passwordPolicyError(newPassword,confirmPassword);
    if(policy){setPasswordMessage(policy);return}
    try{applyWorkingAuth(await changeWorkingPassword({sessionToken:workingSessionToken,newPassword}))}
    catch(error){setPasswordMessage(error instanceof Error?error.message:"The password could not be changed.")}
  };
  const loadSourceSyncStatus=async()=>{try{const response=await fetch("/api/source-sync",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"status",approverToken,sessionToken:workingSessionToken}),cache:"no-store"});if(!response.ok)return;const result=await response.json() as {head?:string;last?:string};setSourceSyncHead(result.head||"");setSourceSyncLast(result.last||"")}catch{/* status is informational */}};
  const forceSourceSync=async()=>{if(sourceSyncBusy)return;setSourceSyncBusy(true);setSourceSyncMessage("Syncing…");try{const response=await fetch("/api/source-sync",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"sync",approverToken,sessionToken:workingSessionToken}),cache:"no-store"});const result=await response.json() as {ok?:boolean;head?:string;last?:string;output?:string;error?:string};if(result.head)setSourceSyncHead(result.head);if(result.last)setSourceSyncLast(result.last);if(result.ok){setSourceSyncMessage(`Synced · HEAD ${result.head||"unknown"}`);recordActivity({database:"Platform",action:"Forced source sync",detail:`HEAD ${result.head||"unknown"}`})}else setSourceSyncMessage(`Sync failed · ${result.error||result.output||"server error"}`)}catch{setSourceSyncMessage("Sync failed · server unreachable")}finally{setSourceSyncBusy(false)}};
  useEffect(()=>{if(authenticated&&loginRole==="admin"&&active==="overview")void loadSourceSyncStatus()},[authenticated,loginRole,active,approverToken,workingSessionToken]);
  const signOut=()=>{clearPlatformSession();if(accessTier==="demo")clearDemoSandbox();setAuthenticated(false);setLoginPassword("");setAccessTier(null);setDemoArchiveNote("");setPendingPasswordChange(false);setWorkingAccount(null);setWorkingSessionToken("");goPlatformHome()};
  const archiveDemoWork=()=>{try{const file=downloadDemoArchive(loginRole);setDemoArchiveNote(`Saved ${file} — sandbox data from this browser only.`)}catch{setDemoArchiveNote("This browser blocked the archive download.")}};
  const loginStory=<section className="login-story"><div className="login-brand"><b>W</b><span>WYX<small>Unified Platform</small></span></div><a className="back-website" href={companyWebsiteUrl}>← Back to WYX Website</a><div><p className="app-eyebrow">Secure clinical workspace</p><h1>Connected work.<br/>Controlled access.</h1><p>Sign in to access your assigned trials and role-authorized clinical databases.</p></div><footer><span>United States environment</span><span>China environment</span><span>Offline continuity</span><span>Role-based access</span></footer></section>;
  if(pendingPasswordChange)return <main className="platform-login">{loginStory}<section className="login-panel"><form onSubmit={submitPasswordChange}><p className="app-eyebrow">First sign-in</p><h2>Set your password</h2><p>Signed in as <b>{workingAccount?.email||workingEmail}</b>. Choose a new password before entering the workspace. This step is required for every newly approved account.</p><label>New password<input type="password" value={newPassword} onChange={event=>setNewPassword(event.target.value)} autoComplete="new-password" required/></label><label>Confirm password<input type="password" value={confirmPassword} onChange={event=>setConfirmPassword(event.target.value)} autoComplete="new-password" required/></label><ul className="password-rules"><li>At least 8 characters</li><li>One lowercase and one uppercase letter</li><li>One number</li><li>One special character</li></ul><button type="submit">Save password and continue</button><span className="login-error" role="alert">{passwordMessage}</span></form></section></main>;
  if(!authenticated)return <main className="platform-login">{loginStory}<section className="login-panel"><div className="login-card"><p className="app-eyebrow">User access</p><h2>Sign in to WYX</h2><div className="login-tabs"><button type="button" className={loginMode==="demo"?"active":""} onClick={()=>{setLoginMode("demo");setLoginRole("crc");setLoginPassword("");setLoginError("")}}>Demo</button><button type="button" className={loginMode==="working"?"active":""} onClick={()=>{setLoginMode("working");setLoginError("")}}>Working</button><button type="button" className={loginMode==="staff"?"active":""} onClick={()=>{setLoginMode("staff");setLoginRole("admin");setLoginPassword("");setLoginError("")}}>Staff</button></div>
    {loginMode==="working"?<form onSubmit={workingSignIn}><p>Use the individual account issued to you after your study access request was approved.</p><label>Work email<input type="email" value={workingEmail} onChange={event=>setWorkingEmail(event.target.value)} autoComplete="username" required placeholder="name@company.com"/></label><label>Password<input type="password" value={workingPassword} onChange={event=>setWorkingPassword(event.target.value)} autoComplete="current-password" required placeholder="Enter your password"/></label><button type="submit">Secure sign in</button><span className="login-error" role="alert">{loginError}</span></form>:<form onSubmit={signIn}><p>{loginMode==="demo"?"CRC and CRA demonstration accounts share one credential. Demo changes stay in this browser only.":"WYX staff sign in with the company bootstrap credential. Administrators and PMs can approve working access requests."}</p><label>Account<select value={loginRole} onChange={event=>setLoginRole(event.target.value)}>{loginAccounts.filter(([id])=>loginMode==="demo"?id==="crc"||id==="cra":id!=="crc"&&id!=="cra").map(([id,label])=><option value={id} key={id}>{label}</option>)}</select></label><label>Password<input type="password" value={loginPassword} onChange={event=>setLoginPassword(event.target.value)} autoComplete="current-password" required placeholder="Enter password"/></label><button type="submit" disabled={signingIn}>{signingIn?"Verifying…":"Secure sign in"}</button><span className="login-error" role="alert">{loginError}</span></form>}
    {loginMode==="working"&&<div className="request-access"><button type="button" className="request-toggle" onClick={()=>setRequestOpen(open=>!open)}>{requestOpen?"− Hide request form":"+ Request access to a study"}</button>{requestOpen&&<form onSubmit={submitAccessRequest}><p>Send your name, work email and requested role to the WYX study team. An administrator or PM approves the study and site assignment.</p><label>Name<input value={requestName} onChange={event=>setRequestName(event.target.value)} required placeholder="Full name"/></label><label>Work email<input type="email" value={workingEmail} onChange={event=>setWorkingEmail(event.target.value)} required placeholder="name@company.com"/></label><label>Requested role<select value={requestRole} onChange={event=>setRequestRole(event.target.value)}>{loginAccounts.map(([id,label])=><option value={id} key={id}>{label}</option>)}</select></label><label>Message<textarea value={requestNote} onChange={event=>setRequestNote(event.target.value)} rows={3} placeholder="Study or site you are joining"/></label><button type="submit" disabled={requestBusy}>{requestBusy?"Sending…":"Send access request"}</button></form>}<span className="login-error" role="status">{requestMessage}</span></div>}
    {(shareCode||shareMeta?.published)&&<div className="review-login-banner"><b>Shared review workspace</b><span>{reviewReady?"This browser now holds the published workspace. ":"A published workspace is available. "}Sign in with any mode to restore the published workspace into this browser.</span>{shareMessage&&<small>{shareMessage}</small>}{shareCode&&!reviewReady&&!shareBusy&&<button type="button" className="review-load-button" onClick={()=>void restoreWorkspace(shareCode)}>Load published workspace</button>}</div>}
    <aside><b>Demo — CRC / CRA:</b> demo123<br/><b>Working:</b> individual credential issued after approval<br/><b>Staff — Admin / PM:</b> bootstrap credential issued to WYX staff<br/>Working accounts are assigned a role, studies and sites by an administrator or PM. The temporary password arrives by email and must be replaced at first sign-in. Demonstration sessions run in a browser-local sandbox and never reach the company workspace.</aside></div></section></main>;
  return <main className={`app-shell ${active==="etmf"||active==="edc"||Boolean(visibleDatabaseNavigation)?"etmf-shell":""} ${trial==="WYX"?"trial-wyx":""}`}>
    <input ref={protocolInputRef} className="hidden-file-input" type="file" accept="application/pdf" onChange={handleProtocolInput} />
    {pvContext&&contextPvCase&&<div className="pv-context-comment" style={{left:Math.min(pvContext.x,window.innerWidth-350),top:Math.min(pvContext.y,window.innerHeight-230)}} onClick={event=>event.stopPropagation()}><b>Comment or query · {contextPvCase.term}</b><small>{contextPvCase.subject} · AE #{contextPvCase.recordId} · {loginRole.toUpperCase()}</small><textarea autoFocus value={pvReviewDraft} onChange={event=>setPvReviewDraft(event.target.value)} placeholder="Enter review comment or query"/><div><button onClick={()=>setPvContext(null)}>Cancel</button><button className="submit-review" onClick={()=>addPvReviewComment(contextPvCase)}>Save Comment</button></div></div>}
    <aside className="app-side"><button className="app-brand app-home" onClick={active==="overview"?goPlatformHome:goModuleHome} aria-label={`${moduleName} home`}><b>W</b><span>WYX<small>{active==="overview"?"Unified Platform":modules.find(m=>m.id===active)?.label}</small></span></button><nav aria-label="Navigation pane"><div className="sop-tree trial-nav-tree"><p className="file-manager-title">{loginRole==="admin"?"TRIALS · RIGHT-CLICK TO RENAME":"TRIALS"}</p><button className="tree-row root-row" onClick={()=>setNavTrialsOpen(open=>!open)} aria-expanded={navTrialsOpen}><span className="tree-caret">{navTrialsOpen?"⌄":"›"}</span><span className={`tree-folder ${navTrialsOpen?"open":""}`} aria-hidden="true"/><span className="tree-name">All trials</span><span className="tree-count">({allowedTrials.length})</span></button>{navTrialsOpen&&<div className="tree-branch">{allowedTrials.length?allowedTrials.map(item=><button key={item} className={`tree-row trial-nav-row ${trial===item?"active":""}`} onClick={()=>selectTrialForNavigation(item)} onContextMenu={event=>{event.preventDefault();if(loginRole!=="admin")return;selectTrialForNavigation(item);setRenamedTrialName(item);setTrialMenuName(item);setTrialMenu({trial:item,x:event.clientX,y:event.clientY})}} title={loginRole==="admin"?`${item} — right-click to rename`:`Manage ${item}`}><span className="tree-form" aria-hidden="true">{item==="WYX"?"SYS":"TRL"}</span><span className="tree-name">{item}</span>{active==="ctms"&&canManagePiSite&&<span className="trial-nav-manage">{item==="WYX"?"Template":"PI/Site"}</span>}</button>):<p className="trial-nav-empty">No trial assigned.</p>}</div>}</div>{active==="etmf"&&<div className="sop-tree etmf-overview-tree"><button className={"tree-row overview-row "+(!selectedSop&&!selectedStudyDoc&&!selectedModuleItem?"active":"")} onClick={goModuleHome}><span className="tree-form" aria-hidden="true">OVW</span><span className="tree-name">Overview</span><span className="tree-count"/></button></div>}{active==="etmf"&&<EtmfTreeNav fs={etmfFs} canManage={canManageEtmf} onOpen={entry=>void openEtmfEntry(entry)} onNavigate={()=>setSelectedSop(null)} />}{active==="edc"&&<div className="sop-tree edc-tree">{(loginRole==="crc"||loginRole==="cra")?<><button className="tree-row root-row crc-folder-row" onClick={()=>setCrcNavOpen(open=>!open)} aria-expanded={crcNavOpen}><span className="tree-caret">{crcNavOpen?"⌄":"›"}</span><span className={`tree-folder ${crcNavOpen?"open":""}`} aria-hidden="true"/><span className="tree-name">{loginRole==="pm"?"PM workspace":loginRole==="cra"?"CRA workspace":"CRC workspace"}</span><span className="tree-count">({edcRoleInsights.length})</span></button>{crcNavOpen&&<div className="tree-branch crc-nav-branch"><button className={"tree-row overview-row "+(!selectedEdc&&!selectedModuleItem?"active":"")} onClick={goModuleHome}><span className="tree-form" aria-hidden="true">OVW</span><span className="tree-name">Overview</span><span className="tree-count"/></button>{edcRoleInsights.map(insight=><button key={insight} className={"tree-row module-row crc-nav-row "+(selectedModuleItem===insight?"active":"")} onClick={()=>openCrcInsight(insight)}><span className="tree-form" aria-hidden="true">{insight==="Queries"?"QRY":insight==="AE/SAE"?"SAE":insight==="Lab kits"?"LAB":insight==="SDV summary"?"SDV":insight==="Data entry & SDV"?"E/S":insight==="Data entry summary"?"ENT":"EDC"}</span><span className="tree-name">{EDC_INSIGHT_LABELS[insight]}</span><span className="tree-count"/></button>)}</div>}</>:<button className={"tree-row overview-row "+(!selectedEdc&&!selectedModuleItem?"active":"")} onClick={goModuleHome}><span className="tree-form" aria-hidden="true">OVW</span><span className="tree-name">Overview</span><span className="tree-count"/></button>}<button className="new-subject-nav" onClick={createNewSubject} disabled={loginRole!=="crc"&&loginRole!=="admin"}>+ NEW Subject</button><p className="file-manager-title">EDC SITES &amp; SUBJECTS</p><button className="tree-row root-row" onClick={()=>setEdcOpen(open=>!open)} aria-expanded={edcOpen}><span className="tree-caret">{edcOpen?"⌄":"›"}</span><span className={`tree-folder ${edcOpen?"open":""}`} aria-hidden="true"/><span className="tree-name">Sites</span><span className="tree-count">({edcSites.reduce((total,site)=>total+site.subjects.length,0)} subjects)</span></button>{edcOpen&&<div className="tree-branch">{edcSites.map(site=><section key={site.code}><button className={`tree-row folder-row ${edcSite===site.code?"active":""}`} title={site.name} onClick={()=>{setEdcSite(current=>current===site.code?"":site.code);setEdcSubject("");setEdcVisit("");setSelectedEdc(null)}} aria-expanded={edcSite===site.code}><span className="tree-caret">{edcSite===site.code?"⌄":"›"}</span><span className={`tree-folder ${edcSite===site.code?"open":""}`} aria-hidden="true"/><span className="tree-name">{site.code}</span><span className="tree-count">({site.subjects.length})</span></button>{edcSite===site.code&&<div className="tree-branch subject-branch">{site.subjects.map(subject=><section key={subject.id}><button className={`tree-row subject-row ${edcSubject===subject.id?"active":""}`} onClick={()=>{setEdcSubject(current=>current===subject.id?"":subject.id);setEdcVisit("");setSelectedEdc(null)}} aria-expanded={edcSubject===subject.id}><span className="tree-caret">{edcSubject===subject.id?"⌄":"›"}</span><span className="tree-subject" aria-hidden="true"/><span className="tree-name">{displaySubjectId(subject.id,trial)}</span></button>{edcSubject===subject.id&&<div className="tree-branch visit-branch">{visibleVisitsFor(subject).map(visit=><section key={visit.name}><button className={`tree-row visit-row ${edcVisit===visit.name?"active":""}`} onClick={()=>{setEdcVisit(current=>current===visit.name?"":visit.name);setSelectedEdc(null)}} aria-expanded={edcVisit===visit.name}><span className="tree-caret">{edcVisit===visit.name?"⌄":"›"}</span><span className={`tree-folder ${edcVisit===visit.name?"open":""}`} aria-hidden="true"/><span className="tree-name">{visit.name}</span><span className="tree-count">({visit.forms.length})</span></button>{edcVisit===visit.name&&<div className="sop-file-tree edc-form-tree">{visit.forms.map(form=><button className={`tree-row file-row ${selectedEdc?.form===form?"active":""}`} key={form} onClick={()=>setSelectedEdc({site:site.code,subject:subject.id,visit:visit.name,form})}><span className="tree-form" aria-hidden="true">CRF</span><span className="tree-name">{form}</span></button>)}</div>}</section>)}</div>}</section>)}</div>}</section>)}</div>}</div>}{active==="etmf"&&etmfStudyTree&&etmfStudyTree.total>0&&<div className="sop-tree study-docs-tree"><p className="file-manager-title">STUDY DOCUMENTS</p><button className="tree-row root-row" onClick={()=>setEtmfStudyOpen(open=>!open)} aria-expanded={etmfStudyOpen}><span className="tree-caret">{etmfStudyOpen?"⌄":"›"}</span><span className={`tree-folder ${etmfStudyOpen?"open":""}`} aria-hidden="true"/><span className="tree-name">{etmfStudyTree.studyCode}</span><span className="tree-count">({etmfStudyTree.total})</span></button>{etmfStudyOpen&&<div className="tree-branch">{etmfStudyTree.sites.map(site=>{const siteKey=`${etmfStudyTree.studyCode}/${site.siteNumber}`;const siteOpen=Boolean(etmfSiteOpen[siteKey]);return <section key={siteKey}><button className="tree-row folder-row" onClick={()=>setEtmfSiteOpen(current=>({...current,[siteKey]:!current[siteKey]}))} aria-expanded={siteOpen}><span className="tree-caret">{siteOpen?"⌄":"›"}</span><span className={`tree-folder ${siteOpen?"open":""}`} aria-hidden="true"/><span className="tree-name">{site.siteNumber}</span><span className="tree-count">({site.subjects.reduce((total,subject)=>total+subject.docs.length,0)})</span></button>{siteOpen&&<div className="tree-branch">{site.subjects.map(subject=>{const subjectKey=`${siteKey}/${subject.subjectNumber}`;const subjectOpen=Boolean(etmfSubjectOpen[subjectKey]);return <section key={subjectKey}><button className="tree-row folder-row" onClick={()=>setEtmfSubjectOpen(current=>({...current,[subjectKey]:!current[subjectKey]}))} aria-expanded={subjectOpen}><span className="tree-caret">{subjectOpen?"⌄":"›"}</span><span className={`tree-folder ${subjectOpen?"open":""}`} aria-hidden="true"/><span className="tree-name">{subject.subjectNumber}</span><span className="tree-count">({subject.docs.length})</span></button>{subjectOpen&&<div className="sop-file-tree">{subject.docs.map(doc=><button className={`tree-row file-row ${selectedStudyDoc?.id===doc.id?"active":""}`} title={`${doc.originalName} · filed ${new Date(doc.filedAt).toLocaleString()}`} key={doc.id} onClick={()=>setSelectedStudyDoc(doc)}><span className="tree-pdf" aria-hidden="true">PDF</span><span className="tree-name">{doc.name}</span></button>)}</div>}</section>})}</div>}</section>})}</div>}</div>}{visibleDatabaseNavigation&&<div className="sop-tree module-tree"><p className="file-manager-title">{active.toUpperCase()} STUDY NAVIGATION</p><button className="tree-row root-row active"><span className="tree-caret">⌄</span><span className="tree-folder open" aria-hidden="true"/><span className="tree-name">{trial}</span><span className="tree-count">({visibleDatabaseNavigation.length+1})</span></button><div className="tree-branch"><button className={"tree-row module-row overview-row "+(!selectedModuleItem?"active":"")} onClick={()=>{setSelectedModuleItem("");setActiveFunctionTab("Overview")}}><span className="tree-form" aria-hidden="true">OVW</span><span className="tree-name">Overview</span><span className="tree-count"/></button>{visibleDatabaseNavigation.map(item=><button key={item.label} className={"tree-row module-row "+(selectedModuleItem===item.label?"active":"")} onClick={()=>{setSelectedModuleItem(item.label);setActiveFunctionTab(item.label)}}><span className="tree-form" aria-hidden="true">{active.toUpperCase().slice(0,3)}</span><span className="tree-name">{item.label}</span><span className="tree-count">{item.label==="Study Safety Case Log"?"("+pvCases.length+")":item.count}</span></button>)}</div></div>}</nav></aside>{trialMenu&&<div className="trial-context-menu" role="menu" style={{left:Math.min(trialMenu.x,window.innerWidth-300),top:Math.min(trialMenu.y,window.innerHeight-210)}} onClick={event=>event.stopPropagation()} onContextMenu={event=>event.preventDefault()}><div className="trial-context-title">Rename trial</div><div className="trial-context-target">{trialMenu.trial}</div><label>New trial name<input autoFocus value={trialMenuName} onChange={event=>setTrialMenuName(event.target.value)} onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();if(renameTrial(trialMenu.trial,trialMenuName))setTrialMenu(null)}else if(event.key==="Escape"){event.preventDefault();setTrialMenu(null)}}} disabled={trialMenu.trial==="WYX"} placeholder="Example: WYX-401"/></label><div className="trial-context-actions"><button onClick={()=>setTrialMenu(null)}>Cancel</button><button className="primary" disabled={trialMenu.trial==="WYX"} onClick={()=>{if(renameTrial(trialMenu.trial,trialMenuName))setTrialMenu(null)}}>Rename across all databases</button></div>{trialMenu.trial==="WYX"&&<small>WYX is the protected system template.</small>}{trialAdminMessage&&<small className="trial-context-message">{trialAdminMessage}</small>}</div>}
    <section className="app-main"><header className="app-top"><button className="module-home" onClick={active==="overview"?goPlatformHome:goModuleHome} aria-label={`${moduleName} home`}><p>{active==="overview"?"Platform home":"Database home"}</p><b>{moduleName}</b></button><div className="top-tools"><button className={`sync-status ${!serverAvailable?"offline":syncQueue.length?"pending":"synced"}`} onClick={()=>void synchronizeOfflineChanges()} title={lastSyncAt?`Last synchronized ${new Date(lastSyncAt).toLocaleString()}`:"Check synchronization"}><i/>{syncing?"Syncing":!serverAvailable?`Offline · ${syncQueue.length} pending`:syncQueue.length?`${syncQueue.length} pending`:"Synced"}</button><label>Trial<select value={trial} onChange={e=>setTrial(e.target.value)}>{allowedTrials.map(item=><option key={item}>{item}</option>)}</select></label><label>Database<select value={active==="overview"?"":active} onChange={e=>selectDatabase(e.target.value)}>{accessTier!=="demo"&&<option value="">Select database</option>}{modules.filter(m=>moduleAllowed(m.id)).map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select></label><a className="website-link" href={companyWebsiteUrl}>WYX Website</a><span className="avatar" title={loginAccounts.find(([id])=>id===loginRole)?.[1]||loginRole}>{roleAvatarLabel(loginRole)}</span><button className="sign-out" onClick={signOut}>Sign out</button></div></header>
      <nav className="module-tabbar" aria-label={loginRole==="admin"&&accessTier!=="demo"?"Database functions":"Modules"}>
        {loginRole==="admin"&&accessTier!=="demo"?(
          (adminFunctionTabs[active]||[{label:"Overview"}]).map(item=>{
            const isOverview=item.label==="Overview";
            const isActive=isOverview?!selectedModuleItem:(selectedModuleItem===item.label||activeFunctionTab===item.label);
            return <button key={item.label} className={`module-tab function-tab ${isActive?"active":""}`} aria-current={isActive?"page":undefined} onClick={()=>{
              setActiveFunctionTab(item.label);
              if(isOverview){goModuleHome();return}
              if((databaseNavigation[active]||[]).some(entry=>entry.label===item.label)||(adminFunctionScopes[active]||{})[item.label]||item.label==="Trial Management")setSelectedModuleItem(item.label);
            }}>{item.label}</button>
          })
        ):(
          <>
            {accessTier!=="demo"&&<button className={`module-tab home ${active==="overview"?"active":""}`} onClick={goPlatformHome} aria-current={active==="overview"?"page":undefined}>Overview</button>}
            {modules.filter(module=>moduleAllowed(module.id)).map(module=><button key={module.id} className={`module-tab ${active===module.id?"active":""}`} onClick={()=>selectDatabase(module.id)} aria-current={active===module.id?"page":undefined}><span className="module-dot" style={{background:module.color}}/>{module.label}</button>)}
          </>
        )}
      </nav>
      {(!serverAvailable||syncQueue.length>0)&&<div className={`offline-sync-banner ${serverAvailable?"pending":"offline"}`}><b>{serverAvailable?"Local changes awaiting synchronization":"Server temporarily unavailable — offline working enabled"}</b><span>{syncQueue.length} change package{syncQueue.length===1?"":"s"} retained on this device. Automatic synchronization will resume when the server is available. Conflicts are held for review and never silently overwritten.</span></div>}
      {accessTier==="demo"&&<div className="demo-sandbox-banner"><b>Demonstration sandbox · {loginRole.toUpperCase()}</b><span>Everything you change stays in this browser. {loginRole==="cra"?"CRA can manage the PI database, site database and SIV activation in CTMS.":"Your workspace is limited to EDC, the EDC query tree, PV, IWRS and Training."} eTMF and the Activity Log, plus trial creation, protocol upload and CTMS lifecycle changes, require the company administrator credential.</span><div><button onClick={archiveDemoWork}>Save demo archive</button><button onClick={signOut}>Exit demo</button></div>{demoArchiveNote&&<small>{demoArchiveNote}</small>}</div>}
      <div className={`workspace ${(active==="etmf"&&selectedSop)||(active==="etmf"&&selectedStudyDoc)||(active==="edc"&&selectedEdc)||selectedModuleItem?"document-mode":""}`}>{edcRoleOverview&&<CrcEdcOverview trial={trial} role={loginRole} sites={edcRoleSites} support={edcRoleSupport.data} supportLoading={edcRoleSupport.loading} supportError={edcRoleSupport.error} onOpen={openCrcInsight}/>}{active==="etmf"&&selectedSop&&<article className="document-only"><section className="sop-reader"><header><div><p>Reading in eTMF{!canManageEtmf&&" · read-only review"}</p><h3>{selectedSop.label}</h3></div><div className="sop-reader-actions"><button onClick={()=>setSelectedSop(null)}>Close</button>{canManageEtmf&&<button onClick={()=>{if(selectedSop.entryId){recordActivity({database:"eTMF",action:"Downloaded document",detail:selectedSop.label});void etmfFs.download(selectedSop.entryId)}}}>Download</button>}<a href={selectedSop.url} target="_blank" rel="noreferrer">Open full screen</a></div></header>{selectedSop.mime&&!selectedSop.mime.includes("pdf")&&!selectedSop.mime.startsWith("image/")?<div className="study-doc-metadata"><p><b>Document</b><span>{selectedSop.file}</span></p><p><b>Type</b><span>{selectedSop.mime}</span></p><p className="study-doc-note">This file type cannot be previewed in the browser. Use Open full screen or Download to read it.</p></div>:<iframe title={selectedSop.label} src={`${selectedSop.url}#view=FitH`} />}</section></article>}{active==="edc"&&selectedEdc&&<article className="document-only edc-workpage"><header><div><p>{selectedEdc.site} / {selectedEdc.subject} / {selectedEdc.visit}</p><h1>{selectedEdc.form}</h1></div><div><button>Save draft</button><button className="new-action">Submit</button></div></header><section className="edc-subject-strip"><span><small>Subject</small><b>{selectedEdc.subject}</b></span><span><small>Site</small><b>{selectedEdc.site}</b></span><span><small>Visit group</small><b>{selectedEdc.visit}</b></span><span><small>Form status</small><b>In progress</b></span></section><section className="edc-form"><div className="card-head"><h2>Case Report Form</h2><span>Role-based · Audit tracked</span></div>{edcFieldsFor(selectedEdc.visit).map((field,index)=><label key={field}><span><b>{index+1}. {field}</b><small>Required field</small></span>{field.includes("Complete")||field.includes("Review")?<select defaultValue=""><option value="" disabled>Select</option><option>Yes</option><option>No</option><option>Not applicable</option></select>:<input placeholder={`Enter ${field.toLowerCase()}`} />}</label>)}<footer><button>+ Add comment</button><button>Open query</button><span>Last saved just now</span></footer></section></article>}{active==="ctms"&&canManagePiSite&&selectedModuleItem===CTMS_PI_SITE_LABELS.activation?<CtmsSitePiManager trial={trial} mode="activation" loginRole={loginRole} onClose={()=>setSelectedModuleItem("")} onActivated={addActivatedSiteToTrial}/>:active==="ctms"&&canManagePiSite&&selectedModuleItem===CTMS_PI_SITE_LABELS.pi?<CtmsSitePiManager trial={trial} mode="pi" loginRole={loginRole} onClose={()=>setSelectedModuleItem("")}/>:active==="ctms"&&canManagePiSite&&selectedModuleItem===CTMS_PI_SITE_LABELS.site?<CtmsSitePiManager trial={trial} mode="site" loginRole={loginRole} onClose={()=>setSelectedModuleItem("")}/>:active==="ctms"&&canManagePiSite&&selectedModuleItem===CTMS_PI_SITE_LABELS.visits?<CtmsSitePiManager trial={trial} mode="visits" loginRole={loginRole} onClose={()=>setSelectedModuleItem("")}/>:active==="ctms"&&selectedModuleItem==="Oncology Efficacy"?<article className="document-only efficacy-workpage"><EfficacyPanel role={loginRole} approverToken={approverToken} sessionToken={workingSessionToken}/></article>:edcRoleDetail?<CrcInsightDetail insight={edcRoleDetail} trial={trial} role={loginRole} sites={edcRoleSites} support={edcRoleSupport.data} supportLoading={edcRoleSupport.loading} supportError={edcRoleSupport.error} onBack={goModuleHome} approverToken={approverToken} sessionToken={workingSessionToken}/>:queriesFunctionActive?<article className="document-only query-workpage"><div className="query-workpage-head"><div><p className="app-eyebrow">EDC · Data queries</p><h1>Queries</h1><p>{trial} · {loginRole==="crc"?"Site level":"Study level"}</p></div><button onClick={()=>{setSelectedModuleItem("");setActiveFunctionTab("Overview")}}>← Back to EDC overview</button></div><QueryTree trial={trial} role={loginRole} sites={edcSites} preScoped onOpenItem={openQueryItem}/></article>:functionWorkspaceReady&&<article className="document-only module-workpage"><header><div><p>{trial} · {selectedFunctionScope}</p><h1>{selectedModuleItem}</h1></div><div><button>Export</button><button className="new-action">+ New Record</button></div></header>{active==="pv"&&selectedModuleItem==="Study Safety Case Log"?<section className="study-log"><div className="study-log-head"><b>Subject</b><b>Safety Event</b><b>Grade</b><b>Classification</b><b>PV Status</b></div>{pvCases.length===0?<p>No saved SAE or SUSAR cases have synchronized from EDC for this trial.</p>:pvCases.map(item=>{const caseKey=`${item.storageKey}/${item.recordId}`;const opened=selectedPvCase===caseKey;return <div className={`pv-case-record ${opened?"selected":""}`} key={caseKey}><button className="pv-case-row" onClick={()=>{setSelectedPvCase(opened?"":caseKey);setPvReviewDraft("")}} onContextMenu={event=>{event.preventDefault();event.stopPropagation();setSelectedPvCase(caseKey);setPvReviewDraft("");setPvContext({key:caseKey,x:event.clientX,y:event.clientY})}}><span>{item.subject}</span><span><b>{item.term}</b><small>{item.status} · {item.expectedness}</small></span><span>Grade {item.grade}</span><span>{item.serious==="Yes"?"SAE":"AE"} · SUSAR {item.susar}</span><span>{item.sync}<small>{item.comments.length} review comments · {opened?"Close":"Review"} · right-click to comment</small></span></button>{opened&&<section className="pv-case-review"><div className="pv-case-details"><p><b>Subject</b><span>{item.subject}</span></p><p><b>AE / SAE Term</b><span>{item.term}</span></p><p><b>CTCAE Grade</b><span>{item.grade}</span></p><p><b>Status</b><span>{item.status}</span></p><p><b>Onset</b><span>{item.onset||"—"}</span></p><p><b>Relationship</b><span>{item.relationship||"—"}</span></p><p><b>Action</b><span>{item.action||"—"}</span></p><p><b>Outcome</b><span>{item.outcome||"—"}</span></p><p><b>Clinical Comments</b><span>{item.clinicalComment||"—"}</span></p>{Object.entries(item.details).filter(([key,value])=>key!=="pvSyncStatus"&&value!==""&&value!==null&&value!==undefined&&(!Array.isArray(value)||value.length>0)).map(([key,value])=><p key={key}><b>{pvDetailLabel(key)}</b><span>{pvDetailValue(value)}</span></p>)}</div><div className="pv-review-thread"><h3>Review Comments and Queries</h3>{item.comments.length===0?<p>No review comments yet.</p>:item.comments.map((comment,index)=><p key={`${caseKey}-${index}`}>{comment}</p>)}<div><input value={pvReviewDraft} onChange={event=>setPvReviewDraft(event.target.value)} placeholder="Write a PV review comment or query"/><button onClick={()=>addPvReviewComment(item)}>Add Comment</button></div></div></section>}</div>})}</section>:<section className="module-register"><div className="card-head"><div><h2>{selectedModuleItem}</h2><p>Trial-controlled {(selectedFunctionScope||"study").toLowerCase()} workspace for {trial}.</p></div><span>Role-based · Audit tracked</span></div><div className="integrity-actions">{["Open Records","Pending Review","Create Record","Run Reconciliation","Export Controlled Report","View Audit Trail"].map(action=><button key={action}><b>{action}</b><small>{active.toUpperCase()} · {trial}</small></button>)}</div></section>}</article>}{active==="etmf"&&selectedStudyDoc&&<article className="document-only"><section className="sop-reader study-doc-reader"><header><div><p>Filed at subject level · {selectedStudyDoc.studyCode} / {selectedStudyDoc.siteNumber} / {selectedStudyDoc.subjectNumber}</p><h3>{selectedStudyDoc.name}</h3></div><div className="sop-reader-actions"><button onClick={()=>setSelectedStudyDoc(null)}>Back to eTMF</button></div></header>{selectedStudyDoc.dataUrl?<iframe title={selectedStudyDoc.name} src={selectedStudyDoc.dataUrl}/>:<div className="study-doc-metadata"><p><b>Original file</b><span>{selectedStudyDoc.originalName}</span></p><p><b>Subject</b><span>{selectedStudyDoc.subjectId}</span></p><p><b>Filed from</b><span>{selectedStudyDoc.visit} · {selectedStudyDoc.form}</span></p><p><b>Filed by</b><span>{selectedStudyDoc.filedBy} · {new Date(selectedStudyDoc.filedAt).toLocaleString()}</span></p><p className="study-doc-note">This document exceeded the in-session preview size. The retained original is available from the EDC visit source upload.</p></div>}</section></article>}{!edcRoleOverview&&active!=="activity"&&active!=="email"&&<div className="workspace-head"><div><p className="app-eyebrow">Live study workspace</p><h1>{view.title}</h1><p>{trial==="WYX"?"WYX system-level workspace":view.subtitle}</p></div><div className="head-actions"><button>Export</button><button className="new-action">+ New action</button></div></div>}
        {active==="edc"&&selectedEdc&&<EnhancedEdcCrf selected={selectedEdc} trial={trial} role={loginRole} initialWorkflow={eligibilityWorkflow[workflowKey(selectedEdc.subject)]||"Draft"} onWorkflowChange={next=>setEligibilityWorkflow(current=>({...current,[workflowKey(selectedEdc.subject)]:next}))} onEligibilityApproved={()=>approveSubjectEligibility(selectedEdc.subject)} screeningRecord={screeningRecords[workflowKey(selectedEdc.subject)]} onScreeningSave={record=>setScreeningRecords(current=>({...current,[workflowKey(selectedEdc.subject)]:record}))} availableVisits={availableVisitNames} onOpenVisit={openSubjectVisit} onCreateUnscheduled={createUnscheduledVisit} onDiscontinue={discontinueSubject} onOpenEtmf={moduleAllowed("etmf")?()=>setActive("etmf"):undefined}/>}
        {(active==="edc"||active==="overview")&&!selectedEdc&&!edcRoleLegacyHidden&&crfGuidelines[trial]&&<article className="activity-card crf-guideline-card"><div className="card-head"><div><p className="app-eyebrow">Posted trial resource</p><h2>{trial} CRF Completion Guideline</h2><p>Generated {new Date(crfGuidelines[trial].generatedAt).toLocaleString()} · {crfGuidelines[trial].formCount} CRFs · {crfGuidelines[trial].visitCount} visit groups</p></div><span>Controlled guideline</span></div><div className="guideline-sections">{crfGuidelines[trial].sections.map((section,index)=><section key={section.title}><b>{index+1}. {section.title}</b><p>{section.content}</p></section>)}</div></article>}
        {active==="edc"&&!selectedEdc&&loginRole==="admin"&&<article className="activity-card visit-pdf-controls"><div className="card-head"><div><p className="app-eyebrow">Administrator only</p><h2>Visit PDF Extraction &amp; eTMF Filing Controls</h2><p>Switch the visit-PDF extraction and subject-level eTMF filing function on or off for {trial}, and assign it to the permitted roles and sites.</p></div><span className={visitPdfSettings.enabled?"visit-pdf-on":"visit-pdf-off"}>{visitPdfSettings.enabled?"Function ON":"Function OFF"}</span></div><div className="visit-pdf-grid"><section><h3>Function switch</h3><div className="state-actions"><button className={visitPdfSettings.enabled?"primary-control":""} onClick={()=>toggleVisitPdf({enabled:true})}>On</button><button className={!visitPdfSettings.enabled?"primary-control":""} onClick={()=>toggleVisitPdf({enabled:false})}>Off</button></div></section><section><h3>Assigned roles</h3>{[["crc","Site CRC"],["cra","Site CRA"]].map(([id,label])=><label key={id}><input type="checkbox" checked={visitPdfSettings.roles.includes(id)} onChange={()=>toggleVisitPdfRole(id)}/>{label}</label>)}</section><section><h3>Assigned sites</h3><label><input type="checkbox" checked={visitPdfSettings.sites.length===0} onChange={()=>toggleVisitPdf({sites:[]})}/><b>All sites</b></label>{edcSites.map(site=><label key={site.code}><input type="checkbox" checked={visitPdfSettings.sites.includes(site.code)} onChange={()=>toggleVisitPdfSite(site.code)}/>{site.code}</label>)}</section></div><p className="trial-admin-message">{visitPdfMessage||`Current: ${visitPdfSettings.enabled?"enabled":"disabled"} · ${visitPdfSettings.roles.length?visitPdfSettings.roles.map(item=>item.toUpperCase()).join(", "):"no role assigned"}${visitPdfSettings.sites.length?` · sites ${visitPdfSettings.sites.join(", ")}`:" · all sites"}`}</p><p className="visit-pdf-note">When enabled and assigned, the site CRC or CRA uploads the visit PDF in the EDC lab or vital-signs form: the reported values are extracted into the corresponding fields of that visit and the document is filed to eTMF automatically at subject level, named study code + site number + subject number, creating the study, site, and subject folders on first filing.</p></article>}
        {active==="edc"&&!selectedEdc&&loginRole==="admin"&&<article className="activity-card crf-launch-controls"><div className="card-head"><div><h2>Administrator · CRF Launch Controls</h2><p>Generate controlled trial artifacts before launch and post the approved completion guideline to the trial home page.</p></div><span>Administrator only</span></div><div><button onClick={generateCrfGuideline}><b>Generate CRF Completion Guideline</b><small>Post or replace the guideline on the {trial} front page</small></button><button onClick={generateCrfReviewList}><b>Generate Pre-launch CRF Completion List</b><small>Create every CRF/function item for cross-functional review and comments</small></button></div></article>}
        {active==="edc"&&!selectedEdc&&!edcRoleLegacyHidden&&(crfReviewLists[trial]?.length||0)>0&&<article className="activity-card crf-review-list"><div className="card-head"><div><h2>{trial} Pre-launch CRF Completion Review</h2><p>All assigned functions review and comment before trial launch. Administrator controls readiness status.</p></div><span>{crfReviewLists[trial].filter(item=>item.status==="Ready").length} / {crfReviewLists[trial].length} ready</span></div><div className="crf-review-table"><div className="crf-review-head"><b>ID</b><b>Clinical function / CRF</b><b>Status</b><b>Review comments</b></div>{crfReviewLists[trial].map(item=>{const key=`${trial}/${item.id}`;return <section key={item.id}><div><b>{item.id}</b><span><strong>{item.clinicalFunction}</strong><small>{item.visit} · {item.form}</small></span>{loginRole==="admin"?<select value={item.status} onChange={event=>setCrfReviewStatus(item.id,event.target.value as CrfReviewItem["status"])}><option>Pending Review</option><option>In Review</option><option>Ready</option></select>:<em>{item.status}</em>}<span className="crf-review-comment"><span>{item.comments.map((comment,index)=><small key={`${item.id}-${index}`}>{comment}</small>)}</span><span><input value={crfReviewDrafts[key]||""} onChange={event=>setCrfReviewDrafts(current=>({...current,[key]:event.target.value}))} placeholder="Review comment or query"/><button onClick={()=>addCrfReviewComment(item.id)}>Add</button></span></span></div></section>})}</div></article>}
        {(active==="overview"||(active==="edc"&&!selectedEdc&&!queriesFunctionActive))&&!edcRoleLegacyHidden&&<QuerySummaryCard trial={trial} role={loginRole} sites={edcSites} preScoped onOpen={openEdcQueries}/>}
        {(active==="overview"||(active==="edc"&&!selectedEdc))&&!edcRoleLegacyHidden&&<ComplianceControlCenter trial={trial} role={loginRole}/>}
        {(active!=="activity"&&active!=="email"&&active!=="queries")&&!edcRoleLegacyHidden&&<div className="metric-grid">{view.metrics.map((m,i)=><article key={m[0]}><span>0{i+1}</span><strong>{m[0]}</strong><p>{m[1]}</p></article>)}</div>}
        {active==="edc"&&!edcRoleLegacyHidden&&<><article className="activity-card integrity-panel"><div className="card-head"><h2>New-subject eligibility gate</h2><span>CRC → Medical Monitor → Eligible</span></div><p>CRC must complete demographics and answer Yes or No for every protocol inclusion and exclusion item. The Medical Monitor may review, comment, query, check all confirmation boxes, and approve. Only then are the complete clinical logs and all SoA visits activated.</p></article><article className="activity-card integrity-panel"><div className="card-head"><h2>Eligible-subject clinical logs</h2><span>Oncology forms activate by study configuration</span></div><div className="integrity-actions">{[["mh","Medical History & Previous Treatment"],["medication","Current Ongoing Treatment"],["baseline","Current Condition with AE Grade"],["ae","AE Log"],["sae","SAE / SUSAE details"],["oncology","Previous Oncology Treatment"],["tumor","Tumor Assessment"],["soa","Protocol SoA Visits"]].map(([id,label])=><button key={id} onClick={()=>{recordActivity({database:"EDC",action:`Added ${label}`});setRecords(r=>({...r,[id]:(r[id]||0)+1}))}}><b>+ Add new {label}</b><small>{records[id]||0} records added</small></button>)}</div><p>Checking Serious in the AE form opens the SAE/SUSAE fields. Only SAE and SUSAE records synchronize to PV; ordinary AEs remain in EDC.</p></article></>}
        {active==="ctms"&&loginRole==="admin"&&<article className="activity-card trial-administration"><div className="card-head"><div><p className="app-eyebrow">Administrator only</p><h2>Trial Lifecycle Management</h2><p>Select a trial from the navigation pane or the header dropdown, then rename an ongoing trial here. The shared identity is synchronized across EDC, PV, eTMF, IWRS, and CTMS.</p></div><span>{trialCatalog.length} trials</span></div><div className="trial-admin-grid"><section><h3>Add Trial</h3><label>New trial name<input value={newTrialName} onChange={event=>setNewTrialName(event.target.value)} placeholder="Example: WYX-401"/></label><button onClick={createTrial}>Create and synchronize trial</button></section><section><h3>Rename Ongoing Trial</h3><label>Selected trial<select value={trial} onChange={event=>setTrial(event.target.value)}>{trialCatalog.map(item=><option key={item}>{item}</option>)}</select></label><label>New trial name<input value={renamedTrialName} onChange={event=>setRenamedTrialName(event.target.value)} disabled={trial==="WYX"}/></label><button onClick={()=>renameTrial()} disabled={trial==="WYX"}>Rename across all databases</button>{trial==="WYX"&&<small>WYX is the protected system template.</small>}</section></div>
        <section className="protocol-trial"><h3>Create Trial from Protocol Upload</h3><p>Upload the approved protocol PDF. The trial is registered once in CTMS and its EDC study is generated from the WYX general template — {generalTemplateSummary().visitGroups} visit groups and {generalTemplateSummary().crfCount} CRFs are copied into the new trial protocol visit library, ready for pre-launch cross-functional review.</p><div className="protocol-upload-row"><button onClick={()=>protocolInputRef.current?.click()} disabled={protocolBusy}>{protocolBusy?"Reading protocol…":"Upload protocol PDF"}</button>{protocolMeta&&<span className="protocol-file">{protocolMeta.fileName} · {formatFileSize(protocolMeta.fileSize)}</span>}{!protocolMeta&&!protocolBusy&&<span className="protocol-file muted">No protocol loaded</span>}</div>{protocolMeta&&<dl className="protocol-meta">{[["Protocol number",protocolMeta.protocolNumber],["Title",protocolMeta.title],["Phase",protocolMeta.phase],["Version",protocolMeta.version],["Version date",protocolMeta.versionDate],["Sponsor",protocolMeta.sponsor],["Indication",protocolMeta.indication]].filter(([,value])=>Boolean(value)).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}{protocolMeta.visitTerms.length>0&&<div className="protocol-visits"><dt>Visit terms detected</dt><dd>{protocolMeta.visitTerms.slice(0,12).join(" · ")}{protocolMeta.visitTerms.length>12?" · +"+(protocolMeta.visitTerms.length-12)+" more":""}</dd></div>}</dl>}<label>New trial name<input value={protocolTrialName} onChange={event=>setProtocolTrialName(event.target.value)} placeholder="Example: WYX-401"/></label><button className="protocol-generate" onClick={createTrialFromProtocol} disabled={!protocolMeta||protocolBusy}>Generate EDC trial from general template</button><small>The general template is the controlled baseline. Visit terms detected in the protocol are listed for confirmation only and are never injected automatically.</small>{protocolRegistry.length>0&&<div className="protocol-registry"><h4>Protocol uploads · {protocolRegistry.length}</h4><div className="protocol-registry-table"><div className="protocol-registry-head"><b>Trial</b><b>Protocol</b><b>Version</b><b>Uploaded</b><b>Template applied</b></div>{protocolRegistry.slice().reverse().map(item=><div key={item.id}><b>{item.trial}</b><span>{item.protocolNumber||"—"}{item.title?" · "+item.title.slice(0,70):""}</span><span>{item.version||"—"}{item.versionDate?" · "+item.versionDate:""}</span><span>{new Date(item.uploadedAt).toLocaleString()} · {item.uploadedBy}</span><span>{item.template.visitGroups} visit groups · {item.template.crfCount} CRFs</span></div>)}</div></div>}</section>
        {trialAdminMessage&&<p className="trial-admin-message">{trialAdminMessage}</p>}<div className="database-sync-scope">{modules.filter(module=>module.id!=="activity"&&module.id!=="email").map(module=><span key={module.id}><b>{module.label}</b><small>Shared trial identity</small></span>)}</div></article>}
        {active==="ctms"&&canManagePiSite&&<CtmsSitePiManager trial={trial} mode="summary" loginRole={loginRole} onOpen={openCtmsSection}/>}
        {active==="pv"&&<article className="activity-card integrity-panel"><div className="card-head"><h2>PV reporting workspace</h2><button onClick={()=>{recordActivity({database:"PV",action:"Generated safety report"});setRecords(r=>({...r,pvReport:(r.pvReport||0)+1}))}}>Generate report</button></div><div className="integrity-actions">{["Overview & expedited queue","Safety cases & filters","Submissions & ACK","Follow-up queue","Deadline calendar","eTMF safety archive","Audit trail","Workflow settings"].map(label=><button key={label}><b>{label}</b><small>Role- and trial-scoped</small></button>)}</div><p>{records.pvReport||0} reports generated in this demo. Production reports retain trial, filter, cutoff, requester and audit metadata.</p></article>}
        {active==="etmf"&&<EtmfFolderPanel fs={etmfFs} canManage={canManageEtmf} onOpen={entry=>void openEtmfEntry(entry)} onNavigate={()=>setSelectedSop(null)} />}
        {active==="etmf"&&<article className="activity-card integrity-panel study-docs-panel"><div className="card-head"><div><h2>Subject-Level Source Documents</h2><p>Visit PDFs uploaded in EDC are filed here automatically as study code → site → subject. The folder hierarchy is generated on first filing and the document is named study code + site number + subject number.</p></div><span>{etmfStudyTree?`${etmfStudyTree.total} filed`:"0 filed"}</span></div>{etmfStudyTree&&etmfStudyTree.total>0?<div className="study-docs-list">{etmfStudyTree.sites.map(site=>site.subjects.map(subject=>subject.docs.map(doc=><button key={doc.id} onClick={()=>setSelectedStudyDoc(doc)}><span className="tree-pdf" aria-hidden="true">PDF</span><b>{doc.name}</b><small>{doc.subjectId} · {doc.visit} · {doc.form} · filed {new Date(doc.filedAt).toLocaleString()} by {doc.filedBy}</small></button>)))}</div>:<p>No visit source documents have been filed for this trial yet. Upload a visit PDF in the EDC lab or vital-signs form to extract its reported values and file it here automatically.</p>}</article>}
        {active==="training"&&<article className="activity-card training-panel"><div className="card-head"><div><h2>Training &amp; Qualification System</h2><p>Governed One Platform module · module-owned database · append-only audit trail · TRAINING_QUALIFICATION_CONFIRMED events delivered to EDC, PV, eTMF, IWRS and CTMS through the transactional outbox.</p></div><span>Live module</span></div><div className="training-frame-wrap"><iframe title="WYX Training & Qualification System" src={trainingSystemUrl} /></div><div className="training-frame-actions"><a className="training-open" href={trainingSystemUrl} target="_blank" rel="noreferrer">Open the Training System full screen</a><small>Qualifications confirmed here publish qualification events for the other modules to consume — never the reverse.</small></div></article>}
        {active==="email"&&<EmailAccountsPanel role={loginRole}/>}
        {active==="activity"&&<article className="activity-card activity-log-panel">
          <div className="card-head"><div><p className="app-eyebrow">System-wide audit</p><h2>Activity Log</h2><p>Everything each user did, and when (date and time), across every database — including eTMF. Newest first.</p></div><span>{activities.length} event{activities.length===1?"":"s"}</span></div>
          <div className="activity-log-controls">
            <label>Database<select value={activityDb} onChange={event=>setActivityDb(event.target.value)}><option value="">All databases</option>{modules.filter(m=>m.id!=="activity").map(m=><option key={m.id} value={m.label}>{m.label}</option>)}<option value="Platform">Platform</option></select></label>
            <button type="button" onClick={()=>setActivities(getActivities({database:activityDb||undefined}))}>Refresh</button>
            {loginRole==="admin"&&<button type="button" className="danger" onClick={()=>{clearActivities();setActivities([]);setActivityDb("")}}>Clear log</button>}
          </div>
          {activities.length===0
            ? <p className="activity-log-empty">No activity recorded yet. Actions you perform in EDC, PV, eTMF, IWRS, CTMS and the platform are tracked here automatically.</p>
            : <div className="activity-log-table">
                <div className="al-row al-head"><b>Date</b><b>Time</b><b>User</b><b>Database</b><b>Action</b><b>Detail</b></div>
                {activities.map(entry=><div className="al-row" key={entry.id}>
                  <span>{entry.date}</span>
                  <span>{entry.time}</span>
                  <span className="al-user">{entry.roleLabel}<small>{entry.trial}</small></span>
                  <span className="al-db">{entry.database}</span>
                  <span className="al-action">{entry.action}</span>
                  <span className="al-detail">{entry.detail||"—"}</span>
                </div>)}
              </div>}
        </article>}
        {active==="activity"&&<article className="activity-card share-card">
          <div className="card-head"><div><p className="app-eyebrow">Cross-device review</p><h2>Publish this workspace</h2><p>Publish this browser's eTMF folders, documents and every module's data to the WYX server. Any device that signs in — staff or CRC/CRA — loads the same workspace automatically. Documents are fetched only when opened, so large libraries stay usable over a slow connection.</p></div><span>{shareMeta?.published?"Published":"Not published"}</span></div>
          {shareMeta?.published&&<div className="share-meta"><span>Published by <b>{shareMeta.publishedBy}</b> · {new Date(shareMeta.publishedAt||"").toLocaleString()}</span><span>{shareMeta.counts?.files||0} eTMF files · {shareMeta.counts?.blobs||0} documents readable by reviewers{shareMeta.counts?.pending?` · ${shareMeta.counts.pending} metadata-only`:""} · {shareMeta.counts?.activity||0} activity events</span></div>}
          {loginRole==="admin"&&<div className="share-publish"><label>Administrator password<input type="password" value={sharePassword} onChange={event=>setSharePassword(event.target.value)} placeholder="Required to publish" autoComplete="off"/></label><label className="share-sync-all"><input type="checkbox" checked={shareSyncAll} onChange={event=>setShareSyncAll(event.target.checked)}/> Include every document (recommended — uncheck to cap this run at 256 MB)</label><button type="button" className="new-action" onClick={()=>void publishWorkspace()} disabled={shareBusy||!sharePassword}>{shareBusy?"Publishing…":"Publish current workspace"}</button></div>}
          {shareProgress&&<p className="share-progress">{shareProgress.label} · {shareProgress.done}/{shareProgress.total}</p>}
          {shareCode&&<div className="share-link"><label>Private review link<input readOnly value={reviewUrl(shareCode)} onFocus={event=>event.currentTarget.select()}/></label><button type="button" onClick={()=>void copyReviewLink()}>Copy link</button><button type="button" onClick={()=>void reloadSharedWorkspace()} disabled={shareBusy}>Reload published workspace</button></div>}
          {!shareCode&&shareMeta?.published&&<p className="share-hint">A published workspace exists. Sign in again, or open the private review link, to load it on this device.</p>}
          {shareMessage&&<p className="share-message">{shareMessage}</p>}
          <p className="share-note">Demonstration only: one replaceable server-side snapshot, not a regulated record. Every signed-in device loads the published workspace automatically; document contents are fetched only when opened. Publishing again replaces the snapshot for all reviewers. Large libraries upload incrementally — click Publish again to continue.</p>
        </article>}
        {active==="iwrs"&&<article className="activity-card integrity-panel"><div className="card-head"><h2>Site supply integrity</h2><span>Append-only transactions</span></div><div className="integrity-actions">{[["ip","IP Accountability"],["lab","Laboratory Kits Log"],["reconciliation","Inventory Reconciliation"]].map(([id,label])=><button key={id} onClick={()=>{recordActivity({database:"IWRS",action:`Recorded ${label}`});setRecords(r=>({...r,[id]:(r[id]||0)+1}))}}><b>+ {label}</b><small>{records[id]||0} demo records</small></button>)}</div><p>Receipt, dispensing or assignment, use, return, quarantine, damage, loss and disposition remain separate attributable records.</p></article>}
        {active==="overview"&&(loginRole==="admin"||loginRole==="pm")&&accessTier!=="demo"&&<AccessRequestsPanel role={loginRole} approverToken={approverToken} sessionToken={workingSessionToken} trials={trialCatalog}/>}
        {active==="overview"&&loginRole==="admin"&&<article className="activity-card source-sync-card">
          <div className="card-head"><div><p className="app-eyebrow">Administrator only · Mac mini</p><h2>Source Sync</h2><p>The Mac mini pulls the latest WYX source from GitHub automatically at sign-in and every 10 minutes. Use this to force an immediate pull — it runs the same locked job, so it cannot overlap the scheduled sync.</p></div><span>{sourceSyncHead?`HEAD ${sourceSyncHead}`:"Status unknown"}</span></div>
          <div className="source-sync-body"><div className="source-sync-meta"><b>Local source</b><small>{sourceSyncHead||"—"}</small><b>Last result</b><small>{sourceSyncLast||"—"}</small></div><div className="source-sync-actions"><button className="source-sync-now" onClick={()=>void forceSourceSync()} disabled={sourceSyncBusy}>{sourceSyncBusy?"Syncing…":"Sync now"}</button><button onClick={()=>void loadSourceSyncStatus()} disabled={sourceSyncBusy}>Refresh status</button>{sourceSyncMessage&&<em className="source-sync-message">{sourceSyncMessage}</em>}</div></div>
        </article>}
        {active==="overview"&&loginRole==="admin"&&<article className="activity-card website-editor" id="websiteEditor">
          <div className="card-head"><div><p className="app-eyebrow">Administrator only</p><h2>Website Content Editor</h2><p>Every field already contains the wording that is on the public website right now — you are editing the existing words in place, not writing a replacement. The boxes follow the lines on the page, so the layout and markup are never rewritten and a field left at its current wording is not stored at all.</p></div><span>{websiteContentRegistry.filter(entry=>{const lines=wcLines[entry.key];const original=wcSlots[entry.key]?.original??entry.original;return Boolean(lines)&&lines.join("\n")!==original.join("\n")}).length} of {websiteContentRegistry.length} fields edited</span></div>
          {websiteContentGroups.map(group=><section className="wc-group" key={group}><h3>{group}</h3><div className="wc-grid">{websiteContentRegistry.filter(entry=>entry.group===group).map(entry=>{
            const original=wcSlots[entry.key]?.original??entry.original;
            const lines=wcLines[entry.key]??original;
            const changed=lines.join("\n")!==original.join("\n");
            const editLine=(index:number,value:string)=>setWcLines(current=>{const next=(current[entry.key]??original).slice();next[index]=value;return {...current,[entry.key]:next}});
            return <div className={"wc-field"+(changed?" wc-field-edited":"")} key={entry.key}>
              <div className="wc-field-head"><b>{entry.label}</b><em>{entry.tag}{lines.length>1?` · ${lines.length} lines on the page`:""}</em>{changed?<span className="wc-changed">edited</span>:<span className="wc-tag">original wording</span>}{changed&&<button onClick={()=>setWcLines(current=>({...current,[entry.key]:original.slice()}))}>Restore original</button>}</div>
              {lines.length>1?<div className="wc-lines">{lines.map((line,index)=><label key={index}><span>Line {index+1}</span><input value={line} onChange={event=>editLine(index,event.target.value)}/></label>)}</div>:<input className="wc-single" value={lines[0]??""} onChange={event=>editLine(0,event.target.value)}/>}
              {changed&&<small className="wc-orig">On the page: {original.join(" / ")}</small>}
            </div>})}</div></section>)}
          <section className="wc-group"><h3>Typography</h3><div className="wc-grid"><label><span>Heading font</span><select value={wcFonts.heading} onChange={event=>setWcFonts(current=>({...current,heading:event.target.value}))}>{headingFontOptions.map(option=><option key={option.label} value={option.value}>{option.label}</option>)}</select></label><label><span>Body font</span><select value={wcFonts.body} onChange={event=>setWcFonts(current=>({...current,body:event.target.value}))}>{bodyFontOptions.map(option=><option key={option.label} value={option.value}>{option.label}</option>)}</select></label></div></section>
          <div className="wc-actions"><button onClick={()=>void saveWebsiteContent()}><b>Publish to live website</b><small>Applies the edited wording and fonts</small></button><button onClick={()=>{const reset:Record<string,string[]>={};for(const entry of websiteContentRegistry)reset[entry.key]=(wcSlots[entry.key]?.original??entry.original).slice();setWcLines(reset);setWcFonts({heading:"",body:""});void saveWebsiteContent({texts:{},fonts:{heading:"",body:""}})}}><b>Restore all original wording</b><small>Clear every saved edit</small></button><span className="wc-status">{wcStatus}</span></div>
          <div className="wc-preview"><p>Live preview · <a href="/wyx-company.html" target="_blank" rel="noreferrer">open the website in a new tab</a></p><iframe key={wcPreviewReload} ref={wcPreviewRef} onLoad={()=>postPreview()} title="Public website preview" src={`/wyx-company.html?v=${wcPreviewReload}`}/></div>
        </article>}
        {(!edcRoleOverview&&active!=="activity"&&active!=="email"&&active!=="queries")&&(<div className="workspace-grid"><article className="activity-card"><div className="card-head"><h2>Priority work</h2><button>View all</button></div><div className="task-list">{view.tasks.map((t,i)=><button className="task" key={t[1]}><span className="task-icon">{t[0].slice(0,2)}</span><span><b>{t[1]}</b><small>{t[0]} · {trial}</small></span><em className={i===0?"urgent":""}>{t[2]}</em></button>)}</div></article>
          <article className="signal-card"><div className="card-head"><h2>Cross-system signals</h2><span>Live</span></div><div className="signal-visual"><div className="pulse p1"/><div className="pulse p2"/><div className="signal-center">WYX<small>Study graph</small></div>{modules.filter(module=>module.id!=="email").map((m,i)=><span key={m.id} className={`sig s${i+1}`}>{m.short}</span>)}</div><p>One study graph links subject, site, document, supply, safety, and milestone context.</p></article>
        </div>)}
        {(!edcRoleOverview&&active!=="activity"&&active!=="email"&&active!=="queries")&&(<article className="timeline"><div className="card-head"><h2>Study pulse</h2><span>Last 7 days</span></div><div className="bars">{[38,55,46,72,63,88,78,94,68,82,58,76,90,70,84,96,74,86,64,80].map((h,i)=><i key={i} style={{height:`${h}%`}} className={i>15?"hot":""}/>)}</div><div className="timeline-labels"><span>Data captured</span><span>Documents filed</span><span>Safety reviewed</span><span>Sites monitored</span></div></article>)}
      </div>
    </section>
  </main>
}
