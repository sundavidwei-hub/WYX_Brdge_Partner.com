import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { randomBytes, timingSafeEqual } from "node:crypto";

export const dynamic = "force-dynamic";

/**
 * Server-side shared review workspace.
 *
 * The platform is a browser-local demonstration: eTMF metadata, the activity
 * log, EDC state and uploaded file bytes live in each visitor's own browser.
 * This route is the single exception. An administrator can publish a complete
 * snapshot of their browser workspace into a file next to the deployed app;
 * anyone holding the private review code can load that exact snapshot into
 * their own browser. Nothing here is a GxP record — see the client module.
 */

type AccessConfig = { staff?: { roles?: string[]; password?: string } };

export type SharedBlob = { key: string; data: string; mime: string };

type SharedWorkspace = {
  format: "wyx-shared-workspace/1";
  publishedAt: string;
  publishedBy: string;
  reviewCode: string;
  tier: "staff" | "demo";
  keys: Record<string, string>;
  blobs: SharedBlob[];
  counts: { keys: number; blobs: number; activity: number; files: number; bytes: number };
};

const MAX_BODY_BYTES = 96 * 1024 * 1024;
const MAX_KEYS = 200;
const MAX_BLOBS = 500;

const statePath = () =>
  process.env.WYX_SHARED_STATE_PATH || path.join(process.cwd(), "shared-state.json");
const accessPath = () =>
  process.env.WYX_PLATFORM_ACCESS_PATH || path.join(process.cwd(), "platform-access.json");

const NO_STORE = { "Cache-Control": "no-store" };

function sameSecret(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function readWorkspace(): Promise<SharedWorkspace | null> {
  try {
    const parsed = JSON.parse(await readFile(statePath(), "utf8")) as SharedWorkspace;
    if (parsed?.format !== "wyx-shared-workspace/1" || typeof parsed.reviewCode !== "string") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function isAdmin(role: string, password: string): Promise<boolean> {
  if (role !== "admin" || !password) return false;
  try {
    const config = JSON.parse(await readFile(accessPath(), "utf8")) as AccessConfig;
    const expected = config.staff?.password;
    if (!expected || !config.staff?.roles?.includes("admin")) return false;
    return sameSecret(password, expected);
  } catch {
    return false;
  }
}

function metadata(workspace: SharedWorkspace) {
  return {
    published: true,
    publishedAt: workspace.publishedAt,
    publishedBy: workspace.publishedBy,
    counts: workspace.counts,
  };
}

export async function GET(request: Request) {
  const workspace = await readWorkspace();
  if (!workspace) {
    return Response.json({ published: false }, { headers: NO_STORE });
  }
  const code = new URL(request.url).searchParams.get("code") || "";
  if (!code || !sameSecret(code, workspace.reviewCode)) {
    // Metadata only: callers can see that a newer snapshot exists, but cannot
    // read the documents without the private review link.
    return Response.json(metadata(workspace), { headers: NO_STORE });
  }
  return Response.json(workspace, { headers: NO_STORE });
}

export async function POST(request: Request) {
  let body: {
    role?: unknown;
    password?: unknown;
    tier?: unknown;
    keys?: unknown;
    blobs?: unknown;
  };

  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY_BYTES) {
    return Response.json({ error: "Snapshot exceeds the 96 MB upload limit." }, { status: 413, headers: NO_STORE });
  }
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) {
      return Response.json({ error: "Snapshot exceeds the 96 MB upload limit." }, { status: 413, headers: NO_STORE });
    }
    body = JSON.parse(text) as typeof body;
  } catch {
    return Response.json({ error: "Invalid snapshot." }, { status: 400, headers: NO_STORE });
  }

  const role = typeof body.role === "string" ? body.role : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!(await isAdmin(role, password))) {
    return Response.json({ error: "Administrator credential required to publish." }, { status: 401, headers: NO_STORE });
  }

  const rawKeys = body.keys;
  const rawBlobs = body.blobs;
  if (!rawKeys || typeof rawKeys !== "object" || Array.isArray(rawKeys) || !Array.isArray(rawBlobs)) {
    return Response.json({ error: "Invalid snapshot shape." }, { status: 400, headers: NO_STORE });
  }

  const keys: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawKeys as Record<string, unknown>)) {
    if (!key.startsWith("wyx-") || key === "wyx-platform-session-v1" || typeof value !== "string") continue;
    if (key.length > 120 || value.length > 24 * 1024 * 1024) continue;
    keys[key] = value;
  }
  if (Object.keys(keys).length > MAX_KEYS) {
    return Response.json({ error: "Too many storage keys." }, { status: 413, headers: NO_STORE });
  }

  const blobs: SharedBlob[] = [];
  for (const item of rawBlobs) {
    if (!item || typeof item !== "object") continue;
    const blob = item as Partial<SharedBlob>;
    if (typeof blob.key !== "string" || typeof blob.data !== "string" || typeof blob.mime !== "string") continue;
    // eTMF payload keys are internal entry ids such as "file-mwflevhh-9oq5n",
    // not wyx-* storage keys; only their length and payload size are bounded.
    if (!blob.key || blob.key.length > 200 || blob.data.length > 55 * 1024 * 1024) continue;
    blobs.push({ key: blob.key.slice(0, 200), data: blob.data, mime: blob.mime.slice(0, 200) });
  }
  if (blobs.length > MAX_BLOBS) {
    return Response.json({ error: "Too many attached documents." }, { status: 413, headers: NO_STORE });
  }

  let activity = 0;
  let files = 0;
  try {
    activity = JSON.parse(keys["wyx-activity-log-v1"] || "[]").length;
  } catch { /* optional */ }
  try {
    const tree = JSON.parse(keys["wyx-etmf-tree-v3"] || "[]") as { kind?: string }[];
    files = Array.isArray(tree) ? tree.filter(entry => entry?.kind === "file").length : 0;
  } catch { /* optional */ }

  const previous = await readWorkspace();
  // Keep the code stable so a link David already shared keeps working after a
  // later publish.
  const reviewCode = previous?.reviewCode || randomBytes(18).toString("base64url");
  const workspace: SharedWorkspace = {
    format: "wyx-shared-workspace/1",
    publishedAt: new Date().toISOString(),
    publishedBy: role,
    reviewCode,
    tier: body.tier === "demo" ? "demo" : "staff",
    keys,
    blobs,
    counts: {
      keys: Object.keys(keys).length,
      blobs: blobs.length,
      activity,
      files,
      bytes: JSON.stringify(keys).length + blobs.reduce((sum, item) => sum + item.data.length, 0),
    },
  };

  try {
    await mkdir(path.dirname(statePath()), { recursive: true });
    await writeFile(statePath(), JSON.stringify(workspace), "utf8");
  } catch {
    return Response.json({ error: "Unable to write the shared workspace." }, { status: 500, headers: NO_STORE });
  }

  return Response.json(
    { ok: true, reviewCode, ...metadata(workspace) },
    { headers: NO_STORE },
  );
}
