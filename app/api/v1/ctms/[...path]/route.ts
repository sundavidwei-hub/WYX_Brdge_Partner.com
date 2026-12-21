import { getDb, all, one, run } from "../../../../../lib/ctms/db";
import {
  HttpError,
  assertSiteAccess,
  assignedSites,
  exchangePlatformToken,
  refreshAccess,
  verifyAccess,
  type CtmsRole,
  type Identity,
} from "../../../../../lib/ctms/auth";
import { ingestWebhook, runBatchSync, syncStatus } from "../../../../../lib/ctms/etl";
import { buildEfficacy, efficacyColor, type EfficacyFilters } from "../../../../../lib/ctms/efficacy";
import {
  allTrialSites,
  allowedTrialSites,
  buildEdcSupport,
} from "../../../../../lib/ctms/edc-support";

/** CTMS REST foundation. Base path: /api/v1/ctms */
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ path: string[] }> | { path: string[] } };

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function intParam(value: string | null, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(value || "", 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function pct(enrolled: number, planned: number): number | null {
  return planned > 0 ? Math.round((enrolled / planned) * 1000) / 10 : null;
}

function flag(enrolled: number, planned: number, days: number | null): string {
  if (planned > 0 && enrolled >= planned) return "COMPLETED";
  if (enrolled === 0) return "NOT_STARTED";
  if (days !== null && days > 30) return "OFF_TRACK";
  if (days !== null && days >= 14) return "AT_RISK";
  return "ON_TRACK";
}

function daysBetween(asOf: string, date: string | null): number | null {
  if (!date) return null;
  const diff = Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(diff) ? Math.max(0, Math.floor(diff / 86_400_000)) : null;
}

function currentCra(siteId: string): { cra_id: string; name: string } | null {
  const row = one(
    `SELECT c.cra_id,c.name FROM cra_site_map m JOIN cra c ON c.cra_id=m.cra_id
     WHERE m.site_id=? AND m.effective_to IS NULL LIMIT 1`,
    siteId,
  ) as { cra_id: string; name: string } | undefined;
  return row || null;
}

function writeAudit(
  user: string,
  action: string,
  entityType: string,
  entityId: string,
  before: unknown,
  after: unknown,
  ip: string | null,
  signedBy: string | null = null,
): void {
  run(
    `INSERT INTO audit_log (user_id,action,entity_type,entity_id,before_value,after_value,ip_address,signed_by)
     VALUES (?,?,?,?,?,?,?,?)`,
    user,
    action,
    entityType,
    entityId,
    before == null ? null : JSON.stringify(before),
    after == null ? null : JSON.stringify(after),
    ip,
    signedBy,
  );
}

function clientIp(request: Request): string | null {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}

async function bodyJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const value = await request.json();
    if (!value || typeof value !== "object") throw new Error("not an object");
    return value as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
}

function trials(identity: Identity): Response {
  const scope = identity.role === "CTA" ? identity.trialIds : [];
  const rows = all(
    `SELECT t.trial_id,t.name,t.status,t.planned_total,
      (SELECT COUNT(*) FROM subject s JOIN site si ON si.site_id=s.site_id
       WHERE si.trial_id=t.trial_id AND s.status='ENROLLED') AS enrolled_total
     FROM trial t ORDER BY t.trial_id`,
  );
  return json(rows.filter((row) => !scope.length || scope.includes(String(row.trial_id))));
}

function enrollmentTree(request: Request, identity: Identity): Response {
  const url = new URL(request.url);
  const trialId = url.searchParams.get("trial_id");
  if (!trialId) throw new HttpError(400, "trial_id is required");
  if (identity.role === "CTA" && !identity.trialIds.includes(trialId)) throw new HttpError(403, "Trial not permitted");
  const trial = one("SELECT trial_id,name,planned_total FROM trial WHERE trial_id=?", trialId) as
    | { trial_id: string; name: string; planned_total: number }
    | undefined;
  if (!trial) throw new HttpError(404, "Trial not found");
  const asOf = url.searchParams.get("as_of") || new Date().toISOString().slice(0, 10);
  const countryFilter = url.searchParams.get("country_code");

  const sites = all(
    `SELECT si.site_id,si.name,si.country_code,si.pi_name,si.planned_enrollment,
      (SELECT e.enrolled_count FROM enrollment_snapshot e WHERE e.site_id=si.site_id AND e.snapshot_date<=?
       ORDER BY e.snapshot_date DESC LIMIT 1) AS enrolled,
      (SELECT MAX(s.enrollment_date) FROM subject s WHERE s.site_id=si.site_id AND s.status='ENROLLED' AND s.enrollment_date<=?) AS last_enrollment
     FROM site si WHERE si.trial_id=?`,
    asOf,
    asOf,
    trialId,
  ) as {
    site_id: string;
    name: string;
    country_code: string;
    pi_name: string | null;
    planned_enrollment: number;
    enrolled: number | null;
    last_enrollment: string | null;
  }[];

  const countryLabels: Record<string, string> = { CN: "China", US: "United States" };
  const groups = new Map<string, typeof sites>();
  for (const site of sites) {
    if (countryFilter && site.country_code !== countryFilter) continue;
    const bucket = groups.get(site.country_code) || [];
    bucket.push(site);
    groups.set(site.country_code, bucket);
  }
  const totalEnrolled = sites.reduce((sum, site) => sum + Number(site.enrolled || 0), 0);
  const tree = Array.from(groups.entries()).map(([code, rows]) => {
    const planned = rows.reduce((sum, site) => sum + Number(site.planned_enrollment || 0), 0);
    const enrolled = rows.reduce((sum, site) => sum + Number(site.enrolled || 0), 0);
    const last = rows
      .map((site) => site.last_enrollment)
      .filter((value): value is string => Boolean(value))
      .sort()
      .pop() || null;
    return {
      node_id: code,
      label: countryLabels[code] || code,
      level: "COUNTRY",
      planned,
      enrolled,
      completion_pct: pct(enrolled, planned),
      status_flag: flag(enrolled, planned, daysBetween(asOf, last)),
      children: rows.map((site) => {
        const sitePlanned = Number(site.planned_enrollment || 0);
        const siteEnrolled = Number(site.enrolled || 0);
        return {
          node_id: site.site_id,
          label: site.name,
          level: "SITE",
          planned: sitePlanned,
          enrolled: siteEnrolled,
          completion_pct: pct(siteEnrolled, sitePlanned),
          status_flag: flag(siteEnrolled, sitePlanned, daysBetween(asOf, site.last_enrollment)),
          days_since_last_enrollment: daysBetween(asOf, site.last_enrollment),
          assigned_cra: currentCra(site.site_id),
          pi_name: site.pi_name,
        };
      }),
    };
  });
  return json({
    trial_id: trialId,
    as_of: asOf,
    global_summary: {
      total_planned: Number(trial.planned_total),
      total_enrolled: totalEnrolled,
      completion_pct: pct(totalEnrolled, Number(trial.planned_total)),
    },
    tree,
  });
}

function craPerformance(request: Request, craId: string): Response {
  const url = new URL(request.url);
  const to = url.searchParams.get("to") || new Date().toISOString().slice(0, 10);
  const from = url.searchParams.get("from") || new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const granularity = url.searchParams.get("granularity") === "WEEKLY" ? "WEEKLY" : "MONTHLY";
  const cra = one("SELECT cra_id,name FROM cra WHERE cra_id=?", craId) as { cra_id: string; name: string } | undefined;
  if (!cra) throw new HttpError(404, "CRA not found");
  const mapped = all(
    `SELECT DISTINCT site_id FROM cra_site_map
     WHERE cra_id=? AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?)`,
    craId,
    to,
    from,
  ) as { site_id: string }[];
  let overallPlanned = 0;
  let overallEnrolled = 0;
  const details = mapped.map(({ site_id }) => {
    const site = one("SELECT planned_enrollment FROM site WHERE site_id=?", site_id) as
      | { planned_enrollment: number }
      | undefined;
    const planned = Number(site?.planned_enrollment || 0);
    const rows = all(
      `SELECT enrollment_date FROM subject
       WHERE site_id=? AND status='ENROLLED' AND enrollment_date>=? AND enrollment_date<=?`,
      site_id,
      from,
      to,
    ) as { enrollment_date: string }[];
    const buckets = new Map<string, number>();
    for (const row of rows) {
      const key =
        granularity === "MONTHLY"
          ? row.enrollment_date.slice(0, 7)
          : `W${Math.floor((Date.parse(row.enrollment_date) - Date.parse(`${from}T00:00:00Z`)) / 604_800_000) + 1}`;
      buckets.set(key, (buckets.get(key) || 0) + 1);
    }
    const periods = Array.from(buckets.keys()).sort();
    overallPlanned += planned;
    overallEnrolled += rows.length;
    return {
      site_id,
      enrolled: rows.length,
      planned,
      velocity: periods.map((key) => buckets.get(key)!),
      velocity_unit: granularity,
      velocity_periods: periods,
    };
  });
  return json({
    cra_id: cra.cra_id,
    cra_name: cra.name,
    period: { from, to },
    overall: {
      total_planned: overallPlanned,
      total_enrolled: overallEnrolled,
      completion_pct: pct(overallEnrolled, overallPlanned),
    },
    sites_detail: details,
  });
}

function sites(request: Request, identity: Identity): Response {
  const url = new URL(request.url);
  const trialId = url.searchParams.get("trial_id");
  const craFilter = url.searchParams.get("cra_id");
  const scope = assignedSites(identity);
  const rows = all(
    `SELECT si.site_id,si.trial_id,si.name,si.country_code,si.pi_name,si.planned_enrollment,si.status,si.mapping_status,
      (SELECT e.enrolled_count FROM enrollment_snapshot e WHERE e.site_id=si.site_id
       ORDER BY e.snapshot_date DESC LIMIT 1) AS enrolled,
      (SELECT MAX(s.enrollment_date) FROM subject s WHERE s.site_id=si.site_id AND s.status='ENROLLED') AS last_enrollment
     FROM site si ORDER BY si.site_id`,
  ) as Record<string, unknown>[];
  const filtered = rows.filter((row) => {
    if (identity.role === "CTA" && !scope.includes(String(row.site_id))) return false;
    if (trialId && row.trial_id !== trialId) return false;
    if (craFilter) return currentCra(String(row.site_id))?.cra_id === craFilter;
    return true;
  });
  return json(
    filtered.map((row) => {
      const enrolled = Number(row.enrolled || 0);
      const planned = Number(row.planned_enrollment || 0);
      return {
        site_id: row.site_id,
        trial_id: row.trial_id,
        name: row.name,
        country_code: row.country_code,
        pi_name: row.pi_name,
        mapping_status: row.mapping_status || "MAPPED",
        assigned_cra: currentCra(String(row.site_id)),
        enrolled_count: enrolled,
        planned_count: planned,
        completion_pct: pct(enrolled, planned),
        status_flag: flag(enrolled, planned, daysBetween(new Date().toISOString().slice(0, 10), (row.last_enrollment as string) || null)),
      };
    }),
  );
}

function siteSubjects(request: Request, identity: Identity, siteId: string): Response {
  const url = new URL(request.url);
  assertSiteAccess(identity, siteId);
  const status = url.searchParams.get("status");
  const page = intParam(url.searchParams.get("page"), 1, 1, 100_000);
  const pageSize = intParam(url.searchParams.get("page_size"), 50, 1, 200);
  const where = status ? "AND status=?" : "";
  const params = status ? [siteId, status] : [siteId];
  const totalRow = one(`SELECT COUNT(*) AS n FROM subject WHERE site_id=? ${where}`, ...params) as { n: number };
  const rows = all(
    `SELECT subject_key,screening_date,enrollment_date,status,raw_edc_status FROM subject WHERE site_id=? ${where}
     ORDER BY subject_key LIMIT ? OFFSET ?`,
    ...params,
    pageSize,
    (page - 1) * pageSize,
  );
  return json({ site_id: siteId, total: Number(totalRow.n), page, page_size: pageSize, subjects: rows });
}

async function queries(request: Request, identity: Identity): Promise<Response> {
  if (request.method === "POST") {
    if (identity.role !== "CTA") throw new HttpError(403, "Only CTA may raise queries");
    const body = await bodyJson(request);
    const subjectKey = str(body.subject_key);
    const siteId = str(body.site_id);
    const description = str(body.description).trim();
    if (!subjectKey || !siteId || !description) throw new HttpError(400, "subject_key, site_id and description are required");
    assertSiteAccess(identity, siteId);
    const subject = one("SELECT site_id FROM subject WHERE subject_key=?", subjectKey) as { site_id: string } | undefined;
    if (!subject || subject.site_id !== siteId) throw new HttpError(404, "Subject not found at site");
    const result = run(
      "INSERT INTO query (subject_key,site_id,raised_by,description,status) VALUES (?,?,?,?, 'OPEN')",
      subjectKey,
      siteId,
      identity.sub,
      description,
    );
    const queryId = Number(result.lastInsertRowid);
    writeAudit(identity.sub, "QUERY_CREATE", "QUERY", String(queryId), null, body, clientIp(request));
    return json({ query_id: queryId, status: "OPEN" }, 201);
  }
  const url = new URL(request.url);
  const scope = assignedSites(identity);
  const siteId = url.searchParams.get("site_id");
  const status = url.searchParams.get("status");
  const page = intParam(url.searchParams.get("page"), 1, 1, 100_000);
  const pageSize = intParam(url.searchParams.get("page_size"), 50, 1, 200);
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (siteId) {
    assertSiteAccess(identity, siteId);
    clauses.push("site_id=?");
    params.push(siteId);
  } else if (identity.role === "CTA") {
    if (!scope.length) return json({ total: 0, page, page_size: pageSize, queries: [] });
    clauses.push(`site_id IN (${scope.map(() => "?").join(",")})`);
    params.push(...scope);
  }
  if (status) {
    clauses.push("status=?");
    params.push(status);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const total = one(`SELECT COUNT(*) AS n FROM query ${where}`, ...params) as { n: number };
  const rows = all(
    `SELECT query_id,subject_key,site_id,raised_by,raised_at,description,status,resolved_at,resolved_by
     FROM query ${where} ORDER BY query_id DESC LIMIT ? OFFSET ?`,
    ...params,
    pageSize,
    (page - 1) * pageSize,
  );
  return json({ total: Number(total.n), page, page_size: pageSize, queries: rows });
}

async function craAssignments(request: Request, identity: Identity): Promise<Response> {
  if (identity.role !== "ADMIN") throw new HttpError(403, "Administrator only");
  const body = await bodyJson(request);
  const reason = str(body.reason).trim();
  const signedBy = str(body.signedBy).trim();
  if (!reason) throw new HttpError(400, "A reason is required");
  if (!signedBy) throw new HttpError(401, "Re-authentication (signedBy) is required");
  const assignments = Array.isArray(body.assignments) ? (body.assignments as Record<string, unknown>[]) : [];
  if (!assignments.length) throw new HttpError(400, "assignments must be a non-empty array");

  const db = getDb();
  db.exec("BEGIN");
  try {
    let changes = 0;
    let lastEffectiveFrom = "";
    for (const assignment of assignments) {
      const craId = str(assignment.cra_id);
      const siteIds = Array.isArray(assignment.site_ids) ? assignment.site_ids.map(str) : [];
      const effectiveFrom =
        str(assignment.effective_from) || str(body.effective_from) || new Date().toISOString();
      if (Number.isNaN(Date.parse(effectiveFrom))) throw new HttpError(400, "Invalid effective_from");
      if (!craId || !siteIds.length) throw new HttpError(400, "Each assignment needs cra_id and site_ids");
      if (!one("SELECT cra_id FROM cra WHERE cra_id=?", craId)) throw new HttpError(404, `CRA ${craId} not found`);
      for (const siteId of siteIds) {
        if (!one("SELECT site_id FROM site WHERE site_id=?", siteId)) throw new HttpError(404, `Site ${siteId} not found`);
        const before = one(
          "SELECT cra_id,effective_from,effective_to FROM cra_site_map WHERE site_id=? AND effective_to IS NULL",
          siteId,
        ) as Record<string, unknown> | undefined;
        run(
          "UPDATE cra_site_map SET effective_to=? WHERE site_id=? AND effective_to IS NULL AND effective_from<=?",
          effectiveFrom,
          siteId,
          effectiveFrom,
        );
        run(
          "INSERT INTO cra_site_map (cra_id,site_id,effective_from,effective_to,assigned_by) VALUES (?,?,?,NULL,?)",
          craId,
          siteId,
          effectiveFrom,
          identity.sub,
        );
        writeAudit(
          identity.sub,
          "CRA_REASSIGN",
          "SITE",
          siteId,
          before || null,
          { cra_id: craId, effective_from: effectiveFrom, reason },
          clientIp(request),
          signedBy,
        );
        changes += 1;
        lastEffectiveFrom = effectiveFrom;
      }
    }
    db.exec("COMMIT");
    return json({ ok: true, changes, effective_from: lastEffectiveFrom, reason });
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function auditLog(request: Request): Response {
  const url = new URL(request.url);
  const clauses: string[] = [];
  const params: unknown[] = [];
  for (const key of ["entity_type", "entity_id", "user_id"] as const) {
    const value = url.searchParams.get(key);
    if (value) {
      clauses.push(`${key}=?`);
      params.push(value);
    }
  }
  for (const [key, column] of [["from", "timestamp"], ["to", "timestamp"]] as const) {
    const value = url.searchParams.get(key);
    if (value) {
      clauses.push(`${column} ${key === "from" ? ">=" : "<="} ?`);
      params.push(value);
    }
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const page = intParam(url.searchParams.get("page"), 1, 1, 100_000);
  const pageSize = intParam(url.searchParams.get("page_size"), 50, 1, 200);
  const total = one(`SELECT COUNT(*) AS n FROM audit_log ${where}`, ...params) as { n: number };
  const rows = all(
    `SELECT log_id,user_id,action,entity_type,entity_id,before_value,after_value,ip_address,signed_by,timestamp
     FROM audit_log ${where} ORDER BY log_id DESC LIMIT ? OFFSET ?`,
    ...params,
    pageSize,
    (page - 1) * pageSize,
  );
  return json({ total: Number(total.n), page, page_size: pageSize, entries: rows });
}

function efficacy(request: Request, identity: Identity, mode: "swimming" | "waterfall", pathTrialId?: string): Response {
  const url = new URL(request.url);
  const trialId = pathTrialId || url.searchParams.get("trial_id") || url.searchParams.get("trialId") || "";
  if (!trialId) throw new HttpError(400, "trial_id is required");
  if (!one("SELECT trial_id FROM trial WHERE trial_id=?", trialId)) throw new HttpError(404, "Trial not found");

  // CTA trial access derives from per-request assigned sites, never from JWT
  // claims (spec §3). This also bridges the platform trial catalog, whose IDs
  // differ from the CTMS backend trial IDs.
  const scope = assignedSites(identity);
  const scopeTrials = scope.length
    ? (all(`SELECT DISTINCT trial_id FROM site WHERE site_id IN (${scope.map(() => "?").join(",")})`, ...scope) as { trial_id: string }[]).map((r) => r.trial_id)
    : [];
  if (
    identity.role === "CTA" &&
    !identity.trialIds.includes(trialId) &&
    !scopeTrials.includes(trialId)
  ) {
    throw new HttpError(403, "Trial not permitted");
  }

  if (!scope.length) return json(buildEfficacy(
    { trialId, allowedSites: [], includeUnassessable: boolParam(url.searchParams.get("include_unassessable"), false) },
    mode,
  ));

  const siteId = url.searchParams.get("site_id");
  if (siteId && !scope.includes(siteId)) throw new HttpError(403, "Site not assigned to caller");
  const craId = url.searchParams.get("cra_id");
  const filters: EfficacyFilters = {
    trialId,
    allowedSites: scope,
    startDate: url.searchParams.get("start_date") || undefined,
    endDate: url.searchParams.get("end_date") || undefined,
    siteId: siteId || undefined,
    craId: craId || undefined,
    arm: url.searchParams.get("arm") || undefined,
    includeUnassessable: boolParam(
      mode === "waterfall"
        ? url.searchParams.get("include_not_evaluable") ?? url.searchParams.get("include_unassessable")
        : url.searchParams.get("include_unassessable"),
      mode === "waterfall",
    ),
  };
  const result = buildEfficacy(filters, mode);
  const colorKey = mode === "waterfall" ? "bar_color" : "response_type_color";
  return json({
    ...result,
    subjects: result.subjects.map((subject) => ({
      ...subject,
      [colorKey]: efficacyColor(subject.best_response),
      ...(mode === "swimming"
        ? { bar_start_months: 0, bar_end_months: subject.duration_on_treatment_months, endpoint_marker: subject.endpoint_marker }
        : { pct_change: subject.best_pct_change, dor_months: subject.dor_months }),
    })),
  });
}

function boolParam(value: string | null, fallback: boolean): boolean {
  if (value === null) return fallback;
  return value === "1" || value.toLowerCase() === "true";
}

/**
 * Site-scoped EDC support data (SDV + IP accountability) for the CRC workspace.
 * The trial code is the platform EDC trial (e.g. EAL-HCC-001), not the CTMS
 * backend trial id. Scope is derived from siteCodes embedded in the token at
 * exchange; admin/PM see all sites of the trial, CTA (CRC/CRA) only assigned
 * sites. A caller cannot widen scope through a query parameter.
 */
function edcSupport(request: Request, identity: Identity): Response {
  const url = new URL(request.url);
  const trialCode = str(url.searchParams.get("trial_code"));
  if (!trialCode) throw new HttpError(400, "trial_code is required");
  const requestedSite = str(url.searchParams.get("site_code"));

  const trialSites = allTrialSites(trialCode);
  if (!trialSites.length) throw new HttpError(404, "Trial not found in EDC support data");

  let scope: string[];
  if (identity.role === "ADMIN" || identity.role === "PM") {
    scope = trialSites;
  } else {
    scope = allowedTrialSites(trialCode, identity.siteCodes);
  }
  if (requestedSite) {
    const requestedAllowed = scope.find((code) => code.toLowerCase() === requestedSite.toLowerCase());
    if (!requestedAllowed) throw new HttpError(403, "Site not assigned to caller");
    scope = [requestedAllowed];
  }
  return json(buildEdcSupport(trialCode, scope));
}

async function dispatch(method: string, parts: string[], request: Request): Promise<Response> {
  const head = parts[0] || "";
  if (head === "auth" && parts[1] === "token" && method === "POST") {
    return json(exchangePlatformToken(await bodyJson(request)));
  }
  if (head === "auth" && parts[1] === "refresh" && method === "POST") {
    const body = await bodyJson(request);
    if (!str(body.refreshToken)) throw new HttpError(400, "refreshToken required");
    return json(refreshAccess(str(body.refreshToken)));
  }
  if (head === "webhook" && method === "POST") {
    const raw = await request.text();
    return json(ingestWebhook(raw, request.headers));
  }

  const roles: Record<string, CtmsRole[]> = {
    trials: ["ADMIN", "PM", "CTA"],
    "enrollment-tree": ["ADMIN", "PM"],
    cras: ["ADMIN", "PM"],
    sites: ["ADMIN", "PM", "CTA"],
    queries: ["ADMIN", "PM", "CTA"],
    "edc-support": ["ADMIN", "PM", "CTA"],
    sync: ["ADMIN", "PM", "CTA"],
    "audit-log": ["ADMIN"],
    admin: ["ADMIN"],
  };
  const allowed = roles[head];
  if (!allowed) throw new HttpError(404, "Unknown CTMS endpoint");
  const identity = verifyAccess(request, allowed);

  if (head === "trials" && parts[2] === "efficacy" && parts[1] && method === "GET") {
    if (parts[3] === "swimming-plot") return efficacy(request, identity, "swimming", parts[1]);
    if (parts[3] === "waterfall-plot") return efficacy(request, identity, "waterfall", parts[1]);
    throw new HttpError(404, "Unknown efficacy endpoint");
  }
  if (head === "trials" && method === "GET") return trials(identity);
  if (head === "enrollment-tree" && method === "GET") return enrollmentTree(request, identity);
  if (head === "cras" && parts[2] === "performance" && method === "GET") return craPerformance(request, parts[1] || "");
  if (head === "sites" && parts[2] === "subjects" && method === "GET") return siteSubjects(request, identity, parts[1] || "");
  if (head === "sites" && parts.length === 1 && method === "GET") return sites(request, identity);
  if (head === "queries" && (method === "GET" || method === "POST")) return queries(request, identity);
  if (head === "edc-support" && method === "GET") return edcSupport(request, identity);
  if (head === "admin" && parts[1] === "cra-site-assignments" && method === "PUT") return craAssignments(request, identity);
  if (head === "sync" && parts[1] === "status" && method === "GET") return json(syncStatus());
  if (head === "sync" && parts[1] === "batch" && method === "POST") {
    if (identity.role === "CTA") throw new HttpError(403, "Role not permitted");
    return json(await runBatchSync());
  }
  if (head === "audit-log" && method === "GET") return auditLog(request);
  throw new HttpError(404, "Unknown CTMS endpoint");
}

async function handle(method: string, context: Ctx, request: Request): Promise<Response> {
  try {
    const resolved = await Promise.resolve(context.params);
    const parts = resolved?.path || [];
    return await dispatch(method, parts, request);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    return json({ error: error instanceof Error ? error.message : "Internal error" }, 500);
  }
}

export async function GET(request: Request, context: Ctx): Promise<Response> {
  return handle("GET", context, request);
}

export async function POST(request: Request, context: Ctx): Promise<Response> {
  return handle("POST", context, request);
}

export async function PUT(request: Request, context: Ctx): Promise<Response> {
  return handle("PUT", context, request);
}
