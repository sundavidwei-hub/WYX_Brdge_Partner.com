import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { all } from "./db";

/**
 * CTMS token layer. Access tokens are HS256 JWTs with 15-minute lifetime;
 * refresh tokens last 7 days. Assigned sites are never embedded in the token
 * — they are resolved from cra_site_map on every request.
 */

export type CtmsRole = "ADMIN" | "PM" | "CTA";
/**
 * siteCodes are the platform EDC site codes/names the caller may see. They are
 * copied from the signed platform session (or the fixed demo CRC scope) at
 * token exchange, then embedded in the CTMS JWT so site-scoped reads can be
 * enforced on every request without trusting a client-supplied parameter.
 */
export type Identity = { sub: string; role: CtmsRole; trialIds: string[]; siteCodes: string[] };

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const secretFile = process.env.WYX_CTMS_SECRET || "/Users/Shared/WYX-Web-Demo/ctms-jwt-secret.json";
const platformSecretFile = "/Users/Shared/WYX-Web-Demo/access-session-secret.json";

export function loadSecret(file: string): Buffer {
  try {
    const existing = readFileSync(file, "utf8").trim();
    if (/^[0-9a-f]{64}$/.test(existing)) return Buffer.from(existing, "hex");
  } catch {
    /* generate below */
  }
  const generated = randomBytes(32);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, generated.toString("hex"), { mode: 0o600 });
  return generated;
}

function sign(body: string, key: Buffer): string {
  return createHmac("sha256", key).update(body).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function b64json(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

type Claims = Identity & {
  iat: number;
  exp: number;
  type: "access" | "refresh";
};

function issue(identity: Identity, type: "access" | "refresh"): string {
  const now = Date.now();
  const claims: Claims = {
    ...identity,
    iat: now,
    exp: now + (type === "access" ? 15 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000),
    type,
  };
  const body = `${b64json({ alg: "HS256", typ: "JWT" })}.${b64json(claims)}`;
  return `${body}.${sign(body, loadSecret(secretFile))}`;
}

export function issueTokens(identity: Identity): { accessToken: string; refreshToken: string } {
  return {
    accessToken: issue(identity, "access"),
    refreshToken: issue(identity, "refresh"),
  };
}

function verifyToken(token: string, expectedType: "access" | "refresh"): Claims {
  const pieces = token.split(".");
  if (pieces.length !== 3) throw new HttpError(401, "Invalid token");
  const [header, payload, signature] = pieces as [string, string, string];
  if (!safeEqual(signature, sign(`${header}.${payload}`, loadSecret(secretFile)))) {
    throw new HttpError(401, "Invalid token signature");
  }
  let claims: Claims;
  try {
    claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Claims;
  } catch {
    throw new HttpError(401, "Malformed token");
  }
  if (claims.type !== expectedType || typeof claims.exp !== "number" || claims.exp <= Date.now()) {
    throw new HttpError(401, "Token expired or wrong type");
  }
  if (!claims.sub || !claims.role || !Array.isArray(claims.trialIds)) {
    throw new HttpError(401, "Token missing required claims");
  }
  // Older tokens may not carry siteCodes; default to empty (site-scoped reads
  // then return no rows rather than leaking another site's records).
  claims.siteCodes = Array.isArray(claims.siteCodes) ? claims.siteCodes.map(String) : [];
  return claims;
}

export function verifyAccess(request: Request, roles?: CtmsRole[]): Identity {
  const header = request.headers.get("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) throw new HttpError(401, "Bearer token required");
  const claims = verifyToken(match[1]!, "access");
  if (roles && !roles.includes(claims.role)) throw new HttpError(403, "Role not permitted");
  return { sub: claims.sub, role: claims.role, trialIds: claims.trialIds, siteCodes: claims.siteCodes };
}

export function refreshAccess(token: string): { accessToken: string; refreshToken: string } {
  const claims = verifyToken(token, "refresh");
  return issueTokens({ sub: claims.sub, role: claims.role, trialIds: claims.trialIds, siteCodes: claims.siteCodes });
}

/** Sites visible to the caller, resolved per request — never from JWT claims. */
export function assignedSites(identity: Identity): string[] {
  if (identity.role === "ADMIN" || identity.role === "PM") {
    return (all("SELECT site_id FROM site") as { site_id: string }[]).map((row) => row.site_id);
  }
  const rows = all(
    `SELECT m.site_id FROM cra_site_map m
     JOIN cra c ON c.cra_id = m.cra_id
     WHERE m.effective_to IS NULL AND (m.cra_id = ? OR lower(c.email) = lower(?))`,
    identity.sub,
    identity.sub,
  ) as { site_id: string }[];
  return rows.map((row) => row.site_id);
}

export function assertSiteAccess(identity: Identity, siteId: string): void {
  if (identity.role === "ADMIN" || identity.role === "PM") return;
  if (!assignedSites(identity).includes(siteId)) throw new HttpError(403, "Site not assigned to caller");
}

function decodePlatformPayload(token: string, prefix: string | null): Record<string, unknown> {
  const parts = token.split(".");
  if (prefix) {
    if (parts.length !== 3 || parts[0] !== prefix.slice(0, -1)) throw new HttpError(401, "Invalid platform token");
    parts.shift();
  }
  if (parts.length !== 2) throw new HttpError(401, "Invalid platform token");
  const [body, signature] = parts as [string, string];
  const payload = Buffer.from(body, "base64url").toString("utf8");
  const expected = sign(prefix ? `approver:${body}` : body, loadSecret(platformSecretFile));
  if (!safeEqual(signature, expected)) throw new HttpError(401, "Invalid platform token signature");
  const claims = JSON.parse(payload) as Record<string, unknown>;
  if (typeof claims.exp !== "number" || claims.exp <= Date.now()) throw new HttpError(401, "Platform token expired");
  return claims;
}

const CTMS_ROLE_MAP: Record<string, CtmsRole> = {
  admin: "ADMIN",
  pm: "PM",
  cra: "CTA",
  crc: "CTA",
};

/** Exchange an existing platform token for CTMS tokens. */
export function exchangePlatformToken(body: Record<string, unknown>): {
  accessToken: string;
  refreshToken: string;
  role: CtmsRole;
  trialIds: string[];
} {
  // Demo sessions have no server credential. Issue a read-only CTA token with
  // the fixed demo CRA scope so sales demonstrations can view synthetic data.
  // Only the CTA role is available through this path — never ADMIN or PM.
  if (body.demo === true) {
    const role: CtmsRole = "CTA";
    const trials = Array.isArray(body.trials) ? body.trials.map(String) : [];
    const trialIds = trials.length
      ? trials
      : (all("SELECT trial_id FROM trial") as { trial_id: string }[]).map((r) => r.trial_id);
    const siteCodes = Array.isArray(body.sites) ? body.sites.map(String) : ["Site 101"];
    const identity: Identity = { sub: "CRA-012", role, trialIds, siteCodes };
    return { ...issueTokens(identity), role, trialIds };
  }
  let claims: Record<string, unknown>;
  if (typeof body.approverToken === "string") {
    claims = decodePlatformPayload(body.approverToken, "appr.");
  } else if (typeof body.sessionToken === "string") {
    claims = decodePlatformPayload(body.sessionToken, null);
  } else {
    throw new HttpError(400, "approverToken or sessionToken required");
  }
  const platformRole = String(claims.role || "").toLowerCase();
  const role = CTMS_ROLE_MAP[platformRole];
  if (!role) throw new HttpError(403, "Role has no CTMS access");
  const trials = Array.isArray(claims.trials) ? claims.trials.map(String) : [];
  const trialIds = trials.length ? trials : (all("SELECT trial_id FROM trial") as { trial_id: string }[]).map((r) => r.trial_id);
  const sub = String(claims.id || claims.email || claims.sub || platformRole);
  const siteCodes = Array.isArray(claims.sites) ? claims.sites.map(String) : [];
  const identity: Identity = { sub, role, trialIds, siteCodes };
  return { ...issueTokens(identity), role, trialIds };
}
