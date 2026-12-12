import { createHmac, timingSafeEqual } from "node:crypto";
import { HttpError, loadSecret } from "./auth";
import { all, one, run } from "./db";

/**
 * ETL foundation. The adapter interface is vendor-neutral; only a synthetic
 * Rave-shaped adapter is provided. No EDC credentials or patient data are used.
 */

export type EdcSubject = {
  subjectKey: string;
  siteId: string;
  screeningDate?: string | null;
  enrollmentDate?: string | null;
  status: string;
  lastModified: string;
};

export type EdcTumorAssessment = {
  subjectKey: string;
  siteId: string;
  visit: string;
  assessmentDate: string;
  overallResponse: string;
  sodTargetMm: number | null;
  sodBaselineMm: number | null;
  newLesions?: number;
  confirmed?: number;
  lastModified: string;
};

export type EdcEfficacySubject = {
  subjectKey: string;
  siteId: string;
  enrollmentDate: string | null;
  arm: string | null;
  firstDoseDate: string | null;
  treatmentEndDate: string | null;
  deathDate: string | null;
  followUpEndDate: string | null;
  statusAtCutoff: string;
  lastModified: string;
};

export interface EdcConnector {
  fetchIncremental(since: string): Promise<EdcSubject[]>;
  fetchTumorAssessments(since: string): Promise<EdcTumorAssessment[]>;
  fetchEfficacySubjects(since: string): Promise<EdcEfficacySubject[]>;
  verifyWebhook(headers: Headers, body: string): boolean;
}

const webhookSecretFile = process.env.WYX_CTMS_WEBHOOK_SECRET || "/Users/Shared/WYX-Web-Demo/ctms-webhook-secret.json";

function safeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export const syntheticRaveConnector: EdcConnector = {
  async fetchIncremental(since: string) {
    const lastModified = new Date().toISOString();
    const today = new Date().toISOString().slice(0, 10);
    const screeningDate = new Date(Date.now() - 12 * 86_400_000).toISOString().slice(0, 10);
    const rows: EdcSubject[] = [
      {
        subjectKey: "S-003-900",
        siteId: "SITE-003",
        screeningDate,
        enrollmentDate: today,
        status: "ENROLLED",
        lastModified,
      },
      {
        subjectKey: "S-004-901",
        siteId: "SITE-004",
        screeningDate,
        enrollmentDate: null,
        status: "SCREENING",
        lastModified,
      },
    ];
    return rows.filter((row) => row.lastModified > since);
  },

  // The synthetic Rave adapter returns no new tumor assessments by itself:
  // the seeded efficacy cohort is the EDC snapshot. Real adapters (Veeva,
  // InForm) implement these methods against their scan-visit endpoints.
  async fetchTumorAssessments() {
    return [] as EdcTumorAssessment[];
  },

  async fetchEfficacySubjects() {
    return [] as EdcEfficacySubject[];
  },

  verifyWebhook(headers: Headers, body: string) {
    const received = headers.get("x-edc-signature") || "";
    const expected = `sha256=${createHmac("sha256", loadSecret(webhookSecretFile)).update(body).digest("hex")}`;
    return safeEqualHex(received, expected);
  },
};

const STATUS_MAP: Record<string, string> = {
  Screening: "SCREENING",
  Randomized: "ENROLLED",
  "Screen Failure": "FAILED",
  Withdrawn: "WITHDRAWN",
};

/** Unknown EDC values are kept raw; the frozen status enum is left untouched. */
function normalizeStatus(status: string): string | null {
  return STATUS_MAP[status] || (Object.values(STATUS_MAP).includes(status) ? status : null);
}

type UpsertResult = { processed: boolean; anomaly: string | null };

function upsertSubject(subject: EdcSubject): UpsertResult {
  if (!subject.subjectKey || !subject.siteId || !subject.lastModified) {
    return { processed: false, anomaly: "missing required fields" };
  }
  const stored = one("SELECT edc_last_modified FROM subject WHERE subject_key=?", subject.subjectKey) as
    | { edc_last_modified: string }
    | undefined;
  if (stored && stored.edc_last_modified >= subject.lastModified) {
    return { processed: false, anomaly: null }; // idempotent: newer wins
  }
  const knownSite = one("SELECT site_id FROM site WHERE site_id=?", subject.siteId);
  if (!knownSite) {
    run(
      `INSERT INTO site (site_id,trial_id,name,country_code,region,pi_name,planned_enrollment,status,mapping_status)
       VALUES (?,NULL,'Unmapped site','XX',NULL,NULL,0,NULL,'UNMAPPED')`,
      subject.siteId,
    );
    return { processed: false, anomaly: `unmapped site ${subject.siteId}` };
  }
  const status = normalizeStatus(subject.status);
  const rawEdcStatus = status === null ? subject.status : null;
  const today = new Date().toISOString().slice(0, 10);
  const futureEnrollment = Boolean(subject.enrollmentDate && subject.enrollmentDate > today);
  const enrollmentDate = futureEnrollment || status !== "ENROLLED" ? null : subject.enrollmentDate || null;
  const values = [
    subject.subjectKey,
    subject.siteId,
    subject.screeningDate || null,
    enrollmentDate,
    status,
    rawEdcStatus,
    subject.lastModified,
  ];
  if (stored) {
    run(
      `UPDATE subject SET site_id=?,screening_date=?,enrollment_date=?,status=?,raw_edc_status=?,
       edc_last_modified=?,synced_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE subject_key=?`,
      values[1],
      values[2],
      values[3],
      values[4],
      values[5],
      values[6],
      subject.subjectKey,
    );
  } else {
    run(
      `INSERT INTO subject (subject_key,site_id,screening_date,enrollment_date,status,raw_edc_status,edc_last_modified)
       VALUES (?,?,?,?,?,?,?)`,
      ...values,
    );
  }
  let anomaly: string | null = null;
  if (futureEnrollment) anomaly = `future enrollment date for ${subject.subjectKey}`;
  else if (status === null) anomaly = `unknown status ${subject.status} for ${subject.subjectKey}`;
  return { processed: true, anomaly };
}

const EDC_RESPONSES = new Set(["CR", "PR", "SD", "PD", "NE"]);

function upsertTumorAssessment(item: EdcTumorAssessment): UpsertResult {
  if (!item.subjectKey || !item.siteId || !item.assessmentDate || !item.lastModified) {
    return { processed: false, anomaly: "tumor assessment missing required fields" };
  }
  const response = EDC_RESPONSES.has(item.overallResponse) ? item.overallResponse : null;
  if (!response) {
    return { processed: false, anomaly: `unknown response ${item.overallResponse} for ${item.subjectKey}` };
  }
  // Idempotency: (subject_key, visit) with edc_last_modified — newer wins.
  const stored = one(
    "SELECT edc_last_modified FROM tumor_assessment WHERE subject_key=? AND visit=?",
    item.subjectKey,
    item.visit,
  ) as { edc_last_modified: string } | undefined;
  if (stored && stored.edc_last_modified >= item.lastModified) {
    return { processed: false, anomaly: null };
  }
  const sod = item.sodTargetMm !== null && Number.isFinite(item.sodTargetMm) ? item.sodTargetMm : null;
  const baseline = item.sodBaselineMm !== null && Number.isFinite(item.sodBaselineMm) ? item.sodBaselineMm : null;
  if (response !== "NE" && (sod === null || sod <= 0)) {
    return { processed: false, anomaly: `non-positive or missing SOD for ${item.subjectKey}` };
  }
  const values = [
    item.subjectKey,
    item.siteId,
    item.visit,
    item.assessmentDate,
    response,
    sod,
    baseline,
    item.newLesions ?? 0,
    item.confirmed ?? 1,
    item.lastModified,
  ];
  if (stored) {
    run(
      `UPDATE tumor_assessment SET site_id=?,visit=?,assessment_date=?,overall_response=?,sod_target_mm=?,
       sod_baseline_mm=?,new_lesions=?,confirmed=?,edc_last_modified=? WHERE subject_key=? AND visit=?`,
      ...values,
      item.subjectKey,
      item.visit,
    );
  } else {
    run(
      `INSERT INTO tumor_assessment
        (subject_key,site_id,visit,assessment_date,overall_response,sod_target_mm,sod_baseline_mm,new_lesions,confirmed,edc_last_modified)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      ...values,
    );
  }
  return { processed: true, anomaly: null };
}

const CUTOFF_STATUSES = new Set(["ongoing", "pd", "death", "withdrawal", "lost_to_followup"]);

function upsertEfficacySubject(item: EdcEfficacySubject): UpsertResult {
  if (!item.subjectKey || !item.siteId || !item.lastModified) {
    return { processed: false, anomaly: "efficacy subject missing required fields" };
  }
  const status = CUTOFF_STATUSES.has(item.statusAtCutoff) ? item.statusAtCutoff : null;
  if (!status) {
    return { processed: false, anomaly: `unknown cutoff status ${item.statusAtCutoff} for ${item.subjectKey}` };
  }
  const stored = one(
    "SELECT edc_last_modified FROM efficacy_subject WHERE subject_key=?",
    item.subjectKey,
  ) as { edc_last_modified: string } | undefined;
  if (stored && stored.edc_last_modified >= item.lastModified) {
    return { processed: false, anomaly: null };
  }
  const values = [
    item.siteId,
    item.enrollmentDate,
    item.arm,
    item.firstDoseDate,
    item.treatmentEndDate,
    item.deathDate,
    item.followUpEndDate,
    status,
    item.lastModified,
  ];
  if (stored) {
    run(
      `UPDATE efficacy_subject SET site_id=?,enrollment_date=?,arm=?,first_dose_date=?,treatment_end_date=?,
       death_date=?,follow_up_end_date=?,status_at_cutoff=?,edc_last_modified=?,
       synced_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE subject_key=?`,
      ...values,
      item.subjectKey,
    );
  } else {
    run(
      `INSERT INTO efficacy_subject
        (subject_key,site_id,enrollment_date,arm,first_dose_date,treatment_end_date,death_date,follow_up_end_date,status_at_cutoff,edc_last_modified)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      item.subjectKey,
      ...values,
    );
  }
  return { processed: true, anomaly: null };
}

export function writeSnapshots(): void {
  const today = new Date().toISOString().slice(0, 10);
  const sites = all("SELECT site_id,planned_enrollment FROM site") as {
    site_id: string;
    planned_enrollment: number;
  }[];
  for (const site of sites) {
    const row = one(
      "SELECT COUNT(*) AS n FROM subject WHERE site_id=? AND status='ENROLLED' AND enrollment_date IS NOT NULL AND enrollment_date<=?",
      site.site_id,
      today,
    ) as { n: number };
    run(
      "INSERT OR REPLACE INTO enrollment_snapshot (snapshot_date,site_id,enrolled_count,planned_count) VALUES (?,?,?,?)",
      today,
      site.site_id,
      row.n,
      site.planned_enrollment,
    );
  }
}

function startSync(type: "BATCH" | "WEBHOOK"): number {
  const result = run(
    "INSERT INTO sync_log (sync_type,started_at,status) VALUES (?,strftime('%Y-%m-%dT%H:%M:%fZ','now'),'RUNNING')",
    type,
  );
  return Number(result.lastInsertRowid);
}

function finishSync(
  id: number,
  processed: number,
  failed: number,
  anomalies: string[],
): void {
  const status = failed > 0 ? "PARTIAL" : "SUCCESS";
  run(
    "UPDATE sync_log SET completed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),records_processed=?,records_failed=?,status=?,error_detail=? WHERE sync_id=?",
    processed,
    failed,
    status,
    anomalies.length ? anomalies.join("; ") : null,
    id,
  );
}

export async function runBatchSync(
  connector: EdcConnector = syntheticRaveConnector,
): Promise<{ processed: number; failed: number; anomalies: string[] }> {
  const last = one(
    "SELECT completed_at FROM sync_log WHERE status IN ('SUCCESS','PARTIAL') ORDER BY sync_id DESC LIMIT 1",
  ) as { completed_at: string } | undefined;
  const since = last?.completed_at || "1970-01-01T00:00:00.000Z";
  const id = startSync("BATCH");
  let processed = 0;
  let failed = 0;
  const anomalies: string[] = [];
  try {
    const subjects = await connector.fetchIncremental(since);
    for (const subject of subjects) {
      const result = upsertSubject(subject);
      if (result.processed) processed += 1;
      if (result.anomaly) anomalies.push(result.anomaly);
      if (!result.processed && result.anomaly) failed += 1;
    }
    const assessments = await connector.fetchTumorAssessments(since);
    for (const assessment of assessments) {
      const result = upsertTumorAssessment(assessment);
      if (result.processed) processed += 1;
      if (result.anomaly) anomalies.push(result.anomaly);
    }
    const efficacySubjects = await connector.fetchEfficacySubjects(since);
    for (const item of efficacySubjects) {
      const result = upsertEfficacySubject(item);
      if (result.processed) processed += 1;
      if (result.anomaly) anomalies.push(result.anomaly);
    }
    writeSnapshots();
    finishSync(id, processed, failed, anomalies);
  } catch (error) {
    run(
      "UPDATE sync_log SET completed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),status='FAILED',error_detail=? WHERE sync_id=?",
      error instanceof Error ? error.message : String(error),
      id,
    );
    throw error;
  }
  return { processed, failed, anomalies };
}

export function ingestWebhook(
  rawBody: string,
  headers: Headers,
  connector: EdcConnector = syntheticRaveConnector,
): { processed: number; failed: number; anomalies: string[] } {
  if (!connector.verifyWebhook(headers, rawBody)) {
    throw new HttpError(401, "Invalid webhook signature");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new HttpError(400, "Malformed webhook body");
  }
  const payload = parsed as Record<string, unknown>;
  const rawAssessments = Array.isArray(payload.tumorAssessments) ? payload.tumorAssessments : [];
  const rawEfficacySubjects = Array.isArray(payload.efficacySubjects) ? payload.efficacySubjects : [];
  const hasEfficacyOnly = !Array.isArray(payload.subjects) && (rawAssessments.length > 0 || rawEfficacySubjects.length > 0);
  const rawRows = Array.isArray(payload.subjects)
    ? payload.subjects
    : Array.isArray(parsed)
      ? parsed
      : hasEfficacyOnly
        ? []
        : [payload];
  const id = startSync("WEBHOOK");
  let processed = 0;
  let failed = 0;
  const anomalies: string[] = [];
  for (const entry of rawEfficacySubjects) {
    const item = entry as Record<string, unknown>;
    const result = upsertEfficacySubject({
      subjectKey: String(item.subjectKey ?? item.subject_key ?? ""),
      siteId: String(item.siteId ?? item.site_id ?? ""),
      enrollmentDate: item.enrollmentDate ? String(item.enrollmentDate) : null,
      arm: item.arm ? String(item.arm) : null,
      firstDoseDate: item.firstDoseDate ? String(item.firstDoseDate) : null,
      treatmentEndDate: item.treatmentEndDate ? String(item.treatmentEndDate) : null,
      deathDate: item.deathDate ? String(item.deathDate) : null,
      followUpEndDate: item.followUpEndDate ? String(item.followUpEndDate) : null,
      statusAtCutoff: String(item.statusAtCutoff ?? "ongoing"),
      lastModified: String(item.lastModified ?? new Date().toISOString()),
    });
    if (result.processed) processed += 1;
    if (result.anomaly) anomalies.push(result.anomaly);
    if (!result.processed && result.anomaly) failed += 1;
  }
  for (const entry of rawAssessments) {
    const item = entry as Record<string, unknown>;
    const sodTarget = item.sodTargetMm ?? item.sod_target_mm;
    const sodBaseline = item.sodBaselineMm ?? item.sod_baseline_mm;
    const result = upsertTumorAssessment({
      subjectKey: String(item.subjectKey ?? item.subject_key ?? ""),
      siteId: String(item.siteId ?? item.site_id ?? ""),
      visit: String(item.visit ?? ""),
      assessmentDate: String(item.assessmentDate ?? item.assessment_date ?? ""),
      overallResponse: String(item.overallResponse ?? item.overall_response ?? "NE"),
      sodTargetMm: sodTarget === null || sodTarget === undefined || !Number.isFinite(Number(sodTarget)) ? null : Number(sodTarget),
      sodBaselineMm: sodBaseline === null || sodBaseline === undefined || !Number.isFinite(Number(sodBaseline)) ? null : Number(sodBaseline),
      newLesions: Number(item.newLesions ?? 0),
      confirmed: item.confirmed === false ? 0 : 1,
      lastModified: String(item.lastModified ?? new Date().toISOString()),
    });
    if (result.processed) processed += 1;
    if (result.anomaly) anomalies.push(result.anomaly);
    if (!result.processed && result.anomaly) failed += 1;
  }
  for (const entry of rawRows) {
    const item = entry as Record<string, unknown>;
    const subject: EdcSubject = {
      subjectKey: String(item.subjectKey ?? item.subject_key ?? ""),
      siteId: String(item.siteId ?? item.site_id ?? ""),
      screeningDate: item.screeningDate ? String(item.screeningDate) : null,
      enrollmentDate: item.enrollmentDate ? String(item.enrollmentDate) : null,
      status: String(item.status ?? "UNKNOWN"),
      lastModified: String(item.lastModified ?? item.edc_last_modified ?? new Date().toISOString()),
    };
    const result = upsertSubject(subject);
    if (result.processed) processed += 1;
    if (result.anomaly) anomalies.push(result.anomaly);
    if (!result.processed && result.anomaly) failed += 1;
  }
  writeSnapshots();
  finishSync(id, processed, failed, anomalies);
  return { processed, failed, anomalies };
}

export function syncStatus() {
  const batch = one(
    "SELECT completed_at,status,records_processed,records_failed FROM sync_log WHERE sync_type='BATCH' AND status IN ('SUCCESS','PARTIAL') ORDER BY sync_id DESC LIMIT 1",
  ) as Record<string, unknown> | undefined;
  const webhook = one(
    "SELECT completed_at FROM sync_log WHERE sync_type='WEBHOOK' ORDER BY sync_id DESC LIMIT 1",
  ) as { completed_at: string } | undefined;
  const completedAt = typeof batch?.completed_at === "string" ? batch.completed_at : null;
  const stale = !completedAt || Date.now() - Date.parse(completedAt) > 26 * 3_600_000;
  return {
    last_batch_sync: batch
      ? {
          completed_at: batch.completed_at,
          status: batch.status,
          records_processed: batch.records_processed,
          records_failed: batch.records_failed,
        }
      : null,
    last_webhook_received: webhook?.completed_at || null,
    stale_warning: stale,
  };
}

export const webhookSecretPath = webhookSecretFile;
