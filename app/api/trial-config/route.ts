import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { timingSafeEqual } from "node:crypto";

export const dynamic = "force-dynamic";

/**
 * Company-wide trial catalog and rename audit.
 *
 * The platform is browser-local by design, but trial identity is shared
 * configuration: an admin rename must reach a CRA signing in from another
 * device. This route is the single server-side source for that configuration.
 * It is deliberately small — trial names, role assignments and rename history —
 * and is not a GxP record.
 */

type RenameEntry = {
  oldName: string;
  newName: string;
  actor?: string;
  at?: string;
  scope?: string[];
};

type TrialConfig = {
  trials: string[];
  assignments: Record<string, string[]>;
  audit: RenameEntry[];
  updatedAt: string;
  updatedBy: string;
};

type AccessConfig = { staff?: { roles?: string[]; password?: string } };

const configPath = () =>
  process.env.WYX_TRIAL_CONFIG_PATH || path.join(process.cwd(), "trial-config.json");
const accessPath = () =>
  process.env.WYX_PLATFORM_ACCESS_PATH || path.join(process.cwd(), "platform-access.json");
const NO_STORE = { "Cache-Control": "no-store" };
const MAX_TRIALS = 200;
const MAX_AUDIT = 1000;
const MAX_NAME = 160;

function sameSecret(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function isAdmin(role: unknown, password: unknown): Promise<boolean> {
  if (role !== "admin" || typeof password !== "string" || !password) return false;
  try {
    const config = JSON.parse(await readFile(accessPath(), "utf8")) as AccessConfig;
    const expected = config.staff?.password;
    if (!expected || !config.staff?.roles?.includes("admin")) return false;
    return sameSecret(password, expected);
  } catch {
    return false;
  }
}

function cleanTrials(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const value of raw) {
    if (typeof value !== "string") continue;
    const name = value.trim().replace(/\s+/g, " ");
    if (!name || name.length > MAX_NAME) continue;
    if (out.some(item => item.toLowerCase() === name.toLowerCase())) continue;
    out.push(name);
    if (out.length >= MAX_TRIALS) break;
  }
  return out;
}

function cleanAssignments(raw: unknown, trials: string[]): Record<string, string[]> {
  const allowed = new Set(trials);
  const out: Record<string, string[]> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [role, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^[a-z-]{1,40}$/i.test(role)) continue;
    const names = Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string" && allowed.has(item.trim()))
      : [];
    out[role] = Array.from(new Set(names.map(item => item.trim())));
  }
  return out;
}

function cleanAudit(raw: unknown): RenameEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: RenameEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const entry = item as Record<string, unknown>;
    if (typeof entry.oldName !== "string" || typeof entry.newName !== "string") continue;
    const oldName = entry.oldName.trim();
    const newName = entry.newName.trim();
    if (!oldName || !newName || oldName === newName) continue;
    if (oldName.length > MAX_NAME || newName.length > MAX_NAME) continue;
    out.push({
      oldName,
      newName,
      actor: typeof entry.actor === "string" ? entry.actor.slice(0, 40) : undefined,
      at: typeof entry.at === "string" ? entry.at.slice(0, 40) : undefined,
      scope: Array.isArray(entry.scope)
        ? entry.scope.filter((value): value is string => typeof value === "string").slice(0, 20)
        : undefined,
    });
    if (out.length >= MAX_AUDIT) break;
  }
  return out;
}

async function readConfig(): Promise<TrialConfig | null> {
  try {
    const parsed = JSON.parse(await readFile(configPath(), "utf8")) as Partial<TrialConfig>;
    const trials = cleanTrials(parsed.trials);
    if (!trials.length) return null;
    return {
      trials,
      assignments: cleanAssignments(parsed.assignments, trials),
      audit: cleanAudit(parsed.audit),
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
      updatedBy: typeof parsed.updatedBy === "string" ? parsed.updatedBy : "",
    };
  } catch {
    return null;
  }
}

export async function GET() {
  const config = await readConfig();
  return Response.json(
    config
      ? { configured: true, ...config }
      : { configured: false, trials: [], assignments: {}, audit: [], updatedAt: null, updatedBy: null },
    { headers: NO_STORE },
  );
}

export async function POST(request: Request) {
  let body: { role?: unknown; password?: unknown; trials?: unknown; assignments?: unknown; audit?: unknown };
  try {
    body = JSON.parse(await request.text()) as typeof body;
  } catch {
    return Response.json({ error: "Invalid configuration." }, { status: 400, headers: NO_STORE });
  }
  if (!(await isAdmin(body.role, body.password))) {
    return Response.json({ error: "Administrator credential required." }, { status: 401, headers: NO_STORE });
  }
  const trials = cleanTrials(body.trials);
  if (!trials.length) {
    return Response.json({ error: "At least one trial is required." }, { status: 400, headers: NO_STORE });
  }
  const config: TrialConfig = {
    trials,
    assignments: cleanAssignments(body.assignments, trials),
    audit: cleanAudit(body.audit),
    updatedAt: new Date().toISOString(),
    updatedBy: "admin",
  };
  try {
    await mkdir(path.dirname(configPath()), { recursive: true });
    await writeFile(configPath(), JSON.stringify(config, null, 2), "utf8");
  } catch {
    return Response.json({ error: "Unable to save global trial configuration." }, { status: 500, headers: NO_STORE });
  }
  return Response.json({ ok: true, ...config }, { headers: NO_STORE });
}
