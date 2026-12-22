/**
 * Platform access tiers.
 *
 * Two credentials exist, and neither is a substitute for the other:
 *   demo  — CRC / CRA accounts. Public by design; can explore the workspace and
 *           archive their own work, but every write lands in a browser-local
 *           sandbox. CRC keeps the four core demo databases plus the role-scoped
 *           query view over EDC; CRA additionally opens CTMS for PI/site database
 *           and SIV activation work.
 *   staff — company staff under the shared bootstrap credential (admin, PM,
 *           medical, DM, PV). Verified server-side against
 *           `platform-access.json`; the password never reaches the bundle.
 *   working — individually approved accounts. Each account carries its own
 *             role, study and site assignment and a server-issued session
 *             token; first sign-in forces a password change.
 *
 * The demo sandbox works by transparently re-pointing `window.localStorage` at a
 * prefixed namespace, so every existing module continues to read and write
 * `wyx-*` keys without modification while the company workspace stays untouched.
 */

export type AccessTier = "demo" | "staff" | "working";

export const DEMO_PASSWORD = "demo123";
export const DEMO_ROLES = ["crc", "cra"] as const;
export const STAFF_ROLES = ["admin", "pm", "medical", "dm", "pv"] as const;

/**
 * CRC / CRA demonstration accounts start with these four databases. CRA also
 * receives CTMS because PI/site database management and SIV activation are CRA
 * responsibilities; CTMS lifecycle controls remain staff/admin-only in the UI.
 * eTMF and the Activity Log remain company-staff surfaces.
 */
export const DEMO_MODULE_IDS = ["edc", "queries", "pv", "iwrs", "training"] as const;
export const DEMO_CRA_MODULE_IDS = ["ctms"] as const;

/** Roles allowed to add, edit, activate and link PI/site records. */
export const CTMS_PI_SITE_MANAGER_ROLES = ["admin", "pm", "cra"] as const;

export function canManageCtmsPiSite(role: string): boolean {
  return (CTMS_PI_SITE_MANAGER_ROLES as readonly string[]).includes(role);
}

/** CRA (and admin as superuser) completes site visit reports and forks templates. */
export function canWriteCtmsVisitReport(role: string): boolean {
  return role === "cra" || role === "admin";
}

/** PM (and admin as superuser) reviews, comments on and approves site visit reports. */
export function canReviewCtmsVisitReport(role: string): boolean {
  return role === "pm" || role === "admin";
}

/**
 * The company email directory is maintained by the administrator alone. Every
 * other staff role reads it; no demo role sees the module at all.
 */
export function canManageEmailAccounts(role: string): boolean {
  return role === "admin";
}

export function canAccessModule(tier: AccessTier | null, moduleId: string, role?: string): boolean {
  // Staff bootstrap sessions and working accounts whose role is a company role
  // keep the full module set. Working CRC/CRA accounts follow the same module
  // map as demonstration accounts so a role never gains another role's tools.
  if (tier === "staff" || (tier === "working" && role && roleTier(role) === "staff")) return true;
  if (tier === "demo" || tier === "working") {
    if ((DEMO_MODULE_IDS as readonly string[]).includes(moduleId)) return true;
    return role === "cra" && (DEMO_CRA_MODULE_IDS as readonly string[]).includes(moduleId);
  }
  return false;
}

export const DEMO_SANDBOX_PREFIX = "wyxdemo::";
/**
 * Configuration owned by the company workspace, not by a demonstration user.
 * Demo sessions inherit these keys from the unsanitised store so an admin trial
 * rename is visible to CRC/CRA accounts. Writes still land in the sandbox, so
 * the company namespace is never modified from a demo session.
 */
export const DEMO_INHERITED_CONFIG_KEYS = ["wyx-trial-catalog-v1", "wyx-trial-rename-audit-v1"] as const;
export const TRIAL_CATALOG_KEY = DEMO_INHERITED_CONFIG_KEYS[0];
export const TRIAL_RENAME_AUDIT_KEY = DEMO_INHERITED_CONFIG_KEYS[1];
const SESSION_KEY = "wyx-platform-session-v1";
const SANDBOX_FLAG = "__wyxDemoSandboxInstalled";
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type PlatformSession = {
  tier: AccessTier;
  role: string;
  trial?: string;
  startedAt: string;
  accountId?: string;
  sessionToken?: string;
  approverToken?: string;
  accountTrials?: string[];
  accountSites?: string[];
  mustChangePassword?: boolean;
};

export function roleTier(role: string): AccessTier | null {
  if ((DEMO_ROLES as readonly string[]).includes(role)) return "demo";
  if ((STAFF_ROLES as readonly string[]).includes(role)) return "staff";
  return null;
}

export function isDemoRole(role: string): boolean {
  return (DEMO_ROLES as readonly string[]).includes(role);
}

export function readPlatformSession(): PlatformSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PlatformSession>;
    if (!parsed || (parsed.tier !== "demo" && parsed.tier !== "staff" && parsed.tier !== "working")) return null;
    if (typeof parsed.role !== "string") return null;
    // A hand-edited session must not be able to promote a demo role to staff.
    // Working sessions are the only exception: the server token, not the role,
    // determines their authority and is re-verified on restore.
    if (parsed.tier === "working") {
      if (typeof parsed.sessionToken !== "string" || !parsed.sessionToken) return null;
    } else if (roleTier(parsed.role) !== parsed.tier) {
      return null;
    }
    return {
      tier: parsed.tier,
      role: parsed.role,
      trial: typeof parsed.trial === "string" ? parsed.trial : undefined,
      startedAt: typeof parsed.startedAt === "string" ? parsed.startedAt : new Date().toISOString(),
      accountId: typeof parsed.accountId === "string" ? parsed.accountId : undefined,
      sessionToken: typeof parsed.sessionToken === "string" ? parsed.sessionToken : undefined,
      approverToken: typeof parsed.approverToken === "string" ? parsed.approverToken : undefined,
      accountTrials: Array.isArray(parsed.accountTrials)
        ? parsed.accountTrials.filter((value): value is string => typeof value === "string")
        : undefined,
      accountSites: Array.isArray(parsed.accountSites)
        ? parsed.accountSites.filter((value): value is string => typeof value === "string")
        : undefined,
      mustChangePassword: parsed.mustChangePassword === true,
    };
  } catch {
    return null;
  }
}

export function writePlatformSession(session: PlatformSession): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    /* session storage may be unavailable in private mode — the caller still has
       the in-memory state for this page load. */
  }
}

/** Update only the supplied session fields, preserving working-account context. */
export function updatePlatformSession(patch: Partial<PlatformSession>): void {
  const session = readPlatformSession();
  if (!session) return;
  writePlatformSession({ ...session, ...patch });
}

export function clearPlatformSession(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}

// The raw Storage is captured before the shim replaces window.localStorage, so
// sandbox cleanup and archiving never recurse through the shim.
let rawStorage: Storage | null = null;

/** The un-shimmed Storage. Shared-workspace import must target the company namespace. */
export function rawLocalStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  return rawStorage ?? window.localStorage;
}

/**
 * Resolve the original trial identity behind a renamed trial. Trial-specific
 * defaults (site scopes, study codes, visit controls) are keyed to the original
 * name, so they must keep working after an admin rename.
 */
export function baseTrialName(trial: string): string {
  if (typeof window === "undefined") return trial;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(TRIAL_RENAME_AUDIT_KEY) || "[]");
    if (!Array.isArray(parsed)) return trial;
    const renames = parsed.filter((entry): entry is { oldName: string; newName: string } =>
      Boolean(entry && typeof entry === "object" && typeof (entry as { oldName?: unknown }).oldName === "string" && typeof (entry as { newName?: unknown }).newName === "string"));
    let name = trial;
    for (let pass = 0; pass <= renames.length; pass += 1) {
      const match = renames.find(entry => entry.newName === name && entry.oldName !== name);
      if (!match) break;
      name = match.oldName;
    }
    return name;
  } catch {
    return trial;
  }
}

/**
 * Apply admin renames to trial-keyed demo records that predate the rename.
 * Runs before the shim is exposed to modules, so demo data opened after an
 * admin rename still resolves under the new trial name.
 */
/**
 * Repair trial-keyed records left behind by an admin rename. Covers both the
 * company namespace and the prefixed demo sandbox, so every role sees the
 * renamed study with its records intact.
 */
export function migrateTrialKeysFromAudit(): void {
  const store = rawLocalStorage();
  if (!store) return;
  try {
    const parsed: unknown = JSON.parse(store.getItem(TRIAL_RENAME_AUDIT_KEY) || "[]");
    if (!Array.isArray(parsed)) return;
    const renames = parsed.filter((entry): entry is { oldName: string; newName: string } =>
      Boolean(entry && typeof entry === "object" && typeof (entry as { oldName?: unknown }).oldName === "string" && typeof (entry as { newName?: unknown }).newName === "string"));
    for (const rename of renames) {
      const keys: string[] = [];
      for (let index = 0; index < store.length; index += 1) {
        const key = store.key(index);
        if (!key || key.startsWith("wyx-trial-")) continue;
        if (key.startsWith(DEMO_SANDBOX_PREFIX) || key.startsWith("wyx-")) keys.push(key);
      }
      for (const key of keys) {
        const sandbox = key.startsWith(DEMO_SANDBOX_PREFIX);
        const bare = sandbox ? key.slice(DEMO_SANDBOX_PREFIX.length) : key;
        if ((DEMO_INHERITED_CONFIG_KEYS as readonly string[]).includes(bare)) continue;
        const nextBare = bare
          .replaceAll(`/${rename.oldName}/`, `/${rename.newName}/`)
          .replace(new RegExp(`/${escapeRegExp(rename.oldName)}$`), `/${rename.newName}`);
        if (nextBare === bare) continue;
        const nextKey = sandbox ? `${DEMO_SANDBOX_PREFIX}${nextBare}` : nextBare;
        const value = store.getItem(key);
        if (value !== null) store.setItem(nextKey, value);
        store.removeItem(key);
      }
    }
  } catch {
    // A malformed audit must never block sign-in or the demo sandbox.
  }
}

/**
 * Display the EAL- subject prefix under the study's current name. Keys and
 * server records stay on the original EAL identity; only the visible label is
 * rewritten, so site scoping and query matching are unaffected.
 */
export function displaySubjectId(subjectId: string, displayTrial: string): string {
  if (!/^EAL-/i.test(subjectId)) return subjectId;
  const base = baseTrialName(displayTrial);
  if (base !== "EAL-HCC-001") return subjectId;
  const shown = renamedTrialName(base);
  return `${shown}-${subjectId.slice(4)}`;
}

/** Oncology trials carry tumor-assessment efficacy data; all others use generic efficacy. */
export function isOncologyTrial(trial: string): boolean {
  return baseTrialName(trial) === "EAL-HCC-001";
}

/** Resolve a trial name forward through the admin rename audit. */
export function renamedTrialName(trial: string): string {
  if (typeof window === "undefined") return trial;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(TRIAL_RENAME_AUDIT_KEY) || "[]");
    if (!Array.isArray(parsed)) return trial;
    const renames = parsed.filter((entry): entry is { oldName: string; newName: string } =>
      Boolean(entry && typeof entry === "object" && typeof (entry as { oldName?: unknown }).oldName === "string" && typeof (entry as { newName?: unknown }).newName === "string"));
    let name = trial;
    for (let pass = 0; pass <= renames.length; pass += 1) {
      const match = renames.find(entry => entry.oldName === name && entry.newName !== name);
      if (!match) break;
      name = match.newName;
    }
    return name;
  } catch {
    return trial;
  }
}

export function installDemoSandbox(): boolean {
  if (typeof window === "undefined") return false;
  const scope = window as unknown as Record<string, unknown>;
  if (scope[SANDBOX_FLAG]) return true;
  try {
    const real = window.localStorage;
    if (!real) return false;
    rawStorage = real;
    const prefix = DEMO_SANDBOX_PREFIX;

    const sandboxKeys = (): string[] => {
      const keys: string[] = [];
      for (let index = 0; index < real.length; index += 1) {
        const key = real.key(index);
        if (key && key.startsWith(prefix)) keys.push(key.slice(prefix.length));
      }
      for (const key of DEMO_INHERITED_CONFIG_KEYS) {
        if (real.getItem(key) !== null && !keys.includes(key)) keys.push(key);
      }
      return keys;
    };

    const shim = {
      get length(): number {
        return sandboxKeys().length;
      },
      clear(): void {
        sandboxKeys().forEach(key => real.removeItem(prefix + key));
      },
      getItem(key: string): string | null {
        if ((DEMO_INHERITED_CONFIG_KEYS as readonly string[]).includes(key)) {
          return real.getItem(key) ?? real.getItem(prefix + key);
        }
        return real.getItem(prefix + key);
      },
      key(index: number): string | null {
        return sandboxKeys()[index] ?? null;
      },
      removeItem(key: string): void {
        real.removeItem(prefix + key);
      },
      setItem(key: string, value: string): void {
        real.setItem(prefix + key, String(value));
      },
    };

    Object.defineProperty(window, "localStorage", {
      configurable: true,
      enumerable: true,
      value: shim,
    });
    scope[SANDBOX_FLAG] = true;
    migrateTrialKeysFromAudit();
    return true;
  } catch {
    return false;
  }
}

export function clearDemoSandbox(): void {
  if (typeof window === "undefined") return;
  const store = rawStorage ?? window.localStorage;
  try {
    const keys: string[] = [];
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (key && key.startsWith(DEMO_SANDBOX_PREFIX)) keys.push(key);
    }
    keys.forEach(key => store.removeItem(key));
  } catch {
    /* ignore */
  }
}

export type DemoArchive = {
  format: "wyx-demo-archive/1";
  generatedAt: string;
  role: string;
  note: string;
  entries: Record<string, unknown>;
};

export function buildDemoArchive(role: string): DemoArchive {
  const entries: Record<string, unknown> = {};
  if (typeof window !== "undefined") {
    const store = rawStorage ?? window.localStorage;
    try {
      for (let index = 0; index < store.length; index += 1) {
        const key = store.key(index);
        if (!key || !key.startsWith(DEMO_SANDBOX_PREFIX)) continue;
        const shortKey = key.slice(DEMO_SANDBOX_PREFIX.length);
        const value = store.getItem(key);
        try {
          entries[shortKey] = value === null ? null : JSON.parse(value);
        } catch {
          entries[shortKey] = value;
        }
      }
    } catch {
      /* ignore */
    }
  }
  return {
    format: "wyx-demo-archive/1",
    generatedAt: new Date().toISOString(),
    role,
    note:
      "Demonstration sandbox export. Produced from a browser-local namespace; it is not a company record and was never synchronized to the WYX platform.",
    entries,
  };
}

export function downloadDemoArchive(role: string): string {
  const archive = buildDemoArchive(role);
  const stamp = archive.generatedAt.replace(/[:.]/g, "-");
  const filename = `WYX-demo-archive-${role}-${stamp}.json`;
  if (typeof document !== "undefined") {
    const blob = new Blob([JSON.stringify(archive, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }
  return filename;
}
