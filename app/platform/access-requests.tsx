"use client";

import { useEffect, useState } from "react";

type Account = {
  id: string;
  name: string;
  email: string;
  requestedRole: string;
  role: string;
  trials: string[];
  sites: string[];
  status: string;
  note: string;
  createdAt: string;
  decidedAt: string;
  decidedBy: string;
};

type Props = {
  role: string;
  approverToken: string;
  sessionToken: string;
  trials: string[];
};

const ROLE_LABELS: Record<string, string> = {
  admin: "System Administrator",
  pm: "Project Manager (PM)",
  crc: "Clinical Research Coordinator (CRC)",
  cra: "Clinical Research Associate (CRA)",
  medical: "Medical Monitor",
  dm: "Data Manager",
  pv: "PV Specialist",
};

type ApiResult = {
  ok?: boolean;
  error?: string;
  accounts?: Account[];
  emailSent?: boolean;
};

export default function AccessRequestsPanel({ role, approverToken, sessionToken, trials }: Props) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [decisions, setDecisions] = useState<Record<string, { role: string; trials: string[]; sites: string }>>({});

  const auth = () => (sessionToken
    ? { approverSession: sessionToken }
    : approverToken
      ? { approverToken }
      : { approverRole: role, approverPassword: "" });

  const call = async (body: Record<string, unknown>): Promise<ApiResult> => {
    const response = await fetch("/api/access-accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const result = await response.json() as ApiResult;
    if (!response.ok || !result.ok) throw new Error(result.error || "The request could not be completed.");
    return result;
  };

  const load = async () => {
    setBusy(true);
    try {
      const result = await call({ action: "list", ...auth() });
      setAccounts(result.accounts || []);
      setDecisions(Object.fromEntries((result.accounts || []).filter(item => item.status === "pending").map(item => [
        item.id,
        {
          role: item.requestedRole,
          trials: item.trials.length ? item.trials : trials.slice(0, 1),
          sites: item.sites.join(", "),
        },
      ])));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to load access requests.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, sessionToken]);

  const decide = async (id: string, approve: boolean) => {
    const draft = decisions[id] || { role: "crc", trials: trials.slice(0, 1), sites: "" };
    setBusy(true);
    try {
      const result = await call({
        action: approve ? "approve" : "reject",
        id,
        ...auth(),
        ...(approve
          ? { role: draft.role, trials: draft.trials, sites: draft.sites.split(",").map(item => item.trim()).filter(Boolean) }
          : {}),
      });
      setMessage(
        approve
          ? result.emailSent
            ? "Account approved. The temporary password and sign-in link were emailed to the applicant."
            : "Account approved, but email delivery is not configured on this server. Send the credential manually."
          : "Request rejected.",
      );
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to record this decision.");
    } finally {
      setBusy(false);
    }
  };

  const setDraft = (id: string, patch: Partial<{ role: string; trials: string[]; sites: string }>) => {
    setDecisions(current => {
      const base = current[id] || { role: "crc", trials: trials.slice(0, 1), sites: "" };
      return { ...current, [id]: { ...base, ...patch } };
    });
  };

  const pending = accounts.filter(item => item.status === "pending");
  const decided = accounts.filter(item => item.status !== "pending");

  return (
    <article className="activity-card access-requests">
      <div className="card-head">
        <div>
          <p className="app-eyebrow">Administrator · PM</p>
          <h2>Access requests</h2>
          <p>Review people who asked to join a study. Approval assigns the role, studies and sites, generates a random password, and emails the applicant a one-time sign-in link. The applicant must set a new password before entering the workspace.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={busy}>{busy ? "Loading…" : "Refresh"}</button>
      </div>
      {message && <p className="ar-message" role="status">{message}</p>}
      {!pending.length && !decided.length && <p className="ar-empty">No access requests have been submitted.</p>}
      {pending.map(account => {
        const draft = decisions[account.id] || { role: account.requestedRole, trials: trials.slice(0, 1), sites: "" };
        return (
          <section className="ar-item pending" key={account.id}>
            <div className="ar-head">
              <div>
                <b>{account.name}</b>
                <span>{account.email} · requested {ROLE_LABELS[account.requestedRole] || account.requestedRole}</span>
                <small>{new Date(account.createdAt).toLocaleString()}</small>
              </div>
              <span className="ar-status">Pending</span>
            </div>
            {account.note && <p className="ar-note">“{account.note}”</p>}
            <div className="ar-fields">
              <label>Role
                <select value={draft.role} onChange={event => setDraft(account.id, { role: event.target.value })}>
                  {Object.entries(ROLE_LABELS).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
                </select>
              </label>
              <label>Studies
                <select multiple value={draft.trials} onChange={event => setDraft(account.id, {
                  trials: Array.from(event.target.selectedOptions, option => option.value),
                })}>
                  {trials.map(trial => <option value={trial} key={trial}>{trial}</option>)}
                </select>
              </label>
              <label>Sites <small>comma separated</small>
                <input value={draft.sites} onChange={event => setDraft(account.id, { sites: event.target.value })} placeholder="Site 101, Site 102" />
              </label>
            </div>
            <div className="ar-actions">
              <button type="button" onClick={() => void decide(account.id, true)} disabled={busy || !draft.trials.length}>Approve &amp; email credential</button>
              <button type="button" className="ar-reject" onClick={() => void decide(account.id, false)} disabled={busy}>Reject</button>
            </div>
          </section>
        );
      })}
      {decided.length > 0 && (
        <section className="ar-decided">
          <h3>Previous decisions</h3>
          {decided.map(account => (
            <div className="ar-item decided" key={account.id}>
              <b>{account.name}</b>
              <span>{account.email}</span>
              <span>{account.status} · {ROLE_LABELS[account.role] || account.role}</span>
              <span>Studies: {account.trials.join(", ") || "—"}</span>
              <span>Sites: {account.sites.join(", ") || "All assigned sites"}</span>
              <small>{account.decidedBy ? `${account.decidedBy.toUpperCase()} · ` : ""}{account.decidedAt ? new Date(account.decidedAt).toLocaleString() : ""}</small>
            </div>
          ))}
        </section>
      )}
    </article>
  );
}
