/**
 * Cross-database user activity log.
 *
 * Every meaningful action a user performs in any module — sign-in, trial
 * creation, eTMF upload/copy/move/delete, EDC subject registration, PV review
 * comments, IWRS records, and so on — is recorded here with the actor, the
 * database, the action, a free-text detail, and the local date and time.
 *
 * Entries are persisted in `localStorage` under a single key so the Activity
 * Log module can show the full history. In demonstration mode the sandbox shim
 * re-prefixes `localStorage`, so the log stays inside the browser-local
 * namespace exactly like every other `wyx-*` key; the actor and trial come from
 * the (non-shimmed) platform session.
 */

import { readPlatformSession } from "./platform-access";

export type ActivityEntry = {
  id: string;
  /** ISO-8601 timestamp (UTC), used for sorting. */
  iso: string;
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  /** Local wall-clock time, HH:MM:SS. */
  time: string;
  /** Role key, e.g. "admin". */
  actor: string;
  /** Friendly role label, e.g. "System Administrator". */
  roleLabel: string;
  /** Access tier: "demo" | "staff". */
  tier: string;
  /** Trial the action was performed in. */
  trial: string;
  /** Database / surface the action touched. */
  database: string;
  /** Short verb phrase, e.g. "Uploaded files". */
  action: string;
  /** Optional free-text context. */
  detail?: string;
};

const ACTIVITY_KEY = "wyx-activity-log-v1";
const MAX_ENTRIES = 2000;

const ROLE_LABELS: Record<string, string> = {
  admin: "System Administrator",
  crc: "Site Coordinator (CRC)",
  cra: "Clinical Research Associate",
  medical: "Medical Monitor",
  dm: "Data Manager",
  pv: "PV Specialist",
  supply: "Supply Manager",
};

function localParts(value: Date): { date: string; time: string } {
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`,
    time: `${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`,
  };
}

export type RecordActivityInput = {
  database: string;
  action: string;
  detail?: string;
  /** Override the actor; otherwise read from the active session. */
  actor?: string;
  /** Override the role label. */
  roleLabel?: string;
  tier?: string;
  trial?: string;
};

export function recordActivity(input: RecordActivityInput): void {
  if (typeof window === "undefined") return;
  const session = readPlatformSession();
  const actor = input.actor || session?.role || "unknown";
  const tier = input.tier || session?.tier || "unknown";
  const trial = input.trial || session?.trial || "—";
  const roleLabel = input.roleLabel || ROLE_LABELS[actor] || actor;
  const now = new Date();
  const { date, time } = localParts(now);
  const entry: ActivityEntry = {
    id: `${now.getTime()}-${Math.random().toString(16).slice(2, 8)}`,
    iso: now.toISOString(),
    date,
    time,
    actor,
    roleLabel,
    tier,
    trial,
    database: input.database,
    action: input.action,
    detail: input.detail,
  };
  try {
    const raw = window.localStorage.getItem(ACTIVITY_KEY);
    const list: ActivityEntry[] = raw ? JSON.parse(raw) : [];
    list.push(entry);
    if (list.length > MAX_ENTRIES) list.splice(0, list.length - MAX_ENTRIES);
    window.localStorage.setItem(ACTIVITY_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable — non-fatal */
  }
}

export function getActivities(filter?: { database?: string; limit?: number }): ActivityEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ACTIVITY_KEY);
    let list: ActivityEntry[] = raw ? JSON.parse(raw) : [];
    if (filter?.database) list = list.filter((entry) => entry.database === filter.database);
    list = list.slice().sort((a, b) => b.iso.localeCompare(a.iso));
    if (filter?.limit) list = list.slice(0, filter.limit);
    return list;
  } catch {
    return [];
  }
}

export function clearActivities(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ACTIVITY_KEY);
  } catch {
    /* ignore */
  }
}
