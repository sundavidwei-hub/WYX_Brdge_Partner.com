"use client";

import { useEffect, useState } from "react";

export type EdcQueryStatus = "Open" | "Assigned" | "Answered" | "Reviewed" | "Closed" | "Reopened";

export type EdcQuery = {
  id: string;
  subject: string;
  form: string;
  field: string;
  priority: string;
  text: string;
  status: EdcQueryStatus;
  history: string[];
  visit?: string;
  site?: string;
  /** Attribution and timestamps for the item-level trace. Older records may lack these. */
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
};

export const nextQueryStatus: Record<EdcQueryStatus, EdcQueryStatus> = {
  Open: "Assigned",
  Assigned: "Answered",
  Answered: "Reviewed",
  Reviewed: "Closed",
  Closed: "Reopened",
  Reopened: "Answered",
};

type QueryStoreState = {
  queries?: EdcQuery[];
  audit?: { id: string; at: string; actor: string; action: string; detail: string }[];
  [key: string]: unknown;
};

const storeKey = (trial: string) => `wyx-compliance-control/${trial}`;

const readStore = (trial: string): QueryStoreState => {
  try {
    return JSON.parse(window.localStorage.getItem(storeKey(trial)) || "{}") as QueryStoreState;
  } catch {
    return {};
  }
};

const writeStore = (trial: string, state: QueryStoreState) => {
  window.localStorage.setItem(storeKey(trial), JSON.stringify(state));
};

/** Shared readers — the EDC item panel, the compliance center and the query tree all use this store. */
export const readQueryStore = (trial: string): QueryStoreState => readStore(trial);
export const readQueries = (trial: string): EdcQuery[] => readStore(trial).queries || [];
export const readQueryAudit = (trial: string): NonNullable<QueryStoreState["audit"]> => readStore(trial).audit || [];

/** Let the summary card and query tree refresh without a page reload. */
const notifyQueriesChanged = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("wyx:queries-changed"));
};

/** IDs are derived from the highest existing number, never from array length. */
const nextQueryId = (queries: EdcQuery[]) => {
  const highest = queries.reduce((max, query) => {
    const match = /(\d+)$/.exec(query.id || "");
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `Q-${String(highest + 1).padStart(4, "0")}`;
};

const auditEntry = (actor: string, action: string, detail: string) => ({
  id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
  at: new Date().toISOString(),
  actor: actor.toUpperCase(),
  action,
  detail,
});

export const appendPlatformAudit = (trial: string, actor: string, action: string, detail: string) => {
  const store = readStore(trial);
  writeStore(trial, { ...store, audit: [...(store.audit || []), auditEntry(actor, action, detail)] });
};

export const canCreateQueries = (role: string) => ["cra", "medical", "dm", "pv", "admin"].includes(role);

export const queriesFor = (trial: string, subject: string, form: string, field?: string): EdcQuery[] =>
  (readStore(trial).queries || []).filter(query => query.subject === subject && query.form === form && (!field || query.field === field));

export const createItemQuery = (
  trial: string,
  actor: string,
  context: { subject: string; form: string; field: string; priority: string; text: string; visit?: string; site?: string },
): EdcQuery => {
  const store = readStore(trial);
  const queries = store.queries || [];
  const id = nextQueryId(queries);
  const now = new Date().toISOString();
  const query: EdcQuery = {
    id,
    subject: context.subject,
    form: context.form,
    field: context.field,
    priority: context.priority,
    text: context.text,
    visit: context.visit || "",
    site: context.site || "",
    status: "Open",
    history: [`${actor.toUpperCase()} · ${new Date().toLocaleString()}: Created — ${context.text}`],
    createdAt: now,
    createdBy: actor.toUpperCase(),
    updatedAt: now,
    updatedBy: actor.toUpperCase(),
  };
  writeStore(trial, {
    ...store,
    queries: [...queries, query],
    audit: [...(store.audit || []), auditEntry(actor, "QUERY CREATED", `${id} · ${context.subject} · ${context.form} / ${context.field}`)],
  });
  notifyQueriesChanged();
  return query;
};

export const respondToQuery = (trial: string, actor: string, id: string, response: string) => {
  const note = response.trim();
  if (!note) return;
  const store = readStore(trial);
  const queries = store.queries || [];
  if (!queries.some(query => query.id === id)) return;
  writeStore(trial, {
    ...store,
    queries: queries.map(query => query.id === id
      ? {
          ...query,
          status: "Answered" as EdcQueryStatus,
          history: [...query.history, `${actor.toUpperCase()} · ${new Date().toLocaleString()}: Response — ${note}`],
          updatedAt: new Date().toISOString(),
          updatedBy: actor.toUpperCase(),
        }
      : query),
    audit: [...(store.audit || []), auditEntry(actor, "QUERY RESPONSE", `${id} responded by ${actor.toUpperCase()}: ${note}`)],
  });
  notifyQueriesChanged();
};

export const advanceItemQuery = (trial: string, actor: string, id: string) => {
  const store = readStore(trial);
  const queries = store.queries || [];
  const target = queries.find(query => query.id === id);
  if (!target) return;
  const status = nextQueryStatus[target.status];
  writeStore(trial, {
    ...store,
    queries: queries.map(query => query.id === id
      ? {
          ...query,
          status,
          history: [...query.history, `${actor.toUpperCase()} · ${new Date().toLocaleString()}: ${query.status} → ${status}`],
          updatedAt: new Date().toISOString(),
          updatedBy: actor.toUpperCase(),
        }
      : query),
    audit: [...(store.audit || []), auditEntry(actor, "QUERY STATUS", `${id}: ${target.status} → ${status}`)],
  });
  notifyQueriesChanged();
};

export const closeItemQuery = (trial: string, actor: string, id: string) => {
  const store = readStore(trial);
  const queries = store.queries || [];
  const target = queries.find(query => query.id === id);
  if (!target || target.status === "Closed") return;
  writeStore(trial, {
    ...store,
    queries: queries.map(query => query.id === id
      ? {
          ...query,
          status: "Closed" as EdcQueryStatus,
          history: [...query.history, `${actor.toUpperCase()} · ${new Date().toLocaleString()}: Closed`],
          updatedAt: new Date().toISOString(),
          updatedBy: actor.toUpperCase(),
        }
      : query),
    audit: [...(store.audit || []), auditEntry(actor, "QUERY CLOSED", `${id} closed by ${actor.toUpperCase()}`)],
  });
  notifyQueriesChanged();
};

type ItemQueryButtonProps = {
  trial: string;
  site: string;
  subject: string;
  visit: string;
  form: string;
  field: string;
  role: string;
  label?: string;
};

export function ItemQueryButton({ trial, site, subject, visit, form, field, role, label = "Query" }: ItemQueryButtonProps) {
  const [open, setOpen] = useState(false);
  const [queries, setQueries] = useState<EdcQuery[]>([]);
  const [text, setText] = useState("");
  const [priority, setPriority] = useState("Normal");
  const [response, setResponse] = useState("");
  const canCreate = canCreateQueries(role);
  const refresh = () => setQueries(queriesFor(trial, subject, form, field));

  useEffect(() => {
    if (open) refresh();
  }, [open]);

  const openCount = queries.filter(query => query.status !== "Closed").length;

  return (
    <>
      <button
        type="button"
        className={`item-query-btn ${openCount ? "has-open" : ""}`}
        onClick={event => { event.preventDefault(); event.stopPropagation(); refresh(); setOpen(true); }}
        title={`Create or review a data query for ${field}`}
      >
        {label}{openCount ? ` (${openCount})` : ""}
      </button>
      {open && (
        <div className="item-query-overlay" onClick={() => setOpen(false)}>
          <div className="item-query-modal" onClick={event => event.stopPropagation()}>
            <header>
              <b>Data Query · {field}</b>
              <button type="button" onClick={() => setOpen(false)}>✕</button>
            </header>
            <p className="item-query-context">{trial} · {site} · {subject} · {visit} · {form}</p>
            {queries.length === 0
              ? <p className="item-query-empty">No data query exists for this item yet.</p>
              : <div className="item-query-list">
                  {queries.map(query => (
                    <div className={`item-query-item status-${query.status.toLowerCase()}`} key={query.id}>
                      <div className="item-query-head"><b>{query.id}</b><span>{query.priority} priority</span><em>{query.status}</em></div>
                      <p className="item-query-text">{query.text}</p>
                      <div className="item-query-history">{query.history.map((line, index) => <small key={index}>{line}</small>)}</div>
                      {query.status !== "Closed" && role === "crc" && (
                        <div className="item-query-respond">
                          <input value={response} onChange={event => setResponse(event.target.value)} placeholder="CRC response or clarification" />
                          <button type="button" onClick={() => { respondToQuery(trial, role, query.id, response); setResponse(""); refresh(); }}>Send Response</button>
                        </div>
                      )}
                      {query.status !== "Closed" && canCreate && (
                        <div className="item-query-advance">
                          <button type="button" onClick={() => { advanceItemQuery(trial, role, query.id); refresh(); }}>{query.status} → {nextQueryStatus[query.status]}</button>
                          <button type="button" className="close-query" onClick={() => { closeItemQuery(trial, role, query.id); refresh(); }}>Close Query</button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>}
            {canCreate ? (
              <div className="item-query-create">
                <label>Priority
                  <select value={priority} onChange={event => setPriority(event.target.value)}>
                    <option>Normal</option><option>High</option><option>Critical</option>
                  </select>
                </label>
                <textarea value={text} onChange={event => setText(event.target.value)} placeholder={`Non-leading query text for ${field}`} />
                <button
                  type="button"
                  className="submit-review"
                  disabled={!text.trim()}
                  onClick={() => { createItemQuery(trial, role, { subject, form, field, priority, text: text.trim(), visit, site }); setText(""); setPriority("Normal"); refresh(); }}
                >
                  Create Query
                </button>
              </div>
            ) : (
              <p className="item-query-note">Data queries on this item are created by the CRA, Data Manager, Medical Monitor, PV, or Administrator. The assigned CRC responds from this panel.</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
