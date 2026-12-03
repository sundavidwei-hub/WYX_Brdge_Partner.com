"use client";

/**
 * Email Accounts — administrator console for company addresses.
 *
 * The administrator creates, edits, disables and removes addresses on
 * `wyxbionexus.com`; every other staff role sees the same directory read-only.
 * The domain runs Cloudflare Email Routing, so the panel reports live routing
 * for the addresses that genuinely forward, and marks any record that has no
 * forwarding rule instead of implying that every row is a working mailbox.
 */

import { useEffect, useMemo, useState } from "react";
import { recordActivity } from "./activity-log";
import { canManageEmailAccounts } from "./platform-access";
import {
  EMAIL_DOMAIN,
  MAIL_ROUTING,
  accountKindLabel,
  addressOf,
  directoryCsv,
  downloadTextFile,
  draftFromAccount,
  draftToAccount,
  emptyDraft,
  isRoutedAccount,
  loadEmailAccounts,
  parseAliases,
  saveEmailAccounts,
  sortEmailAccounts,
  validateDraft,
  vcardFor,
  type EmailAccount,
  type EmailDraft,
  type EmailFieldErrors,
} from "./email-directory";

type Props = {
  role: string;
};

export default function EmailAccountsPanel({ role }: Props) {
  const canManage = canManageEmailAccounts(role);
  const [accounts, setAccounts] = useState<EmailAccount[]>([]);
  const [ready, setReady] = useState(false);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | EmailAccount["kind"]>("all");
  const [showDisabled, setShowDisabled] = useState(true);
  const [draft, setDraft] = useState<EmailDraft | null>(null);
  const [errors, setErrors] = useState<EmailFieldErrors>({});
  const [notice, setNotice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState("");

  useEffect(() => {
    setAccounts(loadEmailAccounts("ADMIN"));
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    saveEmailAccounts(accounts);
  }, [accounts, ready]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return sortEmailAccounts(accounts).filter(account => {
      if (!showDisabled && account.status === "disabled") return false;
      if (kindFilter !== "all" && account.kind !== kindFilter) return false;
      if (!needle) return true;
      const haystack = [
        addressOf(account),
        account.displayName,
        account.jobTitle,
        account.department,
        account.forwardTo,
        ...account.aliases,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [accounts, kindFilter, query, showDisabled]);

  const activeCount = accounts.filter(account => account.status === "active").length;
  const aliasCount = accounts.reduce((total, account) => total + account.aliases.length, 0);
  const routedCount = accounts.filter(isRoutedAccount).length;
  const lastUpdated = accounts.reduce((latest, account) => (account.updatedAt > latest ? account.updatedAt : latest), "");

  const startNew = () => {
    setDraft(emptyDraft());
    setErrors({});
    setNotice("");
    setConfirmDelete("");
  };

  const startEdit = (account: EmailAccount) => {
    setDraft(draftFromAccount(account));
    setErrors({});
    setNotice("");
    setConfirmDelete("");
  };

  const patch = (value: Partial<EmailDraft>) => {
    setDraft(current => (current ? { ...current, ...value } : current));
  };

  const save = () => {
    if (!draft || !canManage) return;
    const existing = accounts.find(account => account.id === draft.id);
    const found = validateDraft(draft, accounts, existing?.id || "");
    setErrors(found);
    if (Object.keys(found).length) return;
    const stamp = new Date().toISOString();
    const account = draftToAccount(draft, existing, role.toUpperCase(), stamp);
    setAccounts(current =>
      existing ? current.map(item => (item.id === existing.id ? account : item)) : [...current, account],
    );
    recordActivity({
      database: "Email",
      action: existing ? "Updated email address" : "Created email address",
      detail: addressOf(account),
    });
    setDraft(null);
    setNotice(
      existing
        ? `${addressOf(account)} updated in the directory.`
        : `${addressOf(account)} added to the directory.`,
    );
  };

  const toggleStatus = (account: EmailAccount) => {
    if (!canManage) return;
    const status = account.status === "active" ? "disabled" : "active";
    const stamp = new Date().toISOString();
    setAccounts(current =>
      current.map(item =>
        item.id === account.id ? { ...item, status, updatedAt: stamp, updatedBy: role.toUpperCase() } : item,
      ),
    );
    recordActivity({
      database: "Email",
      action: status === "active" ? "Enabled email address" : "Disabled email address",
      detail: addressOf(account),
    });
    setNotice(`${addressOf(account)} ${status === "active" ? "re-enabled" : "disabled"}.`);
    setDraft(current => (current && current.id === account.id ? { ...current, status } : current));
  };

  const remove = (account: EmailAccount) => {
    if (!canManage) return;
    setAccounts(current => current.filter(item => item.id !== account.id));
    recordActivity({ database: "Email", action: "Removed email address", detail: addressOf(account) });
    setConfirmDelete("");
    if (draft?.id === account.id) setDraft(null);
    setNotice(`${addressOf(account)} removed from the directory.`);
  };

  const copyAddress = async (address: string) => {
    try {
      await navigator.clipboard.writeText(address);
      setNotice(`${address} copied to the clipboard.`);
    } catch {
      setNotice(`Clipboard blocked — select and copy ${address} manually.`);
    }
  };

  const editingExisting = Boolean(draft?.id);

  return (
    <article className="activity-card email-console">
      <div className="card-head email-head">
        <div>
          <p className="app-eyebrow">Company directory · {EMAIL_DOMAIN}</p>
          <h2>Email accounts</h2>
          <p>
            Addresses on {EMAIL_DOMAIN} with their owner, purpose and forwarding target.
            {canManage
              ? " As administrator you can add, edit, disable and remove any address."
              : " The administrator maintains this list; your view is read-only."}
          </p>
        </div>
        <span className="email-counter">
          {activeCount} active · {accounts.length} total
        </span>
      </div>

      <div className="email-facts">
        <span>
          <b>{EMAIL_DOMAIN}</b>
          <small>Domain</small>
        </span>
        <span>
          <b>{aliasCount}</b>
          <small>Aliases</small>
        </span>
        <span>
          <b className={MAIL_ROUTING.enabled ? "email-live" : "email-warn"}>
            {MAIL_ROUTING.enabled ? "Live" : "Not configured"}
          </b>
          <small>Mail routing</small>
        </span>
        <span>
          <b>{lastUpdated ? new Date(lastUpdated).toLocaleDateString() : "—"}</b>
          <small>Last change</small>
        </span>
      </div>

      {MAIL_ROUTING.enabled ? (
        <div className="email-delivery is-live">
          <b>
            Routing live · {routedCount} of {accounts.length} addresses forward to {MAIL_ROUTING.destination}
          </b>
          <span>
            {EMAIL_DOMAIN} runs {MAIL_ROUTING.provider}: MX {MAIL_ROUTING.mxHosts.join(", ")}, SPF{" "}
            <code>{MAIL_ROUTING.spf}</code>. Mail sent to a routed address — including its aliases and any
            capitalisation — is relayed to the verified destination inbox above. Addresses marked “No route”
            are directory records only until a matching forwarding rule is added in the Cloudflare zone.
          </span>
        </div>
      ) : (
        <div className="email-delivery">
          <b>Directory only — these addresses do not receive mail yet.</b>
          <span>
            {EMAIL_DOMAIN} has no MX record, so nothing is delivered to David.Sun, Admin or Support. To make them
            live, turn on Cloudflare Email Routing for the domain (Email → Email Routing in the Cloudflare
            dashboard) and add each address as a custom address with a destination inbox you own.
          </span>
        </div>
      )}

      <div className="email-toolbar">
        <input
          className="email-search"
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="Search address, owner, title or destination"
          aria-label="Search email accounts"
        />
        <select value={kindFilter} onChange={event => setKindFilter(event.target.value as typeof kindFilter)} aria-label="Filter by kind">
          <option value="all">All kinds</option>
          <option value="person">Personal</option>
          <option value="role">Role mailbox</option>
          <option value="group">Group</option>
        </select>
        <label className="email-check">
          <input type="checkbox" checked={showDisabled} onChange={event => setShowDisabled(event.target.checked)} />
          Show disabled
        </label>
        <div className="email-toolbar-actions">
          <button type="button" onClick={() => downloadTextFile(`WYX-email-directory-${new Date().toISOString().slice(0, 10)}.csv`, directoryCsv(accounts), "text/csv;charset=utf-8")}>
            Export CSV
          </button>
          {canManage && (
            <button type="button" className="new-action" onClick={startNew}>
              + New address
            </button>
          )}
        </div>
      </div>

      {notice && <p className="email-notice">{notice}</p>}

      <div className={`email-body${draft ? " with-editor" : ""}`}>
        <div className={`email-table${canManage ? " has-actions" : ""}`} role="table" aria-label="Email accounts">
          <div className="email-row email-row-head" role="row">
            <span role="columnheader">Address</span>
            <span role="columnheader">Owner</span>
            <span role="columnheader">Kind</span>
            <span role="columnheader">Forwards to</span>
            <span role="columnheader">Status</span>
            {canManage && <span role="columnheader">Actions</span>}
          </div>
          {visible.length === 0 && (
            <p className="email-empty">
              {accounts.length === 0
                ? "No addresses yet. Use “New address” to create the first one."
                : "No address matches this search."}
            </p>
          )}
          {visible.map(account => {
            const address = addressOf(account);
            const deleting = confirmDelete === account.id;
            const routeLive = isRoutedAccount(account);
            return (
              <div className={`email-row${account.status === "disabled" ? " is-disabled" : ""}`} role="row" key={account.id}>
                <span role="cell" className="email-address-cell">
                  <button type="button" className="email-address" onClick={() => void copyAddress(address)} title="Copy address">
                    {address}
                  </button>
                  {account.aliases.length > 0 && (
                    <small title={account.aliases.join(", ")}>
                      {account.aliases.length} alias{account.aliases.length === 1 ? "" : "es"}
                    </small>
                  )}
                  <small className={`email-route ${routeLive ? "on" : "off"}`}>
                    {routeLive ? "Route live" : "No route"}
                  </small>
                </span>
                <span role="cell">
                  <b>{account.displayName}</b>
                  <small>{account.jobTitle || account.department || "—"}</small>
                </span>
                <span role="cell" className="email-kind">
                  {accountKindLabel(account.kind)}
                </span>
                <span role="cell" className="email-forward">
                  {account.forwardTo || <em>Not set</em>}
                </span>
                <span role="cell">
                  <em className={`email-status ${account.status}`}>{account.status === "active" ? "Active" : "Disabled"}</em>
                </span>
                {canManage && (
                  <span role="cell" className="email-actions">
                    <button type="button" onClick={() => startEdit(account)}>
                      Edit
                    </button>
                    <button type="button" onClick={() => toggleStatus(account)}>
                      {account.status === "active" ? "Disable" : "Enable"}
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadTextFile(`${address}.vcf`, vcardFor(account), "text/vcard;charset=utf-8")}
                      title="Download contact card"
                    >
                      vCard
                    </button>
                    {deleting ? (
                      <button type="button" className="email-danger" onClick={() => remove(account)}>
                        Confirm remove
                      </button>
                    ) : (
                      <button type="button" className="email-danger" onClick={() => setConfirmDelete(account.id)}>
                        Remove
                      </button>
                    )}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {draft && canManage && (
          <section className="email-editor" aria-label={editingExisting ? "Edit email address" : "New email address"}>
            <header>
              <div>
                <p className="app-eyebrow">{editingExisting ? "Editing" : "New record"}</p>
                <h3>{editingExisting ? addressOf({ localPart: draft.localPart || "address" }) : "Add an email address"}</h3>
              </div>
              <button type="button" className="email-close" onClick={() => setDraft(null)} aria-label="Close editor">
                ×
              </button>
            </header>

            <label>
              <span>Address</span>
              <div className="email-address-input">
                <input
                  value={draft.localPart}
                  onChange={event => {
                    patch({ localPart: event.target.value });
                    setErrors(current => ({ ...current, localPart: undefined }));
                  }}
                  placeholder="David.Sun"
                  autoComplete="off"
                  spellCheck={false}
                />
                <b>@{EMAIL_DOMAIN}</b>
              </div>
              {errors.localPart ? <small className="email-error">{errors.localPart}</small> : <small>Letters, digits, dots, hyphens and underscores.</small>}
            </label>

            <label>
              <span>Display name</span>
              <input
                value={draft.displayName}
                onChange={event => {
                  patch({ displayName: event.target.value });
                  setErrors(current => ({ ...current, displayName: undefined }));
                }}
                placeholder="David Sun"
              />
              {errors.displayName ? <small className="email-error">{errors.displayName}</small> : <small>Shown in this directory and on the contact card.</small>}
            </label>

            <label>
              <span>Kind</span>
              <select value={draft.kind} onChange={event => patch({ kind: event.target.value as EmailDraft["kind"] })}>
                <option value="person">Personal</option>
                <option value="role">Role mailbox</option>
                <option value="group">Group</option>
              </select>
            </label>

            <label>
              <span>Job title</span>
              <input value={draft.jobTitle} onChange={event => patch({ jobTitle: event.target.value })} placeholder="System Administration" />
            </label>

            <label>
              <span>Department</span>
              <input value={draft.department} onChange={event => patch({ department: event.target.value })} placeholder="Operations" />
            </label>

            <label>
              <span>Forward to</span>
              <input
                value={draft.forwardTo}
                onChange={event => {
                  patch({ forwardTo: event.target.value });
                  setErrors(current => ({ ...current, forwardTo: undefined }));
                }}
                placeholder="name@example.com"
                spellCheck={false}
              />
              {errors.forwardTo ? <small className="email-error">{errors.forwardTo}</small> : <small>Used once mail routing is enabled.</small>}
            </label>

            <label className="span-2">
              <span>Aliases</span>
              <textarea
                value={draft.aliasText}
                onChange={event => {
                  patch({ aliasText: event.target.value });
                  setErrors(current => ({ ...current, aliases: undefined }));
                }}
                placeholder={`administrator@${EMAIL_DOMAIN}`}
                rows={2}
              />
              {errors.aliases ? (
                <small className="email-error">{errors.aliases}</small>
              ) : (
                <small>
                  One per line or comma-separated. {parseAliases(draft.aliasText).length} alias
                  {parseAliases(draft.aliasText).length === 1 ? "" : "es"} on @{EMAIL_DOMAIN}.
                </small>
              )}
            </label>

            <label className="span-2">
              <span>Signature</span>
              <textarea value={draft.signature} onChange={event => patch({ signature: event.target.value })} rows={3} placeholder={"Name\nWYX"} />
            </label>

            <label className="span-2">
              <span>Notes</span>
              <textarea value={draft.notes} onChange={event => patch({ notes: event.target.value })} rows={2} placeholder="What this address is for" />
            </label>

            <div className="email-status-toggle span-2">
              <span>Status</span>
              <div>
                <button
                  type="button"
                  className={draft.status === "active" ? "on" : ""}
                  onClick={() => patch({ status: "active" })}
                >
                  Active
                </button>
                <button
                  type="button"
                  className={draft.status === "disabled" ? "on" : ""}
                  onClick={() => patch({ status: "disabled" })}
                >
                  Disabled
                </button>
              </div>
            </div>

            <footer>
              <button type="button" onClick={() => setDraft(null)}>
                Cancel
              </button>
              <button type="button" className="new-action" onClick={save}>
                {editingExisting ? "Save changes" : "Create address"}
              </button>
            </footer>
          </section>
        )}
      </div>

      <p className="email-footnote">
        Records live in this workspace and travel with a published review snapshot. A change here is an
        administrative action on the directory — it is recorded in the Activity Log and does not alter DNS.
      </p>
    </article>
  );
}
