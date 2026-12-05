import {
  TRIAL_CATALOG_KEY,
  TRIAL_RENAME_AUDIT_KEY,
  migrateTrialKeysFromAudit,
  rawLocalStorage,
} from "./platform-access";

export type GlobalRenameEntry = {
  oldName: string;
  newName: string;
  actor?: string;
  at?: string;
  scope?: string[];
};

export type GlobalTrialConfig = {
  configured?: boolean;
  trials: string[];
  assignments: Record<string, string[]>;
  audit: GlobalRenameEntry[];
  updatedAt?: string | null;
  updatedBy?: string | null;
};

/** Read the company-wide trial configuration. Browser-local state is fallback only. */
export async function fetchGlobalTrialConfig(): Promise<GlobalTrialConfig | null> {
  try {
    const response = await fetch("/api/trial-config", { cache: "no-store" });
    if (!response.ok) return null;
    const config = await response.json() as GlobalTrialConfig;
    if (!config?.configured || !Array.isArray(config.trials) || !config.trials.length) return null;
    return config;
  } catch {
    return null;
  }
}

/**
 * Put the server configuration into the company namespace before any module
 * resolves a trial name. Demo sessions inherit these keys through the sandbox
 * shim, so CRC/CRA see the same catalog and rename audit as staff.
 */
export function applyGlobalTrialConfig(config: GlobalTrialConfig): void {
  const store = rawLocalStorage();
  if (!store) return;
  try {
    store.setItem(
      TRIAL_CATALOG_KEY,
      JSON.stringify({
        trials: config.trials,
        assignments: config.assignments || {},
        updatedAt: config.updatedAt || new Date().toISOString(),
      }),
    );
    store.setItem(TRIAL_RENAME_AUDIT_KEY, JSON.stringify(config.audit || []));
    migrateTrialKeysFromAudit();
  } catch {
    // A storage-restricted browser still keeps the in-memory React state.
  }
}

/** Persist an admin trial create/rename so every device picks it up on boot. */
export async function saveGlobalTrialConfig(
  input: { trials: string[]; assignments: Record<string, string[]>; audit?: GlobalRenameEntry[] },
  role: string,
  password: string,
): Promise<GlobalTrialConfig | null> {
  try {
    let audit = input.audit;
    if (!audit) {
      try {
        audit = JSON.parse(rawLocalStorage()?.getItem(TRIAL_RENAME_AUDIT_KEY) || "[]") as GlobalRenameEntry[];
      } catch {
        audit = [];
      }
    }
    const response = await fetch("/api/trial-config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role,
        password,
        trials: input.trials,
        assignments: input.assignments,
        audit,
      }),
    });
    if (!response.ok) return null;
    const saved = await response.json() as GlobalTrialConfig;
    applyGlobalTrialConfig(saved);
    return saved;
  } catch {
    return null;
  }
}
