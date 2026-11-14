import { readFile } from "node:fs/promises";
import path from "node:path";
import { timingSafeEqual } from "node:crypto";

export const dynamic = "force-dynamic";

/**
 * Server-side credential check for the platform sign-in.
 *
 * The company administrator password must never be shipped to the browser, so
 * this route is the only place it is compared. Credentials live outside the web
 * root, in `platform-access.json` next to the deployed application (override the
 * location with WYX_PLATFORM_ACCESS_PATH). The demo password is intentionally
 * public — it is printed on the sign-in screen — and is only accepted for the
 * CRC / CRA roles.
 */

type TierConfig = { roles?: string[]; password?: string };
type AccessConfig = { demo?: TierConfig; staff?: TierConfig };

const configPath = () =>
  process.env.WYX_PLATFORM_ACCESS_PATH || path.join(process.cwd(), "platform-access.json");

/**
 * Hand the published workspace's review code to any successfully signed-in
 * device. Without this, a colleague who opens the plain /platform URL has no
 * way to discover the shared workspace and silently sees their own empty seed.
 * The code is a review capability, not an authentication credential.
 */
async function publishedReviewCode(): Promise<string> {
  try {
    const statePath = process.env.WYX_SHARED_STATE_PATH || path.join(process.cwd(), "shared-state.json");
    const parsed = JSON.parse(await readFile(statePath, "utf8")) as { reviewCode?: unknown };
    return typeof parsed.reviewCode === "string" ? parsed.reviewCode : "";
  } catch {
    return "";
  }
}

// Deliberately loose: the whole office reaches the server through one tunnel hop,
// so a tight per-IP budget would let one mistyped password lock out everyone.
// At 30 attempts per five minutes a 7-character password remains impractical to
// brute-force, while a shared office IP stays usable.
const MAX_ATTEMPTS = 30;
const WINDOW_MS = 5 * 60 * 1000;

const attempts = new Map<string, { count: number; resetAt: number }>();

function clientKey(request: Request): string {
  const cloudflare = request.headers.get("cf-connecting-ip");
  if (cloudflare) return cloudflare.trim();
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return request.headers.get("x-real-ip") || "local";
}

function sameSecret(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function loadConfig(): Promise<AccessConfig | null> {
  try {
    const parsed = JSON.parse(await readFile(configPath(), "utf8")) as AccessConfig;
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

function throttled(key: string): boolean {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) return false;
  return entry.count >= MAX_ATTEMPTS;
}

function recordFailure(key: string): void {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  entry.count += 1;
}

export async function POST(request: Request) {
  const key = clientKey(request);
  if (throttled(key)) {
    return Response.json(
      { ok: false, error: "TOO_MANY_ATTEMPTS" },
      { status: 429, headers: { "Cache-Control": "no-store" } },
    );
  }

  let role = "";
  let password = "";
  try {
    const body = (await request.json()) as { role?: unknown; password?: unknown };
    role = typeof body.role === "string" ? body.role : "";
    password = typeof body.password === "string" ? body.password : "";
  } catch {
    return Response.json({ ok: false, error: "INVALID_REQUEST" }, { status: 400 });
  }

  if (!role || !password) {
    recordFailure(key);
    return Response.json({ ok: false, error: "INVALID_REQUEST" }, { status: 400 });
  }

  const config = await loadConfig();
  if (!config) {
    return Response.json(
      { ok: false, error: "NOT_CONFIGURED" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const demo = config.demo;
  const staff = config.staff;
  const tier: "demo" | "staff" | null =
    demo?.roles?.includes(role) ? "demo" : staff?.roles?.includes(role) ? "staff" : null;

  if (!tier) {
    recordFailure(key);
    return Response.json({ ok: false }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const expected = tier === "demo" ? demo?.password : staff?.password;
  if (!expected || !sameSecret(password, expected)) {
    recordFailure(key);
    return Response.json({ ok: false }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  attempts.delete(key);
  const reviewCode = await publishedReviewCode();
  return Response.json(
    { ok: true, tier, role, reviewCode },
    { headers: { "Cache-Control": "no-store" } },
  );
}
