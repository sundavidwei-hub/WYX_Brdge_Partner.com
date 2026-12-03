/**
 * Company email address directory.
 *
 * These are directory records for addresses on `wyxbionexus.com`: who owns the
 * address, what it is for, where it forwards, and whether it is active. The
 * administrator creates and edits them; everyone else sees a read-only list.
 *
 * Delivery is real for the addresses listed in `MAIL_ROUTING`: the domain runs
 * Cloudflare Email Routing, which accepts mail on the MX hosts below and
 * forwards the routed local parts to one verified destination inbox. Creating a
 * record in this directory still does NOT create a forwarding rule — the panel
 * marks which addresses are routed so the two never get confused.
 *
 * Storage is a single `wyx-*` key, so the account list travels with the rest of
 * the workspace when the administrator publishes a cross-device review
 * snapshot, and stays inside the sandbox namespace for demo accounts.
 */

export const EMAIL_DOMAIN = "wyxbionexus.com";
export const EMAIL_ACCOUNTS_KEY = "wyx-email-accounts-v1";

/**
 * Live mail routing for the domain, as configured in the Cloudflare zone.
 * Keep this in step with the zone when rules change: MX is route1-3, SPF
 * includes _spf.mx.cloudflare.net, and `routedLocalParts` mirrors the
 * forwarding rules that currently exist.
 */
export const MAIL_ROUTING = {
  enabled: true,
  provider: "Cloudflare Email Routing",
  /** Verified destination inbox that every routed address is forwarded to. */
  destination: "17317263334@163.com",
  mxHosts: ["route1.mx.cloudflare.net", "route2.mx.cloudflare.net", "route3.mx.cloudflare.net"],
  spf: "v=spf1 include:_spf.mx.cloudflare.net ~all",
  verifiedOn: "2026-11-28",
  /** Local parts with a forwarding rule in the zone. Compared case-insensitively. */
  routedLocalParts: ["david.sun", "admin", "administrator", "support"],
} as const;

/** True when the zone actually forwards this address (or alias) today. */
export function isRoutedAddress(value: string): boolean {
  const local = value.includes("@") ? value.split("@")[0] : value;
  return (MAIL_ROUTING.routedLocalParts as readonly string[]).includes(local.toLowerCase());
}

/** True when this directory record ends up in a routed mailbox. */
export function isRoutedAccount(account: Pick<EmailAccount, "localPart" | "aliases" | "status">): boolean {
  if (account.status !== "active") return false;
  if (isRoutedAddress(account.localPart)) return true;
  return (account.aliases ?? []).some(alias => isRoutedAddress(alias));
}

export type EmailAccountKind = "person" | "role" | "group";
export type EmailAccountStatus = "active" | "disabled";

export type EmailAccount = {
  id: string;
  /** Local part exactly as the administrator typed it, e.g. "David.Sun". */
  localPart: string;
  displayName: string;
  kind: EmailAccountKind;
  jobTitle: string;
  department: string;
  /** Destination inbox that receives this address' mail, once routing exists. */
  forwardTo: string;
  /** Additional addresses that resolve to the same mailbox. Lowercase, full. */
  aliases: string[];
  signature: string;
  notes: string;
  status: EmailAccountStatus;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
};

export type EmailDraft = {
  id: string;
  localPart: string;
  displayName: string;
  kind: EmailAccountKind;
  jobTitle: string;
  department: string;
  forwardTo: string;
  aliasText: string;
  signature: string;
  notes: string;
  status: EmailAccountStatus;
};

export type EmailFieldErrors = Partial<Record<"localPart" | "displayName" | "forwardTo" | "aliases", string>>;

export const EMAIL_KIND_LABELS: Record<EmailAccountKind, string> = {
  person: "Personal",
  role: "Role mailbox",
  group: "Group",
};

const LOCAL_PART = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,62}[A-Za-z0-9])?$/;
const EMAIL_ADDRESS = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/** The three addresses the administrator asked for, created on first use. */
export function seedEmailAccounts(stamp: string, actor: string): EmailAccount[] {
  const base = { createdAt: stamp, createdBy: actor, updatedAt: stamp, updatedBy: actor, status: "active" as const };
  return [
    {
      ...base,
      id: "mail-david-sun",
      localPart: "David.Sun",
      displayName: "David Sun",
      kind: "person",
      jobTitle: "",
      department: "Executive",
      forwardTo: MAIL_ROUTING.destination,
      aliases: [],
      signature: "David Sun\nWYX",
      notes: "Primary company contact address.",
    },
    {
      ...base,
      id: "mail-admin",
      localPart: "Admin",
      displayName: "Administrator",
      kind: "role",
      jobTitle: "System Administration",
      department: "IT",
      forwardTo: MAIL_ROUTING.destination,
      aliases: [`administrator@${EMAIL_DOMAIN}`],
      signature: "WYX Administrator\nWYX",
      notes: "Platform administration and account requests.",
    },
    {
      ...base,
      id: "mail-support",
      localPart: "Support",
      displayName: "WYX Support",
      kind: "role",
      jobTitle: "Customer Support",
      department: "Operations",
      forwardTo: MAIL_ROUTING.destination,
      aliases: [],
      signature: "WYX Support\nWYX",
      notes: "Site and sponsor support requests.",
    },
  ];
}

export function addressOf(account: Pick<EmailAccount, "localPart">): string {
  return `${account.localPart}@${EMAIL_DOMAIN}`;
}

export function accountKindLabel(kind: EmailAccountKind): string {
  return EMAIL_KIND_LABELS[kind] || "Personal";
}

function isEmailAccount(value: unknown): value is EmailAccount {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<EmailAccount>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.localPart === "string" &&
    typeof candidate.displayName === "string" &&
    (candidate.status === "active" || candidate.status === "disabled")
  );
}

/** Read the directory, seeding the three starting addresses on first use. */
export function loadEmailAccounts(actor = "ADMIN"): EmailAccount[] {
  if (typeof window === "undefined") return [];
  const stamp = new Date().toISOString();
  try {
    const raw = window.localStorage.getItem(EMAIL_ACCOUNTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const list = parsed.filter(isEmailAccount).map(normalizeAccount);
        // An explicitly emptied directory stays empty; only a missing or
        // unreadable record is re-seeded.
        window.localStorage.setItem(EMAIL_ACCOUNTS_KEY, JSON.stringify(list));
        return list;
      }
    }
  } catch {
    /* fall through to the seed */
  }
  const seeded = seedEmailAccounts(stamp, actor);
  saveEmailAccounts(seeded);
  return seeded;
}

function normalizeAccount(account: EmailAccount): EmailAccount {
  const aliases = Array.isArray(account.aliases) ? account.aliases.filter(item => typeof item === "string") : [];
  // Records saved before routing existed carry no destination; backfill it for
  // addresses the zone genuinely forwards so the table matches reality.
  const routed = isRoutedAddress(account.localPart) || aliases.some(alias => isRoutedAddress(alias));
  const fallbackDestination = MAIL_ROUTING.enabled && routed && account.status !== "disabled" ? MAIL_ROUTING.destination : "";
  return {
    ...account,
    kind: (["person", "role", "group"] as const).includes(account.kind) ? account.kind : "person",
    jobTitle: account.jobTitle || "",
    department: account.department || "",
    forwardTo: account.forwardTo || fallbackDestination,
    aliases,
    signature: account.signature || "",
    notes: account.notes || "",
    createdAt: account.createdAt || new Date().toISOString(),
    createdBy: account.createdBy || "ADMIN",
    updatedAt: account.updatedAt || account.createdAt || new Date().toISOString(),
    updatedBy: account.updatedBy || "ADMIN",
  };
}

export function saveEmailAccounts(accounts: EmailAccount[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(EMAIL_ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    /* storage unavailable — the in-memory list still works for this session */
  }
}

export function emptyDraft(): EmailDraft {
  return {
    id: "",
    localPart: "",
    displayName: "",
    kind: "person",
    jobTitle: "",
    department: "",
    forwardTo: "",
    aliasText: "",
    signature: "",
    notes: "",
    status: "active",
  };
}

export function draftFromAccount(account: EmailAccount): EmailDraft {
  return {
    id: account.id,
    localPart: account.localPart,
    displayName: account.displayName,
    kind: account.kind,
    jobTitle: account.jobTitle,
    department: account.department,
    forwardTo: account.forwardTo,
    aliasText: account.aliases.join("\n"),
    signature: account.signature,
    notes: account.notes,
    status: account.status,
  };
}

/** Split an alias box into normalised, de-duplicated full addresses. */
export function parseAliases(text: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const token of text.split(/[\s,;]+/)) {
    const value = token.trim();
    if (!value) continue;
    const full = value.includes("@") ? value.toLowerCase() : `${value.toLowerCase()}@${EMAIL_DOMAIN}`;
    if (seen.has(full)) continue;
    seen.add(full);
    result.push(full);
  }
  return result;
}

function aliasLocalPart(address: string): string {
  return address.slice(0, address.lastIndexOf("@"));
}

/** Every address the directory already owns, excluding the record being edited. */
function takenAddresses(accounts: EmailAccount[], excludeId: string): Map<string, string> {
  const taken = new Map<string, string>();
  for (const account of accounts) {
    if (account.id === excludeId) continue;
    const label = addressOf(account);
    taken.set(label.toLowerCase(), label);
    for (const alias of account.aliases) taken.set(alias.toLowerCase(), label);
  }
  return taken;
}

export function validateDraft(
  draft: EmailDraft,
  accounts: EmailAccount[],
  editingId: string,
): EmailFieldErrors {
  const errors: EmailFieldErrors = {};
  const localPart = draft.localPart.trim();
  const taken = takenAddresses(accounts, editingId || draft.id);

  if (!localPart) errors.localPart = "Enter the part before @.";
  else if (!LOCAL_PART.test(localPart)) {
    errors.localPart = "Use letters, digits, dots, hyphens or underscores; it cannot start or end with a dot, hyphen or underscore.";
  } else if (localPart.includes("..")) {
    errors.localPart = "Two dots in a row are not allowed.";
  } else {
    const full = `${localPart}@${EMAIL_DOMAIN}`.toLowerCase();
    const owner = taken.get(full);
    if (owner) errors.localPart = `That address already belongs to ${owner}.`;
  }

  if (!draft.displayName.trim()) errors.displayName = "Enter the name shown in the directory.";

  const forwardTo = draft.forwardTo.trim();
  if (forwardTo && !EMAIL_ADDRESS.test(forwardTo)) errors.forwardTo = "Enter a full destination address, for example name@example.com.";

  const aliases = parseAliases(draft.aliasText);
  const ownAddress = `${localPart}@${EMAIL_DOMAIN}`.toLowerCase();
  const collisions = aliases.filter(alias => {
    const owner = taken.get(alias.toLowerCase());
    return Boolean(owner);
  });
  if (collisions.length) {
    errors.aliases = `${collisions[0]} is already in use.`;
  } else if (localPart && aliases.some(alias => alias.toLowerCase() === ownAddress)) {
    errors.aliases = "That alias is the address itself.";
  } else if (aliases.some(alias => !EMAIL_ADDRESS.test(alias) || !alias.endsWith(`@${EMAIL_DOMAIN}`))) {
    errors.aliases = `Aliases must be on @${EMAIL_DOMAIN}.`;
  } else if (aliases.some(alias => !LOCAL_PART.test(aliasLocalPart(alias)))) {
    errors.aliases = "One of the aliases has an invalid local part.";
  }

  return errors;
}

export function draftToAccount(
  draft: EmailDraft,
  existing: EmailAccount | undefined,
  actor: string,
  stamp: string,
): EmailAccount {
  return {
    id: existing?.id || draft.id || `mail-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    localPart: draft.localPart.trim(),
    displayName: draft.displayName.trim(),
    kind: draft.kind,
    jobTitle: draft.jobTitle.trim(),
    department: draft.department.trim(),
    forwardTo: draft.forwardTo.trim().toLowerCase(),
    aliases: parseAliases(draft.aliasText),
    signature: draft.signature,
    notes: draft.notes,
    status: draft.status,
    createdAt: existing?.createdAt || stamp,
    createdBy: existing?.createdBy || actor,
    updatedAt: stamp,
    updatedBy: actor,
  };
}

/** Active records first, then personal before role mailboxes, then by address. */
export function sortEmailAccounts(accounts: EmailAccount[]): EmailAccount[] {
  const order: Record<EmailAccountKind, number> = { person: 0, role: 1, group: 2 };
  return accounts.slice().sort((left, right) => {
    if (left.status !== right.status) return left.status === "active" ? -1 : 1;
    if (order[left.kind] !== order[right.kind]) return order[left.kind] - order[right.kind];
    return left.localPart.localeCompare(right.localPart);
  });
}

export function vcardFor(account: EmailAccount): string {
  const escape = (value: string) => value.replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n");
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `FN:${escape(account.displayName)}`,
    `N:${escape(account.displayName)};;;;`,
    "ORG:WYX",
  ];
  if (account.jobTitle) lines.push(`TITLE:${escape(account.jobTitle)}`);
  if (account.department) lines.push(`X-DEPARTMENT:${escape(account.department)}`);
  lines.push(`EMAIL;TYPE=WORK,INTERNET:${addressOf(account)}`);
  for (const alias of account.aliases) lines.push(`EMAIL;TYPE=WORK,INTERNET:${alias}`);
  if (account.notes) lines.push(`NOTE:${escape(account.notes)}`);
  lines.push(`REV:${account.updatedAt}`, "END:VCARD");
  return lines.join("\r\n");
}

export function directoryCsv(accounts: EmailAccount[]): string {
  const cell = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const rows = [
    ["Address", "Display name", "Kind", "Job title", "Department", "Forwards to", "Aliases", "Status", "Updated", "Updated by"],
    ...sortEmailAccounts(accounts).map(account => [
      addressOf(account),
      account.displayName,
      accountKindLabel(account.kind),
      account.jobTitle,
      account.department,
      account.forwardTo,
      account.aliases.join("; "),
      account.status === "active" ? "Active" : "Disabled",
      account.updatedAt,
      account.updatedBy,
    ]),
  ];
  return rows.map(row => row.map(cell).join(",")).join("\r\n");
}

export function downloadTextFile(filename: string, text: string, mime = "text/plain;charset=utf-8"): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
