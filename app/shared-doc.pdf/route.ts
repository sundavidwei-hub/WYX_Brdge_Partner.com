import { readFile } from "node:fs/promises";
import path from "node:path";
import { timingSafeEqual } from "node:crypto";

export const dynamic = "force-dynamic";

/**
 * Cacheable document delivery for reviewers.
 *
 * `/api/shared-state?code=…&blob=…` is treated as DYNAMIC by Cloudflare, so
 * every reviewer pulls every PDF through the home tunnel (~30-60 s for 8 MB).
 * A path ending in `.pdf` is cacheable by the CDN's standard cache level, even
 * with a query string. The review code is still validated server-side, so this
 * is not a public document endpoint.
 *
 * The response is content-addressed and immutable; the blob id never changes
 * for the same bytes, so a cached copy is always correct.
 */

type Descriptor = { key: string; id: string; mime: string; size: number };
type Manifest = { reviewCode?: string; blobs?: Descriptor[] };

const statePath = () =>
  process.env.WYX_SHARED_STATE_PATH || path.join(process.cwd(), "shared-state.json");
const blobDir = () =>
  process.env.WYX_SHARED_BLOBS_DIR || path.join(path.dirname(statePath()), "shared-state-blobs");

const NO_STORE = { "Cache-Control": "no-store" };
const SAFE_KEY = /^[A-Za-z0-9_-]{1,120}$/;

function sameSecret(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code") || "";
  const key = url.searchParams.get("key") || "";
  if (!SAFE_KEY.test(key)) return new Response("Not found", { status: 404, headers: NO_STORE });

  let manifest: Manifest;
  try {
    manifest = JSON.parse(await readFile(statePath(), "utf8")) as Manifest;
  } catch {
    return new Response("Not found", { status: 404, headers: NO_STORE });
  }
  if (!sameSecret(code, manifest.reviewCode || "")) {
    return new Response("Not found", { status: 404, headers: NO_STORE });
  }

  const descriptor = (manifest.blobs || []).find(item => item.key === key);
  if (!descriptor) return new Response("Not found", { status: 404, headers: NO_STORE });

  let bytes: Buffer;
  try {
    bytes = await readFile(path.join(blobDir(), `${descriptor.id}.bin`));
  } catch {
    return new Response("Not found", { status: 404, headers: NO_STORE });
  }

  const total = bytes.length;
  const headers: Record<string, string> = {
    "Content-Type": descriptor.mime || "application/octet-stream",
    "Content-Disposition": "inline",
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
    "CDN-Cache-Control": "public, max-age=31536000, immutable",
    // A narrow Vary keeps the response cacheable at the edge; the framework's
    // default RSC Vary list makes Cloudflare treat the response as dynamic.
    "Vary": "Accept-Encoding",
    "X-Content-Type-Options": "nosniff",
  };

  const range = /^bytes=(\d*)-(\d*)$/.exec((request.headers.get("range") || "").trim());
  if (range) {
    let start = range[1] ? Number(range[1]) : 0;
    let end = range[2] ? Number(range[2]) : total - 1;
    if (!range[1] && range[2]) start = Math.max(0, total - Number(range[2]));
    end = Math.min(end, total - 1);
    if (!Number.isFinite(start) || start > end || start >= total) {
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${total}` } });
    }
    const slice = bytes.subarray(start, end + 1);
    return new Response(new Uint8Array(slice), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": String(slice.length) },
    });
  }
  return new Response(new Uint8Array(bytes), { headers: { ...headers, "Content-Length": String(total) } });
}
