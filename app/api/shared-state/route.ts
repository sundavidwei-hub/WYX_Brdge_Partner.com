import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import path from "node:path";
import { randomBytes, timingSafeEqual, createHash } from "node:crypto";

export const dynamic = "force-dynamic";

/**
 * Server-side shared review workspace.
 *
 * The platform is a browser-local demonstration. This route is the single
 * exception: an administrator publishes a snapshot of their browser workspace
 * and any signed-in device can restore it.
 *
 * Version 2 deliberately separates metadata from document bytes:
 *   shared-state.json          small manifest (module keys + blob descriptors)
 *   shared-state-blobs/<sha>   one raw file per published document
 *
 * A 1 GB document library cannot travel through a home tunnel in one JSON
 * response. The manifest restores the whole workspace in seconds; documents
 * are fetched individually, on demand, and are immutable at the edge because
 * their id is the sha256 of their bytes. Publishing is also incremental: only
 * blobs that are not already on the server are uploaded, so a large library
 * can be published across several sessions without losing progress.
 *
 * Nothing here is a GxP record — this is a review convenience, not an audit
 * trail. See the client module for the full caveat.
 */

type AccessConfig = { staff?: { roles?: string[]; password?: string } };

export type SharedBlobDescriptor = { key: string; id: string; mime: string; size: number };

type Manifest = {
  format: "wyx-shared-workspace/2";
  publishedAt: string;
  publishedBy: string;
  reviewCode: string;
  tier: "staff" | "demo";
  keys: Record<string, string>;
  blobs: SharedBlobDescriptor[];
  counts: {
    keys: number;
    blobs: number;
    activity: number;
    files: number;
    bytes: number;
    requested: number;
    pending: number;
  };
};

/** The original all-in-one-JSON snapshot, retained so an existing file upgrades itself. */
type LegacyManifest = Omit<Manifest, "format" | "blobs" | "counts"> & {
  format: "wyx-shared-workspace/1";
  blobs: { key: string; data: string; mime: string }[];
  counts: Record<string, number>;
};

const MAX_MANIFEST_BYTES = 24 * 1024 * 1024;
const MAX_BLOB_BYTES = 60 * 1024 * 1024;
const MAX_KEYS = 200;
const MAX_BLOBS = 2000;
const SAFE_BLOB_KEY = /^[A-Za-z0-9_-]{1,120}$/;

const statePath = () =>
  process.env.WYX_SHARED_STATE_PATH || path.join(process.cwd(), "shared-state.json");
const blobDir = () =>
  process.env.WYX_SHARED_BLOBS_DIR || path.join(path.dirname(statePath()), "shared-state-blobs");
const accessPath = () =>
  process.env.WYX_PLATFORM_ACCESS_PATH || path.join(process.cwd(), "platform-access.json");

const NO_STORE = { "Cache-Control": "no-store" };

function sameSecret(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function blobId(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function writeBlob(bytes: Uint8Array): Promise<string> {
  const id = blobId(bytes);
  const dir = blobDir();
  await mkdir(dir, { recursive: true });
  const target = path.join(dir, `${id}.bin`);
  if (!(await exists(target))) await writeFile(target, bytes);
  return id;
}

function countWorkspace(keys: Record<string, string>) {
  let activity = 0;
  let files = 0;
  try {
    activity = JSON.parse(keys["wyx-activity-log-v1"] || "[]").length;
  } catch { /* optional */ }
  try {
    const tree = JSON.parse(keys["wyx-etmf-tree-v3"] || "[]") as { kind?: string }[];
    files = Array.isArray(tree) ? tree.filter(entry => entry?.kind === "file").length : 0;
  } catch { /* optional */ }
  return { activity, files };
}

async function writeManifest(manifest: Manifest): Promise<void> {
  await mkdir(path.dirname(statePath()), { recursive: true });
  await writeFile(statePath(), JSON.stringify(manifest), "utf8");
}

/**
 * Read the manifest, transparently upgrading a v1 snapshot in place. The
 * upgrade happens once and preserves the published data and the review code.
 */
async function readWorkspace(): Promise<Manifest | null> {
  let parsed: Manifest | LegacyManifest | null;
  try {
    parsed = JSON.parse(await readFile(statePath(), "utf8")) as Manifest | LegacyManifest;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed.reviewCode !== "string" || !parsed.keys) return null;

  if (parsed.format === "wyx-shared-workspace/2") return parsed as Manifest;
  if (parsed.format !== "wyx-shared-workspace/1" || !Array.isArray(parsed.blobs)) return null;

  const blobs: SharedBlobDescriptor[] = [];
  let bytes = 0;
  for (const item of parsed.blobs as LegacyManifest["blobs"]) {
    if (!item || typeof item.key !== "string" || typeof item.data !== "string") continue;
    if (!SAFE_BLOB_KEY.test(item.key)) continue;
    let raw: Uint8Array;
    try {
      raw = new Uint8Array(Buffer.from(item.data, "base64"));
    } catch {
      continue;
    }
    const id = await writeBlob(raw);
    blobs.push({ key: item.key, id, mime: (item.mime || "application/octet-stream").slice(0, 200), size: raw.length });
    bytes += raw.length;
  }
  const { activity, files } = countWorkspace(parsed.keys);
  const upgraded: Manifest = {
    format: "wyx-shared-workspace/2",
    publishedAt: parsed.publishedAt,
    publishedBy: parsed.publishedBy,
    reviewCode: parsed.reviewCode,
    tier: parsed.tier === "demo" ? "demo" : "staff",
    keys: parsed.keys,
    blobs,
    counts: {
      keys: Object.keys(parsed.keys).length,
      blobs: blobs.length,
      activity,
      files,
      bytes,
      requested: blobs.length,
      pending: 0,
    },
  };
  try {
    await writeManifest(upgraded);
  } catch { /* the in-memory upgrade is still usable for this request */ }
  return upgraded;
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

function metadata(workspace: Manifest) {
  return {
    published: true,
    publishedAt: workspace.publishedAt,
    publishedBy: workspace.publishedBy,
    counts: workspace.counts,
  };
}

function sanitizeKeys(raw: unknown): Record<string, string> {
  const keys: Record<string, string> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return keys;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key.startsWith("wyx-") || key === "wyx-platform-session-v1" || typeof value !== "string") continue;
    if (key.length > 120 || value.length > MAX_MANIFEST_BYTES) continue;
    keys[key] = value;
  }
  return keys;
}

export async function GET(request: Request) {
  const workspace = await readWorkspace();
  if (!workspace) return Response.json({ published: false }, { headers: NO_STORE });

  const url = new URL(request.url);
  const code = url.searchParams.get("code") || "";
  if (!code || !sameSecret(code, workspace.reviewCode)) {
    return Response.json(metadata(workspace), { headers: NO_STORE });
  }

  // An individual document. Content-addressed and immutable, so Cloudflare can
  // serve repeat reviews from its edge instead of David's home tunnel.
  const blobKey = url.searchParams.get("blob") || "";
  if (blobKey) {
    if (!SAFE_BLOB_KEY.test(blobKey)) {
      return Response.json({ error: "Invalid document id." }, { status: 400, headers: NO_STORE });
    }
    const descriptor = workspace.blobs.find(item => item.key === blobKey);
    if (!descriptor) {
      return Response.json({ error: "This document is not published." }, { status: 404, headers: NO_STORE });
    }
    try {
      const bytes = await readFile(path.join(blobDir(), `${descriptor.id}.bin`));
      return new Response(new Uint8Array(bytes), {
        headers: {
          "Content-Type": descriptor.mime || "application/octet-stream",
          "Content-Length": String(bytes.length),
          "Cache-Control": "public, max-age=31536000, immutable",
          // Cloudflare leaves query-string API URLs as DYNAMIC by default; the
          // CDN-specific directive asks the edge to cache the immutable bytes
          // so a second reviewer does not pull them through the home tunnel.
          "CDN-Cache-Control": "public, max-age=31536000, immutable",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch {
      return Response.json({ error: "Document bytes are missing." }, { status: 404, headers: NO_STORE });
    }
  }

  return Response.json(workspace, { headers: NO_STORE });
}

export async function POST(request: Request) {
  const url = new URL(request.url);

  // ---- Per-document binary upload (one request per file, never a giant body).
  const uploadKey = url.searchParams.get("upload") || "";
  if (uploadKey) {
    if (!SAFE_BLOB_KEY.test(uploadKey)) {
      return Response.json({ error: "Invalid document id." }, { status: 400, headers: NO_STORE });
    }
    const password = request.headers.get("x-wyx-admin-password") || "";
    if (!(await isAdmin("admin", password))) {
      return Response.json({ error: "Administrator credential required." }, { status: 401, headers: NO_STORE });
    }
    const declared = Number(request.headers.get("content-length") || 0);
    if (declared > MAX_BLOB_BYTES) {
      return Response.json({ error: "Document exceeds the 60 MB per-file limit." }, { status: 413, headers: NO_STORE });
    }
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await request.arrayBuffer());
    } catch {
      return Response.json({ error: "Could not read the document." }, { status: 400, headers: NO_STORE });
    }
    if (!bytes.length || bytes.length > MAX_BLOB_BYTES) {
      return Response.json({ error: "Document exceeds the 60 MB per-file limit." }, { status: 413, headers: NO_STORE });
    }
    const workspace = await readWorkspace();
    if (!workspace) {
      return Response.json({ error: "Publish the workspace metadata first." }, { status: 409, headers: NO_STORE });
    }
    const mime = (url.searchParams.get("mime") || "application/octet-stream").slice(0, 200);
    const id = await writeBlob(bytes);
    const descriptor: SharedBlobDescriptor = { key: uploadKey, id, mime, size: bytes.length };
    const index = workspace.blobs.findIndex(item => item.key === uploadKey);
    if (index >= 0) workspace.blobs[index] = descriptor;
    else workspace.blobs.push(descriptor);
    workspace.counts.blobs = workspace.blobs.length;
    workspace.counts.pending = Math.max(0, workspace.counts.requested - workspace.blobs.length);
    workspace.counts.bytes = workspace.blobs.reduce((sum, item) => sum + item.size, 0);
    try {
      await writeManifest(workspace);
    } catch {
      return Response.json({ error: "Unable to record the document." }, { status: 500, headers: NO_STORE });
    }
    return Response.json({ ok: true, key: uploadKey, size: bytes.length }, { headers: NO_STORE });
  }

  // ---- Manifest publish (small: module keys and blob descriptors only).
  let body: {
    role?: unknown;
    password?: unknown;
    tier?: unknown;
    keys?: unknown;
    blobs?: unknown;
  };
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_MANIFEST_BYTES * 2) {
    return Response.json({ error: "Manifest exceeds the size limit. Update the platform and publish again." }, { status: 413, headers: NO_STORE });
  }
  try {
    body = JSON.parse(await request.text()) as typeof body;
  } catch {
    return Response.json({ error: "Invalid snapshot." }, { status: 400, headers: NO_STORE });
  }

  const role = typeof body.role === "string" ? body.role : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!(await isAdmin(role, password))) {
    return Response.json({ error: "Administrator credential required to publish." }, { status: 401, headers: NO_STORE });
  }
  if (!body.keys || !Array.isArray(body.blobs)) {
    return Response.json({ error: "Invalid snapshot shape." }, { status: 400, headers: NO_STORE });
  }

  const keys = sanitizeKeys(body.keys);
  if (Object.keys(keys).length > MAX_KEYS || body.blobs.length > MAX_BLOBS) {
    return Response.json({ error: "Too many workspace entries." }, { status: 413, headers: NO_STORE });
  }

  // Descriptors describe documents that should exist; bytes arrive separately.
  // A v1 client may still send inline base64 — accept it so an old bundle keeps working.
  const previous = await readWorkspace();
  const descriptors: SharedBlobDescriptor[] = [];
  for (const item of body.blobs) {
    if (!item || typeof item !== "object") continue;
    const blob = item as { key?: unknown; mime?: unknown; size?: unknown; data?: unknown; id?: unknown };
    if (typeof blob.key !== "string" || !SAFE_BLOB_KEY.test(blob.key)) continue;
    const existing = previous?.blobs.find(entry => entry.key === blob.key);
    if (typeof blob.data === "string" && !existing) {
      try {
        const raw = new Uint8Array(Buffer.from(blob.data, "base64"));
        if (raw.length && raw.length <= MAX_BLOB_BYTES) {
          const id = await writeBlob(raw);
          descriptors.push({ key: blob.key, id, mime: String(blob.mime || "application/octet-stream").slice(0, 200), size: raw.length });
          continue;
        }
      } catch { /* fall through to descriptor-only */ }
    }
    if (existing) descriptors.push(existing);
    else descriptors.push({
      key: blob.key,
      id: typeof blob.id === "string" ? blob.id : "",
      mime: String(blob.mime || "application/octet-stream").slice(0, 200),
      size: Number(blob.size) || 0,
    });
  }

  // Keep the code stable so a link David already shared keeps working.
  const reviewCode = previous?.reviewCode || randomBytes(18).toString("base64url");
  const { activity, files } = countWorkspace(keys);
  const available = descriptors.filter(item => item.id && item.size > 0);
  const workspace: Manifest = {
    format: "wyx-shared-workspace/2",
    publishedAt: new Date().toISOString(),
    publishedBy: role,
    reviewCode,
    tier: body.tier === "demo" ? "demo" : "staff",
    keys,
    blobs: available,
    counts: {
      keys: Object.keys(keys).length,
      blobs: available.length,
      activity,
      files,
      bytes: available.reduce((sum, item) => sum + item.size, 0),
      requested: descriptors.length,
      pending: descriptors.length - available.length,
    },
  };
  try {
    await writeManifest(workspace);
  } catch {
    return Response.json({ error: "Unable to write the shared workspace." }, { status: 500, headers: NO_STORE });
  }

  return Response.json(
    {
      ok: true,
      reviewCode,
      available: available.map(item => item.key),
      pending: workspace.counts.pending,
      ...metadata(workspace),
    },
    { headers: NO_STORE },
  );
}
