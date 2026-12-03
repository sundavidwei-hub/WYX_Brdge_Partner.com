"use client";

import { useEffect, useMemo, useState } from "react";
import { recordActivity } from "./activity-log";
import { canReviewCtmsVisitReport, canWriteCtmsVisitReport } from "./platform-access";
import {
  addManualVisitItem,
  getVisitReport,
  getVisitTemplate,
  saveVisitReport,
  VISIT_CHANGE_EVENT,
  VISIT_PHASES,
  VISIT_TITLES,
  VISIT_TYPES,
  type VisitFinding,
  type VisitItemStatus,
  type VisitPhase,
  type VisitReport,
  type VisitTemplateItem,
  type VisitType,
} from "./ctms-visit-report";

export type VisitAssignmentOption = {
  id: string;
  siteName: string;
  piName: string;
  status: string;
};

type Props = {
  trial: string;
  role: string;
  assignments: VisitAssignmentOption[];
  onClose: () => void;
};

const emptyFinding = (): VisitFinding => ({ status: "Pending", owner: "", dueDate: "", note: "" });
const timestamp = () => new Date().toISOString();

export default function CtmsVisitReports({ trial, role, assignments, onClose }: Props) {
  const defaultAssignment = () =>
    (assignments.find(item => item.status === "SIV Activated") || assignments[0])?.id || "";
  const [assignmentId, setAssignmentId] = useState(defaultAssignment);
  const [visitType, setVisitType] = useState<VisitType>("PSV");
  const [report, setReport] = useState<VisitReport>(() => getVisitReport(trial, defaultAssignment(), "PSV"));
  const [message, setMessage] = useState("");
  const [comment, setComment] = useState("");
  const [templateRevision, setTemplateRevision] = useState(0);
  const [customPhase, setCustomPhase] = useState<VisitPhase>("During");
  const [customArea, setCustomArea] = useState("");
  const [customText, setCustomText] = useState("");

  const canWrite = canWriteCtmsVisitReport(role);
  const canReview = canReviewCtmsVisitReport(role);
  const canEditItems = canWrite && report.status !== "In review" && report.status !== "Approved";
  const template = useMemo(() => getVisitTemplate(trial), [trial, templateRevision]);
  const items = template.items[visitType] || [];
  const selectedAssignment = assignments.find(item => item.id === assignmentId) || null;

  useEffect(() => {
    if (!assignments.some(item => item.id === assignmentId)) setAssignmentId(defaultAssignment());
  }, [assignments, assignmentId]);

  useEffect(() => {
    setReport(getVisitReport(trial, assignmentId, visitType));
    setComment("");
    setMessage("");
  }, [trial, assignmentId, visitType]);

  useEffect(() => {
    const refresh = () => {
      setTemplateRevision(value => value + 1);
      setReport(getVisitReport(trial, assignmentId, visitType));
    };
    window.addEventListener(VISIT_CHANGE_EVENT, refresh);
    return () => window.removeEventListener(VISIT_CHANGE_EVENT, refresh);
  }, [trial, assignmentId, visitType]);

  const commitReport = (next: VisitReport, action: string, detail: string) => {
    const saved = saveVisitReport(
      {
        ...next,
        history: [...next.history, { at: timestamp(), actor: role.toUpperCase(), action, detail }],
      },
      role,
    );
    setReport(saved);
    recordActivity({ database: "CTMS", action, detail: `${trial} · ${visitType} · ${detail}` });
    return saved;
  };

  const updateFinding = (item: VisitTemplateItem, patch: Partial<VisitFinding>, action = "Updated visit finding") => {
    if (!canEditItems) return;
    const current = report.findings[item.id] || emptyFinding();
    const nextFinding = { ...current, ...patch };
    commitReport(
      { ...report, findings: { ...report.findings, [item.id]: nextFinding } },
      action,
      `${item.id} · ${nextFinding.status}${nextFinding.note ? ` · ${nextFinding.note.slice(0, 80)}` : ""}`,
    );
  };

  const submitForReview = () => {
    if (!canWrite || report.status === "In review") return;
    commitReport(
      { ...report, status: "In review", submittedAt: timestamp() },
      "Submitted visit report for review",
      `${selectedAssignment?.siteName || assignmentId} · ${VISIT_TITLES[visitType]}`,
    );
    setMessage(`${visitType} report submitted to PM review.`);
  };

  const addComment = () => {
    if (!canReview || !comment.trim()) return;
    commitReport(
      { ...report, comments: [...report.comments, { at: timestamp(), actor: role.toUpperCase(), text: comment.trim() }] },
      "Added visit report review comment",
      comment.trim().slice(0, 100),
    );
    setComment("");
  };

  const decideReport = (decision: "Approved" | "Returned") => {
    if (!canReview || report.status !== "In review") return;
    commitReport(
      { ...report, status: decision, approvedAt: decision === "Approved" ? timestamp() : report.approvedAt },
      decision === "Approved" ? "Approved visit report" : "Returned visit report to CRA",
      `${visitType} · ${selectedAssignment?.siteName || assignmentId}`,
    );
    setMessage(decision === "Approved" ? `${visitType} report approved.` : `${visitType} report returned to the CRA.`);
  };

  const addCustomItem = () => {
    if (!canWrite || !customText.trim()) return;
    const saved = addManualVisitItem(trial, visitType, customPhase, customArea, customText, role);
    if (!saved) return;
    recordActivity({
      database: "CTMS",
      action: "Added trial-specific visit item",
      detail: `${trial} · ${visitType} · ${customText.trim().slice(0, 100)}`,
    });
    setCustomArea("");
    setCustomText("");
    setTemplateRevision(value => value + 1);
    setMessage(`Trial-specific item added to the ${visitType} fork (v${saved.version}).`);
  };

  const completeCount = items.filter(item => (report.findings[item.id]?.status || "Pending") === "Complete").length;
  const findingCount = items.filter(item => (report.findings[item.id]?.status || "Pending") === "Finding").length;
  const pendingCount = items.filter(item => !report.findings[item.id] || report.findings[item.id].status === "Pending").length;

  return (
    <article className="document-only ctms-visit-manager">
      <header>
        <div>
          <p>CTMS · {trial} · Site level</p>
          <h1>Monitoring Visits</h1>
        </div>
        <div><button onClick={onClose}>Back to CTMS</button></div>
      </header>

      <div className="ctms-visit-toolbar">
        <label>Site / investigator
          <select value={assignmentId} onChange={event => setAssignmentId(event.target.value)} aria-label="Visit report site">
            {assignments.length === 0 && <option value="">No activated site</option>}
            {assignments.map(item => (
              <option key={item.id} value={item.id}>{item.siteName} · {item.piName} · {item.status}</option>
            ))}
          </select>
        </label>
        <label>Visit type
          <select value={visitType} onChange={event => setVisitType(event.target.value as VisitType)} aria-label="Visit report type">
            {VISIT_TYPES.map(type => <option key={type} value={type}>{VISIT_TITLES[type]}</option>)}
          </select>
        </label>
        <div className="ctms-visit-template-source">
          <small>Controlled template</small>
          <b>{template.source}</b>
          <span>{VISIT_TYPES.reduce((sum, type) => sum + (template.items[type]?.length || 0), 0)} items · forked v{template.version}</span>
        </div>
      </div>

      {message && <p className="ctms-pi-site-message">{message}</p>}

      <section className="ctms-visit-summary">
        <div><small>Report status</small><b className={`visit-status-${report.status.toLowerCase().replace(/\s+/g, "-")}`}>{report.status}</b></div>
        <div><small>Items complete</small><b>{completeCount} / {items.length}</b></div>
        <div><small>Findings logged</small><b>{findingCount}</b></div>
        <div><small>Still pending</small><b>{pendingCount}</b></div>
        <div><small>PM comments</small><b>{report.comments.length}</b></div>
      </section>

      <p className="ctms-visit-note">
        {role === "cra"
          ? "CRA completes the checklist, records findings with an owner and due date, then submits the report for PM review."
          : role === "pm"
            ? "PM reviews the submitted report, records comments and either approves it or returns it to the CRA."
            : "Administrators hold both CRA and PM privileges in this demonstration workspace."}
      </p>

      <section className="ctms-visit-checklist">
        <div className="ctms-visit-section-head">
          <h3>{VISIT_TITLES[visitType]}</h3>
          <span>{items.length} checklist items · {canEditItems ? "editable" : "read only"}</span>
        </div>
        {VISIT_PHASES.map(phase => {
          const phaseItems = items.filter(item => item.phase === phase);
          if (!phaseItems.length) return null;
          return (
            <section key={`${report.key}-${role}-${phase}`} className="ctms-visit-phase">
              <h4>{phase} the visit</h4>
              {phaseItems.map(item => {
                const finding = report.findings[item.id] || emptyFinding();
                const status = finding.status;
                return (
                  <div key={item.id} className={`ctms-visit-item status-${status.toLowerCase().replace(/\s+/g, "-")}`}>
                    <div className="ctms-visit-item-head">
                      <b>{item.area}</b>
                      <span className={item.origin === "general" ? "origin-general" : "origin-trial"}>
                        {item.origin === "general" ? "General v1.0" : `Trial-specific · v${item.version}`}
                      </span>
                    </div>
                    <p>{item.text}</p>
                    <div className="ctms-visit-item-grid">
                      <label>Status
                        <select
                          value={status}
                          disabled={!canEditItems}
                          aria-label={`${item.id} status`}
                          onChange={event => updateFinding(item, { status: event.target.value as VisitItemStatus }, "Set visit checklist status")}
                        >
                          {["Pending", "Complete", "Finding", "Not applicable"].map(value => <option key={value}>{value}</option>)}
                        </select>
                      </label>
                      <label>Owner
                        <input
                          defaultValue={finding.owner}
                          disabled={!canEditItems}
                          aria-label={`${item.id} owner`}
                          placeholder="Name or function"
                          onBlur={event => {
                            if (event.target.value !== finding.owner) updateFinding(item, { owner: event.target.value }, "Assigned visit finding owner");
                          }}
                        />
                      </label>
                      <label>Due date
                        <input
                          type="date"
                          defaultValue={finding.dueDate}
                          disabled={!canEditItems}
                          aria-label={`${item.id} due date`}
                          onBlur={event => {
                            if (event.target.value !== finding.dueDate) updateFinding(item, { dueDate: event.target.value }, "Set visit finding due date");
                          }}
                        />
                      </label>
                    </div>
                    <label className="ctms-visit-note-field">Finding note / evidence
                      <textarea
                        defaultValue={finding.note}
                        disabled={!canEditItems}
                        aria-label={`${item.id} note`}
                        placeholder="Factual observation, source reference or CAPA plan"
                        onBlur={event => {
                          if (event.target.value !== finding.note) updateFinding(item, { note: event.target.value }, "Recorded visit finding evidence");
                        }}
                      />
                    </label>
                  </div>
                );
              })}
            </section>
          );
        })}
      </section>

      {canWrite && (
        <section className="ctms-visit-custom">
          <h3>Add trial-specific item</h3>
          <p>Forked into this trial with version history. Protocol uploads generate these automatically; a CRA can add more as the study evolves.</p>
          <div className="ctms-visit-custom-grid">
            <label>Phase<select value={customPhase} onChange={event => setCustomPhase(event.target.value as VisitPhase)}>{VISIT_PHASES.map(phase => <option key={phase}>{phase}</option>)}</select></label>
            <label>Area<input value={customArea} onChange={event => setCustomArea(event.target.value)} placeholder="e.g. Laboratory" /></label>
            <label className="wide">Checklist item<input value={customText} onChange={event => setCustomText(event.target.value)} placeholder="Protocol-specific check to add to this visit type" /></label>
            <button onClick={addCustomItem} disabled={!customText.trim()}>Add to {visitType} fork</button>
          </div>
        </section>
      )}

      <section className="ctms-visit-review">
        <div className="ctms-visit-section-head"><h3>PM review</h3><span>{report.status}</span></div>
        <div className="ctms-visit-comments">
          {report.comments.length === 0
            ? <p className="ctms-visit-empty">No review comments yet.</p>
            : report.comments.map((entry, index) => (
                <p key={`${entry.at}-${index}`}><b>{entry.actor}</b><small>{new Date(entry.at).toLocaleString()}</small><span>{entry.text}</span></p>
              ))}
        </div>
        {canReview && (
          <div className="ctms-visit-comment-form">
            <textarea value={comment} onChange={event => setComment(event.target.value)} placeholder="Review comment or query" aria-label="Visit report review comment" />
            <button onClick={addComment} disabled={!comment.trim()}>Add comment</button>
          </div>
        )}
        <div className="ctms-visit-actions">
          {canWrite && <button className="primary" onClick={submitForReview} disabled={report.status === "In review" || report.status === "Approved"}>Submit to PM</button>}
          {canReview && <button className="primary" onClick={() => decideReport("Approved")} disabled={report.status !== "In review"}>Approve report</button>}
          {canReview && <button onClick={() => decideReport("Returned")} disabled={report.status !== "In review"}>Return to CRA</button>}
          {!canWrite && !canReview && <p className="ctms-visit-note">Your role can view this report but cannot edit or approve it.</p>}
        </div>
      </section>

      <section className="ctms-visit-history">
        <details>
          <summary>Template &amp; report history</summary>
          <div className="ctms-visit-history-grid">
            <div>
              <h4>Template forks</h4>
              {template.history.map((entry, index) => <p key={`${entry.at}-${index}`}><b>{entry.action}</b><small>{new Date(entry.at).toLocaleString()} · {entry.actor}</small><span>{entry.detail}</span></p>)}
            </div>
            <div>
              <h4>Report activity</h4>
              {report.history.map((entry, index) => <p key={`${entry.at}-${index}`}><b>{entry.action}</b><small>{new Date(entry.at).toLocaleString()} · {entry.actor}</small><span>{entry.detail}</span></p>)}
            </div>
          </div>
        </details>
      </section>
    </article>
  );
}
