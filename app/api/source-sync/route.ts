import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Administrator-only control for the Mac mini's source auto-sync.
 *
 * It runs the same locked script used by com.wyx.source-sync, so a manual
 * force cannot overlap the scheduled job. Authorization reuses the signed
 * tokens issued by /api/access-accounts: a staff admin approver token or a
 * working-mode admin session token. No password is ever sent to this route.
 */

const REPO = "/Users/davidsun/CodeBuddy/20260919204047/wyx-company-website";
const SCRIPT = "/Users/Shared/WYX-Server/source-sync.sh";
const LOG = "/Users/Shared/WYX-Server/source-sync.log";

type SessionPayload = {
  id?: string;
  role?: string;
  mustChange?: boolean;
  exp?: number;
};

const run = promisify(execFile);

const secretPath = () =>
  process.env.WYX_ACCESS_SESSION_SECRET_PATH || path.join(process.cwd(), "access-session-secret.json");

function secret(): Buffer {
  try {
    const existing = readFileSync(secretPath(), "utf8").trim();
    if (/^[0-9a-f]{64}$/.test(existing)) return Buffer.from(existing, "hex");
  } catch {
    /* create below */
  }
  const generated = randomBytes(32);
  try {
    mkdirSync(path.dirname(secretPath()), { recursive: true });
    writeFileSync(secretPath(), generated.toString("hex"), { mode: 0o600 });
    return generated;
  } catch {
    return generated;
  }
}

function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function verifyApprover(token: unknown): boolean {
  if (typeof token !== "string" || !token.startsWith("appr.")) return false;
  const [, body, signature] = token.split(".");
  if (!body || !signature) return false;
  const expected = createHmac("sha256", secret()).update(`approver:${body}`).digest("base64url");
  if (!sameSecret(signature, expected)) return false;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { role?: string; exp?: number };
    return payload.role === "admin" && typeof payload.exp === "number" && payload.exp > Date.now();
  } catch {
    return false;
  }
}

function verifyAdminSession(token: unknown): boolean {
  if (typeof token !== "string" || !token.includes(".")) return false;
  const [body, signature] = token.split(".");
  if (!body || !signature) return false;
  const expected = createHmac("sha256", secret()).update(body).digest("base64url");
  if (!sameSecret(signature, expected)) return false;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
    return Boolean(payload?.id) && payload.role === "admin" && payload.mustChange !== true && typeof payload.exp === "number" && payload.exp > Date.now();
  } catch {
    return false;
  }
}

function authorized(body: { approverToken?: unknown; sessionToken?: unknown }): boolean {
  return verifyApprover(body.approverToken) || verifyAdminSession(body.sessionToken);
}

function forbidden() {
  return Response.json(
    { ok: false, error: "Administrator authorization required." },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

async function status() {
  let head = "unknown";
  let last = "No sync recorded yet.";
  try {
    const { stdout } = await run("/usr/bin/git", ["-C", REPO, "rev-parse", "--short", "HEAD"]);
    head = stdout.trim() || "unknown";
  } catch {
    /* keep unknown */
  }
  try {
    // Read through tail(1) rather than fs.readFile: the route bundler merges
    // same-named fs imports across modules, which can bind this to the callback
    // form of readFile that never resolves here.
    const { stdout } = await run("/usr/bin/tail", ["-n", "1", LOG]);
    const line = stdout.trim();
    if (line) last = line;
  } catch {
    /* keep default */
  }
  return { ok: true, head, last, at: new Date().toISOString() };
}

export async function POST(request: Request) {
  let body: { action?: unknown; approverToken?: unknown; sessionToken?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid request." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  if (!authorized(body)) return forbidden();

  if (body.action === "status") {
    return Response.json(await status(), { headers: { "Cache-Control": "no-store" } });
  }
  if (body.action !== "sync") {
    return Response.json({ ok: false, error: "Unknown action." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  const env = { ...process.env };
  for (const key of ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"]) delete env[key];

  try {
    const { stdout, stderr } = await run("/bin/zsh", [SCRIPT], {
      env,
      timeout: 45000,
      maxBuffer: 1024 * 1024,
    });
    const output = `${stdout}${stderr}`.trim();
    return Response.json(
      { ...(await status()), ok: true, triggered: true, output },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string; message?: string };
    const output = `${failure.stdout || ""}${failure.stderr || ""}`.trim() || failure.message || "Sync failed.";
    return Response.json(
      { ...(await status()), ok: false, triggered: true, output },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
