"use client";

/**
 * Role-scoped query centre for EDC.
 *
 * Every query in the store belongs to one item: site + visit + subject + form +
 * field. This view never invents a scope — it derives the visible sites from the
 * account role and groups only the queries attached to those items. CRC works at
 * site level; CRA and PM work at study level across their assigned sites; the
 * remaining staff roles see the whole study.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { EdcSite } from "./edc-navigation";
import { advanceItemQuery, canCreateQueries, closeItemQuery, nextQueryStatus, readQueries, respondToQuery, type EdcQuery } from "./edc-item-query";
import { baseTrialName, displaySubjectId } from "./platform-access";

type QueryItem = { site?: string; subject: string; visit?: string; form: string };

type Props = {
  trial: string;
  role: string;
  sites: EdcSite[];
  /** True when the caller already scoped `sites` (e.g. working-account site assignments). */
  preScoped?: boolean;
  onOpenItem: (query: QueryItem) => void;
};

/** Assigned sites for the demonstration tiers. Staff roles are deliberately absent: they see all sites. */
const ROLE_SITE_SCOPE: Record<string, Record<string, string[]>> = {
  crc: {
    "EAL-HCC-001": ["Site 101"],
    "WYX-301": ["Site 301"],
    WYX: ["WYX Template"],
  },
  cra: {
    "EAL-HCC-001": ["Site 101", "Site 102"],
    "WYX-301": ["Site 301", "Site 401"],
    WYX: ["WYX Template"],
  },
};

const UNASSIGNED = "Unallocated";

export function scopeLabel(role: string, siteCount: number): string {
  if (role === "crc") return `Site level · ${siteCount} assigned site${siteCount === 1 ? "" : "s"}`;
  if (role === "cra") return `Study level · ${siteCount} assigned sites`;
  return `Study level · all ${siteCount} sites`;
}

/** Sites an account may see. Unknown or staff roles receive every site in the trial. */
export function scopedSites(role: string, trial: string, sites: EdcSite[]): EdcSite[] {
  const codes = ROLE_SITE_SCOPE[role]?.[baseTrialName(trial)];
  return codes ? sites.filter(site => codes.includes(site.code)) : sites;
}

function siteOf(query: EdcQuery, sites: EdcSite[]): string {
  if (query.site) return query.site;
  const owner = sites.find(site => site.subjects.some(subject => subject.id === query.subject));
  return owner ? owner.code : UNASSIGNED;
}

function visibleQueries(trial: string, role: string, sites: EdcSite[], preScoped = false): EdcQuery[] {
  const inScope = preScoped ? sites : scopedSites(role, trial, sites);
  const allowed = new Set([...inScope.map(site => site.code)]);
  // Queries without a resolvable site are study-level records; only non-site roles see them.
  if (role !== "crc") allowed.add(UNASSIGNED);
  return readQueries(trial).filter(query => allowed.has(siteOf(query, sites)));
}

const isOpen = (query: EdcQuery) => query.status !== "Closed";
const isUrgent = (query: EdcQuery) => isOpen(query) && ["High", "Critical"].includes(query.priority);

type SummaryProps = Omit<Props, "onOpenItem"> & { onOpen: () => void };

export function QuerySummaryCard({ trial, role, sites, preScoped = false, onOpen }: SummaryProps) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener("wyx:queries-changed", refresh);
    return () => window.removeEventListener("wyx:queries-changed", refresh);
  }, []);
  const scopeSites = preScoped ? sites : scopedSites(role, trial, sites);
  const queries = useMemo(() => visibleQueries(trial, role, sites, preScoped), [trial, role, sites, preScoped, revision]);
  const open = queries.filter(isOpen);
  const items = new Set(queries.map(query => `${siteOf(query, scopeSites)}/${query.subject}/${query.form}/${query.field}`)).size;
  const shownSites = scopeSites.length;

  return (
    <article className="activity-card query-summary-card">
      <div className="card-head">
        <div>
          <p className="app-eyebrow">Signed-in workspace · {scopeLabel(role, shownSites)}</p>
          <h2>Data queries</h2>
          <p>Generated on individual CRF items and traced by site, visit, subject, form and field.</p>
        </div>
        <span>{queries.length} recorded</span>
      </div>
      <div className="query-summary-grid">
        <span><b>{open.length}</b><small>Open queries</small></span>
        <span><b className={queries.filter(isUrgent).length ? "query-urgent" : ""}>{queries.filter(isUrgent).length}</b><small>High / critical</small></span>
        <span><b>{items}</b><small>Items queried</small></span>
        <span><b>{shownSites}</b><small>Sites in scope</small></span>
      </div>
      <div className="query-summary-foot">
        <small>
          {open.length
            ? `Latest: ${open[open.length - 1].id} · ${open[open.length - 1].subject} · ${open[open.length - 1].field}`
            : "No open query in your scope."}
        </small>
        <button type="button" onClick={onOpen}>Open query tree →</button>
      </div>
    </article>
  );
}

type TreeNode = { label: string; queries: EdcQuery[]; children: Map<string, TreeNode> };

const node = (label: string): TreeNode => ({ label, queries: [], children: new Map() });

function buildTree(queries: EdcQuery[], sites: EdcSite[]): TreeNode {
  const root = node("Study");
  for (const query of queries) {
    const site = siteOf(query, sites);
    const subject = query.subject || "Unknown subject";
    const form = query.form || "Unknown form";
    const field = query.field || "Unspecified item";
    const siteNode = root.children.get(site) || node(site);
    root.children.set(site, siteNode);
    const subjectNode = siteNode.children.get(subject) || node(subject);
    siteNode.children.set(subject, subjectNode);
    const formNode = subjectNode.children.get(form) || node(form);
    subjectNode.children.set(form, formNode);
    const fieldNode = formNode.children.get(field) || node(field);
    formNode.children.set(field, fieldNode);
    fieldNode.queries.push(query);
  }
  return root;
}

export default function QueryTree({ trial, role, sites, preScoped = false, onOpenItem }: Props) {
  const [queries, setQueries] = useState<EdcQuery[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [statusFilter, setStatusFilter] = useState("open");
  const [search, setSearch] = useState("");
  const [workingId, setWorkingId] = useState("");
  const [response, setResponse] = useState("");
  const cardRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const refresh = () => setQueries(visibleQueries(trial, role, sites, preScoped));
    refresh();
    window.addEventListener("wyx:queries-changed", refresh);
    return () => window.removeEventListener("wyx:queries-changed", refresh);
  }, [trial, role, sites, preScoped]);

  useEffect(() => { setWorkingId(""); }, [trial, role]);
  useEffect(() => {
    if (workingId) cardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [workingId]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return queries.filter(query => {
      if (statusFilter === "open" && !isOpen(query)) return false;
      if (statusFilter === "closed" && isOpen(query)) return false;
      if (!needle) return true;
      return [query.id, query.site, query.visit, query.subject, query.form, query.field, query.text]
        .some(value => (value || "").toLowerCase().includes(needle));
    });
  }, [queries, statusFilter, search]);

  const tree = useMemo(() => buildTree(filtered, preScoped ? sites : scopedSites(role, trial, sites)), [filtered, sites, preScoped, role, trial]);
  const scopeCount = (preScoped ? sites : scopedSites(role, trial, sites)).length;
  const selected = queries.find(query => query.id === selectedId) || null;
  const working = workingId ? queries.find(query => query.id === workingId) || null : null;
  const canRespond = Boolean(working && isOpen(working) && role === "crc");
  const canManage = Boolean(working && isOpen(working) && canCreateQueries(role));
  const branchCount = (branch: TreeNode): number =>
    branch.queries.length + Array.from(branch.children.values()).reduce((sum, child) => sum + branchCount(child), 0);

  const openWorkspace = (query: EdcQuery) => {
    setSelectedId(query.id);
    setWorkingId(query.id);
    setResponse("");
  };
  const returnToTree = () => {
    setWorkingId("");
    setResponse("");
  };
  const sendResponse = () => {
    if (!working || !response.trim()) return;
    respondToQuery(trial, role, working.id, response);
    setResponse("");
  };

  const renderBranch = (branch: TreeNode, depth: number) => {
    const children = Array.from(branch.children.values());
    if (children.length === 0) {
      return branch.queries.map(query => (
        <button
          type="button"
          key={query.id}
          className={`query-leaf status-${query.status.toLowerCase()}${selectedId === query.id ? " selected" : ""}`}
          aria-label={`Work on query ${query.id}`}
          onClick={() => openWorkspace(query)}
        >
          <b>{query.id}</b>
          <span>{query.visit || "No visit"} · {query.priority} priority</span>
          <em>{query.status}</em>
        </button>
      ));
    }
    return (
      <details className="query-branch" open={depth < 4}>
        <summary>
          <span>{displaySubjectId(branch.label, trial)}</span>
          <em>{branchCount(branch)} quer{branchCount(branch) === 1 ? "y" : "ies"}</em>
        </summary>
        <div className="query-branch-body">
          {children.map(child => <div key={child.label}>{renderBranch(child, depth + 1)}</div>)}
        </div>
      </details>
    );
  };

  return (
    <article ref={cardRef} className={`activity-card query-tree-card${working ? " query-work-card" : ""}`}>
      {working ? (
        <>
          <div className="card-head query-work-head">
            <div>
              <p className="app-eyebrow">Working query · {working.id} · {working.status}</p>
              <h2>{working.field}</h2>
              <p>{scopeLabel(role, scopeCount)} · {trial}</p>
            </div>
            <button type="button" className="query-back-tree" onClick={returnToTree}>← Back to query tree</button>
          </div>
          <div className="query-work-trail" aria-label="Item trace breadcrumb">
            {[working.site || UNASSIGNED, working.visit || "No visit", working.subject, working.form, working.field]
              .map((part, index) => <span key={`${part}-${index}`}>{index > 0 && <i>›</i>}{part}</span>)}
          </div>
          <div className="query-work-grid">
            <section className="query-work-main">
              <h3>Query</h3>
              <p className="query-detail-text">{working.text}</p>
              <dl className="query-detail-meta">
                <div><dt>Status</dt><dd>{working.status}</dd></div>
                <div><dt>Priority</dt><dd>{working.priority}</dd></div>
                <div><dt>Site</dt><dd>{working.site || "—"}</dd></div>
                <div><dt>Visit</dt><dd>{working.visit || "—"}</dd></div>
                <div><dt>Subject</dt><dd>{displaySubjectId(working.subject, trial)}</dd></div>
                <div><dt>Form</dt><dd>{working.form}</dd></div>
                <div><dt>Opened</dt><dd>{working.createdAt ? new Date(working.createdAt).toLocaleString() : "—"}</dd></div>
                <div><dt>Updated</dt><dd>{working.updatedAt ? new Date(working.updatedAt).toLocaleString() : "—"}</dd></div>
              </dl>
              <div className="query-work-actions">
                {canRespond ? (
                  <label className="query-work-response">
                    Response as {role.toUpperCase()}
                    <textarea value={response} onChange={event => setResponse(event.target.value)} placeholder="CRC response or clarification" />
                    <button type="button" disabled={!response.trim()} onClick={sendResponse}>Send response</button>
                  </label>
                ) : canManage ? (
                  <div className="query-work-buttons">
                    <button type="button" onClick={() => advanceItemQuery(trial, role, working.id)}>{working.status} → {nextQueryStatus[working.status]}</button>
                    <button type="button" className="query-close" onClick={() => closeItemQuery(trial, role, working.id)}>Close query</button>
                  </div>
                ) : (
                  <p className="query-note">This role has read-only access to this query. Only the assigned CRC responds; CRA, DM, Medical Monitor, PV and Administrator progress status.</p>
                )}
                <button type="button" className="query-open-item" onClick={() => onOpenItem(working)}>Open source item in EDC →</button>
              </div>
            </section>
            <aside className="query-work-side">
              <h3>Activity trace</h3>
              <ol className="query-trace">
                {working.history.map((line, index) => <li key={index}>{line}</li>)}
              </ol>
            </aside>
          </div>
        </>
      ) : (
        <>
          <div className="card-head">
            <div>
              <p className="app-eyebrow">{scopeLabel(role, scopeCount)} · {trial}</p>
              <h2>Query tree</h2>
              <p>Study → site → subject → form → item. Select a query to work on it. Only items inside your assigned scope are listed.</p>
            </div>
            <span>{filtered.length} shown</span>
          </div>
          <div className="query-tree-tools">
            <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search ID, subject, form, item or text" aria-label="Search queries" />
            <select value={statusFilter} onChange={event => setStatusFilter(event.target.value)} aria-label="Query status">
              <option value="open">Open queries</option>
              <option value="all">All statuses</option>
              <option value="closed">Closed only</option>
            </select>
          </div>
          <div className="query-tree-layout">
            <div className="query-tree-list">
              {filtered.length === 0
                ? <p className="query-tree-empty">No queries match this scope and filter.</p>
                : Array.from(tree.children.values()).map(branch => <div key={branch.label}>{renderBranch(branch, 0)}</div>)}
            </div>
            <aside className="query-tree-detail">
              {selected ? (
                <>
                  <p className="app-eyebrow">{selected.id} · {selected.status}</p>
                  <h3>{selected.field}</h3>
                  <dl className="query-detail-meta">
                    <div><dt>Site</dt><dd>{selected.site || "—"}</dd></div>
                    <div><dt>Visit</dt><dd>{selected.visit || "—"}</dd></div>
                    <div><dt>Subject</dt><dd>{displaySubjectId(selected.subject, trial)}</dd></div>
                    <div><dt>Form</dt><dd>{selected.form}</dd></div>
                    <div><dt>Priority</dt><dd>{selected.priority}</dd></div>
                    <div><dt>Opened</dt><dd>{selected.createdAt ? new Date(selected.createdAt).toLocaleString() : "—"}</dd></div>
                  </dl>
                  <p className="query-detail-text">{selected.text}</p>
                  <h4>Item trace</h4>
                  <ol className="query-trace">
                    {selected.history.map((line, index) => <li key={index}>{line}</li>)}
                  </ol>
                  <button type="button" className="query-open-item" onClick={() => openWorkspace(selected)}>
                    Work on this query →
                  </button>
                </>
              ) : (
                <p className="query-tree-hint">Select a query on the left to work on it and see its full item trace.</p>
              )}
            </aside>
          </div>
        </>
      )}
    </article>
  );
}
