import { readFile, writeFile, rename, mkdir } from "node:fs/promises";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { promisify } from "node:util";
import { loadSmtpConfig, sendTextEmail } from "../smtp";

export const dynamic = "force-dynamic";

/**
 * Working-mode access accounts.
 *
 * Demonstration access keeps the shared CRC/CRA credential. Working access is
 * account based: a request is reviewed by an administrator or PM, who assigns
 * the role, studies and sites. The system generates a random password, emails it
 * with a one-time claim link, and forces a policy-compliant password change on
 * first sign-in. Only salted scrypt hashes are stored on disk.
 */

const scrypt = promisify(crypto.scrypt);
const NO_STORE = { "Cache-Control": "no-store" };
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const ROLES = ["admin", "pm", "crc", "cra", "medical", "dm", "pv"] as const;

const PASSWORD_RULE =
  "At least 8 characters, including a lowercase letter, an uppercase letter, a number and a special character.";

type AccountStatus = "pending" | "approved" | "rejected" | "disabled";

type Account = {
  id: string;
  name: string;
  email: string;
  requestedRole: string;
  role: string;
  trials: string[];
  sites: string[];
  status: AccountStatus;
  passwordHash?: string;
  mustChangePassword: boolean;
  inviteTokenHash?: string;
  inviteExpiresAt?: string;
  note?: string;
  createdAt: string;
  decidedAt?: string;
  decidedBy?: string;
  lastLoginAt?: string;
};

type Store = { version: 1; accounts: Account[]; updatedAt: string };

type SessionPayload = {
  id: string;
  role: string;
  email: string;
  trials: string[];
  sites: string[];
  mustChange: boolean;
  iat: number;
  exp: number;
};

const storePath = () =>
  process.env.WYX_ACCESS_ACCOUNTS_PATH || path.join(process.cwd(), "access-accounts.json");
const secretPath = () =>
  process.env.WYX_ACCESS_SESSION_SECRET_PATH || path.join(process.cwd(), "access-session-secret.json");
const accessPath = () =>
  process.env.WYX_PLATFORM_ACCESS_PATH || path.join(process.cwd(), "platform-access.json");
const trialConfigPath = () =>
  process.env.WYX_TRIAL_CONFIG_PATH || path.join(process.cwd(), "trial-config.json");

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: NO_STORE });
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/[\r\n]+/g, " ").trim().slice(0, max) : "";
}

function sameSecret(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString("hex")}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, expected] = stored.split(":");
  if (!salt || !expected || !/^[0-9a-f]+$/i.test(expected)) return false;
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  const expectedBuffer = Buffer.from(expected, "hex");
  return expectedBuffer.length === derived.length && crypto.timingSafeEqual(derived, expectedBuffer);
}

function passwordError(password: unknown): string {
  if (typeof password !== "string") return PASSWORD_RULE;
  if (password.length < 8) return PASSWORD_RULE;
  if (!/[a-z]/.test(password)) return PASSWORD_RULE;
  if (!/[A-Z]/.test(password)) return PASSWORD_RULE;
  if (!/[0-9]/.test(password)) return PASSWORD_RULE;
  if (!/[^A-Za-z0-9]/.test(password)) return PASSWORD_RULE;
  return "";
}

function randomPassword(): string {
  const lower = "abcdefghjkmnpqrstuvwxyz";
  const upper = "ABCDEFGHJKMNPQRSTUVWXYZ";
  const digits = "23456789";
  const special = "!@#$%^&*()-_=+[]{};:,.?";
  const all = lower + upper + digits + special;
  const pick = (set: string) => set[crypto.randomInt(set.length)]!;
  const chars = [pick(lower), pick(upper), pick(digits), pick(special)];
  while (chars.length < 12) chars.push(pick(all));
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swap = crypto.randomInt(index + 1);
    [chars[index], chars[swap]] = [chars[swap]!, chars[index]!];
  }
  return chars.join("");
}

function secret(): Buffer {
  try {
    const existing = readFileSync(secretPath(), "utf8").trim();
    if (/^[0-9a-f]{64}$/.test(existing)) return Buffer.from(existing, "hex");
  } catch {
    /* create below */
  }
  const generated = crypto.randomBytes(32);
  try {
    mkdirSync(path.dirname(secretPath()), { recursive: true });
    writeFileSync(secretPath(), generated.toString("hex"), { mode: 0o600 });
    return generated;
  } catch {
    // A read-only workspace still works for this process; issued sessions do
    // not survive a restart in that configuration.
    return generated;
  }
}

function signSession(account: Account, mustChange: boolean): string {
  const now = Date.now();
  const payload: SessionPayload = {
    id: account.id,
    role: account.role,
    email: account.email,
    trials: account.trials,
    sites: account.sites,
    mustChange,
    iat: now,
    exp: now + (mustChange ? 24 : 12) * 60 * 60 * 1000,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${signature}`;
}

type ApproverPayload = { role: string; exp: number };

function signApprover(role: string): string {
  const payload: ApproverPayload = { role, exp: Date.now() + 12 * 60 * 60 * 1000 };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", secret()).update(`approver:${body}`).digest("base64url");
  return `appr.${body}.${signature}`;
}

function verifyApprover(token: unknown): string | null {
  if (typeof token !== "string" || !token.startsWith("appr.")) return null;
  const [, body, signature] = token.split(".");
  if (!body || !signature) return null;
  const expected = crypto.createHmac("sha256", secret()).update(`approver:${body}`).digest("base64url");
  if (!sameSecret(signature, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as ApproverPayload;
    if (payload.role !== "admin" && payload.role !== "pm") return null;
    return payload.exp > Date.now() ? payload.role : null;
  } catch {
    return null;
  }
}

function verifySession(token: unknown): SessionPayload | null {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;
  const expected = crypto.createHmac("sha256", secret()).update(body).digest("base64url");
  if (!sameSecret(signature, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
    if (!payload?.id || typeof payload.exp !== "number" || payload.exp <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function inviteHash(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

async function readStore(): Promise<Store> {
  try {
    const parsed = JSON.parse(await readFile(storePath(), "utf8")) as Partial<Store>;
    if (!parsed || !Array.isArray(parsed.accounts)) throw new Error("Invalid store");
    return { version: 1, accounts: parsed.accounts as Account[], updatedAt: parsed.updatedAt || "" };
  } catch {
    return { version: 1, accounts: [], updatedAt: "" };
  }
}

let mutationQueue: Promise<unknown> = Promise.resolve();

async function mutate<T>(change: (store: Store) => T | Promise<T>): Promise<T> {
  const run = async () => {
    const store = await readStore();
    const result = await change(store);
    store.updatedAt = new Date().toISOString();
    await mkdir(path.dirname(storePath()), { recursive: true });
    const temp = `${storePath()}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify(store, null, 2), { encoding: "utf8", mode: 0o600 });
    await rename(temp, storePath());
    return result;
  };
  const next = mutationQueue.then(run, run);
  mutationQueue = next.catch(() => undefined);
  return next;
}

function publicAccount(account: Account) {
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    requestedRole: account.requestedRole,
    role: account.role,
    trials: account.trials,
    sites: account.sites,
    status: account.status,
    note: account.note || "",
    createdAt: account.createdAt,
    decidedAt: account.decidedAt || "",
    decidedBy: account.decidedBy || "",
    lastLoginAt: account.lastLoginAt || "",
    mustChangePassword: account.mustChangePassword,
  };
}

async function knownTrials(): Promise<string[]> {
  try {
    const parsed = JSON.parse(await readFile(trialConfigPath(), "utf8")) as { trials?: unknown };
    if (Array.isArray(parsed.trials)) {
      return parsed.trials.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
    }
  } catch {
    /* fall through */
  }
  return [];
}

async function approverRole(body: Record<string, unknown>): Promise<string | null> {
  const tokenRole = verifyApprover(body.approverToken);
  if (tokenRole) return tokenRole;
  const session = verifySession(body.approverSession);
  if (session && !session.mustChange && (session.role === "admin" || session.role === "pm")) {
    return session.role;
  }
  const role = body.approverRole;
  const password = body.approverPassword;
  if ((role === "admin" || role === "pm") && typeof password === "string" && password) {
    try {
      const config = JSON.parse(await readFile(accessPath(), "utf8")) as {
        staff?: { roles?: string[]; password?: string };
      };
      if (config.staff?.roles?.includes(role) && config.staff.password && sameSecret(password, config.staff.password)) {
        return role;
      }
    } catch {
      /* not configured */
    }
  }
  return null;
}

function originFromRequest(request: Request): string {
  const proto = String(request.headers.get("x-forwarded-proto") || "https").split(",")[0]!.trim();
  const host = String(
    request.headers.get("x-forwarded-host") || request.headers.get("host") || "www.wyxbionexus.com",
  ).split(",")[0]!.trim();
  if (!/^[a-z0-9.-]{1,253}$/i.test(host)) return "https://www.wyxbionexus.com";
  return `${proto === "http" ? "http" : "https"}://${host}`;
}

function clientKey(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ||
    String(request.headers.get("x-forwarded-for") || "").split(",")[0] ||
    request.headers.get("x-real-ip") ||
    "local"
  ).trim();
}

const attempts = new Map<string, { count: number; resetAt: number }>();

function throttled(key: string): boolean {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) return false;
  return entry.count >= 20;
}

function recordAttempt(key: string): void {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + 5 * 60 * 1000 });
    return;
  }
  entry.count += 1;
}

// The contact notification goes to the configured mailbox, not to an address
// supplied by the requester. Kept as a separate call so a mail outage cannot
// reject the stored request.
async function notifyContactToConfiguredMailbox(name: string, email: string, role: string, note: string): Promise<boolean> {
  try {
    const config = await loadSmtpConfig();
    if (!config) return false;
    await sendTextEmail({
      to: config.to,
      subject: `WYX access request — ${role} — ${name}`,
      body: [
        "A working-mode access request was submitted from the WYX platform.",
        "",
        `Name: ${name}`,
        `Email: ${email}`,
        `Requested role: ${role}`,
        `Message: ${note || "(none)"}`,
        "",
        "Review it in the platform overview: Access Requests (admin or PM).",
        "",
      ].join("\r\n"),
      replyTo: email,
      source: "access-request",
    });
    return true;
  } catch {
    return false;
  }
}

function cleanList(value: unknown, max: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const cleaned = text(item, maxLength);
    if (cleaned && !out.includes(cleaned)) out.push(cleaned);
    if (out.length >= max) break;
  }
  return out;
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "Invalid request." }, 400);
  }

  const action = text(body.action, 30);
  const rateKey = `${clientKey(request)}:${action}`;
  if (throttled(rateKey)) return json({ ok: false, error: "Too many attempts. Try again later." }, 429);

  // ---- Staff bootstrap: exchange the company credential for a tab token ---
  if (action === "approver-token") {
    recordAttempt(rateKey);
    const role = text(body.approverRole, 30);
    const password = typeof body.approverPassword === "string" ? body.approverPassword : "";
    if ((role === "admin" || role === "pm") && password) {
      try {
        const config = JSON.parse(await readFile(accessPath(), "utf8")) as {
          staff?: { roles?: string[]; password?: string };
        };
        if (config.staff?.roles?.includes(role) && config.staff.password && sameSecret(password, config.staff.password)) {
          attempts.delete(rateKey);
          return json({ ok: true, approverToken: signApprover(role) });
        }
      } catch {
        /* not configured */
      }
    }
    return json({ ok: false, error: "Administrator or PM credential required." }, 401);
  }

  // ---- Public: submit an access request ---------------------------------
  if (action === "request") {
    recordAttempt(rateKey);
    const name = text(body.name, 120);
    const email = text(body.email, 200).toLowerCase();
    const requestedRole = text(body.role, 30);
    const note = text(body.note, 2_000);
    if (!name || !EMAIL_RE.test(email) || !(ROLES as readonly string[]).includes(requestedRole)) {
      return json({ ok: false, error: "Name, a valid work email and a requested role are required." }, 400);
    }
    const store = await readStore();
    const duplicate = store.accounts.find(account => account.email === email && account.status !== "rejected");
    if (duplicate) {
      return json({ ok: true, requestId: duplicate.id, emailSent: false, duplicate: true });
    }
    const account: Account = {
      id: crypto.randomUUID(),
      name,
      email,
      requestedRole,
      role: requestedRole,
      trials: [],
      sites: [],
      status: "pending",
      mustChangePassword: false,
      note,
      createdAt: new Date().toISOString(),
    };
    await mutate(store => {
      store.accounts.push(account);
    });
    const emailSent = await notifyContactToConfiguredMailbox(name, email, requestedRole, note);
    attempts.delete(rateKey);
    return json({ ok: true, requestId: account.id, emailSent });
  }

  // ---- Admin / PM: list requests and decisions ---------------------------
  if (action === "list") {
    if (!(await approverRole(body))) return json({ ok: false, error: "Administrator or PM access required." }, 401);
    const store = await readStore();
    const accounts = [...store.accounts].reverse().map(publicAccount);
    return json({ ok: true, accounts });
  }

  // ---- Admin / PM: approve with role, studies and sites ------------------
  if (action === "approve") {
    if (!(await approverRole(body))) return json({ ok: false, error: "Administrator or PM access required." }, 401);
    const reviewer = (await approverRole(body))!;
    const id = text(body.id, 80);
    const role = text(body.role, 30);
    if (!(ROLES as readonly string[]).includes(role)) {
      return json({ ok: false, error: "Select a valid role." }, 400);
    }
    const available = await knownTrials();
    const requested = cleanList(body.trials, 100, 160);
    const trials = available.length ? requested.filter(item => available.includes(item)) : requested;
    const sites = cleanList(body.sites, 100, 120);
    if (!trials.length) {
      return json({ ok: false, error: "Assign at least one study." }, 400);
    }
    const temporaryPassword = randomPassword();
    const passwordHash = await hashPassword(temporaryPassword);
    const inviteToken = crypto.randomBytes(24).toString("base64url");
    const inviteTokenHash = inviteHash(inviteToken);
    const inviteExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const result: { account?: Account } = {};
    const changed = await mutate(store => {
      const account = store.accounts.find(item => item.id === id && item.status === "pending");
      if (!account) return false;
      account.role = role;
      account.trials = trials;
      account.sites = sites;
      account.status = "approved";
      account.passwordHash = passwordHash;
      account.mustChangePassword = true;
      account.inviteTokenHash = inviteTokenHash;
      account.inviteExpiresAt = inviteExpiresAt;
      account.decidedAt = new Date().toISOString();
      account.decidedBy = reviewer;
      result.account = account;
      return true;
    });
    if (!changed || !result.account) {
      return json({ ok: false, error: "This request is no longer pending." }, 404);
    }
    const account = result.account;
    const link = `${originFromRequest(request)}/platform?invite=${inviteToken}`;
    let emailSent = false;
    try {
      await sendTextEmail({
        to: account.email,
        subject: "Your WYX platform access is ready",
        body: [
          `Hello ${account.name},`,
          "",
          "Your access request has been approved by the WYX study team.",
          "",
          `Role: ${role.toUpperCase()}`,
          `Study: ${trials.join(", ")}`,
          `Site: ${sites.length ? sites.join(", ") : "All sites assigned to the study"}`,
          "",
          `Temporary password: ${temporaryPassword}`,
          "",
          `Open this link to sign in and set your own password: ${link}`,
          "",
          `Password rule: ${PASSWORD_RULE}`,
          "You will be asked to change the temporary password before entering the workspace.",
          "",
          "If you did not request WYX access, contact support@wyxbionexus.com.",
          "",
        ].join("\r\n"),
        replyTo: "support@wyxbionexus.com",
        source: "access-invite",
      });
      emailSent = true;
    } catch (error) {
      console.error("WYX access invite delivery failed:", error instanceof Error ? error.message : error);
    }
    return json({ ok: true, account: publicAccount(account), emailSent });
  }

  // ---- Admin / PM: reject ------------------------------------------------
  if (action === "reject") {
    if (!(await approverRole(body))) return json({ ok: false, error: "Administrator or PM access required." }, 401);
    const reviewer = (await approverRole(body))!;
    const id = text(body.id, 80);
    await mutate(store => {
      const account = store.accounts.find(item => item.id === id && item.status === "pending");
      if (account) {
        account.status = "rejected";
        account.decidedAt = new Date().toISOString();
        account.decidedBy = reviewer;
      }
    });
    return json({ ok: true });
  }

  // ---- Working-mode login ------------------------------------------------
  if (action === "login") {
    recordAttempt(rateKey);
    const email = text(body.email, 200).toLowerCase();
    const password = typeof body.password === "string" ? body.password : "";
    const store = await readStore();
    const account = store.accounts.find(item => item.email === email);
    if (!account || account.status !== "approved" || !account.passwordHash || !(await verifyPassword(password, account.passwordHash))) {
      return json({ ok: false, error: "The email or password is incorrect, or this account is not active." }, 401);
    }
    await mutate(store => {
      const target = store.accounts.find(item => item.id === account.id);
      if (target) target.lastLoginAt = new Date().toISOString();
    });
    attempts.delete(rateKey);
    return json({
      ok: true,
      mustChangePassword: account.mustChangePassword,
      sessionToken: signSession(account, account.mustChangePassword),
      account: publicAccount(account),
    });
  }

  // ---- One-time invite link from the email -------------------------------
  if (action === "claim") {
    recordAttempt(rateKey);
    const token = typeof body.token === "string" ? body.token.trim() : "";
    if (!token) return json({ ok: false, error: "Invalid invitation link." }, 400);
    const result: { account?: Account } = {};
    await mutate(store => {
      const account = store.accounts.find(
        item => item.inviteTokenHash === inviteHash(token) && item.status === "approved",
      );
      if (!account || !account.inviteExpiresAt || Date.parse(account.inviteExpiresAt) <= Date.now()) return;
      account.inviteTokenHash = undefined;
      account.inviteExpiresAt = undefined;
      account.lastLoginAt = new Date().toISOString();
      result.account = account;
    });
    if (!result.account) {
      return json({ ok: false, error: "This invitation link has expired or has already been used. Sign in with your email and temporary password instead." }, 401);
    }
    const account = result.account;
    attempts.delete(rateKey);
    return json({
      ok: true,
      mustChangePassword: true,
      sessionToken: signSession(account, true),
      account: publicAccount(account),
    });
  }

  // ---- First sign-in / routine password change ---------------------------
  if (action === "change-password") {
    const session = verifySession(body.sessionToken);
    if (!session) return json({ ok: false, error: "Your sign-in session has expired. Please sign in again." }, 401);
    const error = passwordError(body.newPassword);
    if (error) return json({ ok: false, error }, 400);
    const newPassword = body.newPassword as string;
    const current = await readStore();
    const target = current.accounts.find(item => item.id === session.id && item.status === "approved");
    if (!target || !target.passwordHash) {
      return json({ ok: false, error: "This account is no longer active." }, 404);
    }
    if (!session.mustChange && !(await verifyPassword(String(body.currentPassword || ""), target.passwordHash))) {
      return json({ ok: false, error: "The current password is incorrect." }, 401);
    }
    const hash = await hashPassword(newPassword);
    await mutate(store => {
      const current = store.accounts.find(item => item.id === target.id);
      if (current) {
        current.passwordHash = hash;
        current.mustChangePassword = false;
        current.inviteTokenHash = undefined;
        current.inviteExpiresAt = undefined;
      }
    });
    const refreshed = { ...target, passwordHash: hash, mustChangePassword: false };
    return json({
      ok: true,
      sessionToken: signSession(refreshed, false),
      account: publicAccount(refreshed),
    });
  }

  // ---- Session restore ---------------------------------------------------
  if (action === "profile") {
    const session = verifySession(body.sessionToken);
    if (!session) return json({ ok: false, error: "Session expired." }, 401);
    const store = await readStore();
    const account = store.accounts.find(item => item.id === session.id && item.status === "approved");
    if (!account) return json({ ok: false, error: "Account unavailable." }, 401);
    return json({
      ok: true,
      mustChangePassword: account.mustChangePassword,
      sessionToken: signSession(account, account.mustChangePassword),
      account: publicAccount(account),
    });
  }

  return json({ ok: false, error: "Unknown action." }, 400);
}
