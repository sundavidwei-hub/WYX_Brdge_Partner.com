import { DatabaseSync } from "node:sqlite";
import { EDC_SUPPORT_SEED, EDC_IP_STAGES } from "./edc-support-seed";

/**
 * CTMS local foundation. The WYX platform is demo-only and the mini is the sole
 * origin, so the database lives next to the other server-authoritative state.
 * Every subject is synthetic; no patient data is stored here.
 */

export type CtmsRow = Record<string, unknown>;

const dbPath = process.env.WYX_CTMS_DB || "/Users/Shared/WYX-Web-Demo/ctms.db";
let instance: DatabaseSync | null = null;

// Section 2 of the specification freezes these CHECK lists. Anomalies from
// section 7 are held in dedicated columns instead of extending the enums.
const SITE_TABLE = `
CREATE TABLE IF NOT EXISTS site (
  site_id            VARCHAR(50) PRIMARY KEY,
  trial_id           VARCHAR(50) REFERENCES trial(trial_id),
  name               VARCHAR(255) NOT NULL,
  country_code       CHAR(2) NOT NULL,
  region             VARCHAR(100),
  pi_name            VARCHAR(255),
  planned_enrollment INT NOT NULL DEFAULT 0,
  status             TEXT CHECK (status IN ('ACTIVE','CLOSED','ON_HOLD')),
  mapping_status     TEXT DEFAULT 'MAPPED'
);`;

const SUBJECT_TABLE = `
CREATE TABLE IF NOT EXISTS subject (
  subject_key       VARCHAR(100) PRIMARY KEY,
  site_id           VARCHAR(50) REFERENCES site(site_id),
  screening_date    TEXT,
  enrollment_date   TEXT,
  status            TEXT CHECK (status IN ('SCREENING','ENROLLED','FAILED','WITHDRAWN')),
  raw_edc_status    TEXT,
  edc_last_modified TEXT NOT NULL,
  synced_at         TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS trial (
  trial_id      VARCHAR(50) PRIMARY KEY,
  name          VARCHAR(255) NOT NULL,
  planned_total INT NOT NULL,
  start_date    TEXT,
  end_date      TEXT,
  status        TEXT CHECK (status IN ('PLANNING','ACTIVE','CLOSED')),
  created_at    TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
${SITE_TABLE}
${SUBJECT_TABLE}
CREATE TABLE IF NOT EXISTS cra (
  cra_id      VARCHAR(50) PRIMARY KEY,
  name        VARCHAR(255) NOT NULL,
  email       VARCHAR(255),
  active_flag INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS cra_site_map (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  cra_id         VARCHAR(50) REFERENCES cra(cra_id),
  site_id        VARCHAR(50) REFERENCES site(site_id),
  effective_from TEXT NOT NULL,
  effective_to   TEXT,
  assigned_by    VARCHAR(100) NOT NULL,
  assigned_at    TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS cra_site_map_one_open
  ON cra_site_map(site_id) WHERE effective_to IS NULL;
CREATE TABLE IF NOT EXISTS enrollment_snapshot (
  snapshot_date  TEXT NOT NULL,
  site_id        VARCHAR(50) REFERENCES site(site_id),
  enrolled_count INT NOT NULL,
  planned_count  INT NOT NULL,
  PRIMARY KEY (snapshot_date, site_id)
);
CREATE TABLE IF NOT EXISTS query (
  query_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_key  VARCHAR(100) REFERENCES subject(subject_key),
  site_id      VARCHAR(50) REFERENCES site(site_id),
  raised_by    VARCHAR(100) NOT NULL,
  raised_at    TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  description  TEXT NOT NULL,
  status       TEXT CHECK (status IN ('OPEN','RESOLVED','CANCELLED')),
  resolved_at  TEXT,
  resolved_by  VARCHAR(100)
);
CREATE TABLE IF NOT EXISTS sync_log (
  sync_id          INTEGER PRIMARY KEY AUTOINCREMENT,
  sync_type        TEXT CHECK (sync_type IN ('BATCH','WEBHOOK')),
  started_at       TEXT NOT NULL,
  completed_at     TEXT,
  records_processed INT DEFAULT 0,
  records_failed   INT DEFAULT 0,
  status           TEXT CHECK (status IN ('RUNNING','SUCCESS','PARTIAL','FAILED')),
  error_detail     TEXT
);
CREATE TABLE IF NOT EXISTS audit_log (
  log_id       INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      VARCHAR(100) NOT NULL,
  action       VARCHAR(50) NOT NULL,
  entity_type  VARCHAR(50) NOT NULL,
  entity_id    VARCHAR(100) NOT NULL,
  before_value TEXT,
  after_value  TEXT,
  ip_address   TEXT,
  signed_by    TEXT,
  timestamp    TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS tumor_assessment (
  assessment_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_key       VARCHAR(100) NOT NULL,
  site_id           VARCHAR(50) NOT NULL,
  visit             VARCHAR(100) NOT NULL,
  assessment_date   TEXT NOT NULL,
  overall_response  TEXT CHECK (overall_response IN ('CR','PR','SD','PD','NE')),
  sod_target_mm     REAL,
  sod_baseline_mm   REAL,
  new_lesions       INTEGER DEFAULT 0,
  confirmed         INTEGER DEFAULT 1,
  edc_last_modified TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tumor_assessment_subject_idx ON tumor_assessment(subject_key, assessment_date);
CREATE TABLE IF NOT EXISTS efficacy_subject (
  subject_key          VARCHAR(100) PRIMARY KEY,
  site_id              VARCHAR(50) NOT NULL,
  enrollment_date      TEXT,
  arm                  VARCHAR(50),
  first_dose_date      TEXT,
  treatment_end_date   TEXT,
  death_date           TEXT,
  follow_up_end_date   TEXT,
  status_at_cutoff     TEXT CHECK (status_at_cutoff IN ('ongoing','pd','death','withdrawal','lost_to_followup')),
  edc_last_modified    TEXT NOT NULL,
  synced_at            TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS data_cutoff (
  trial_id    VARCHAR(50) PRIMARY KEY,
  cutoff_date TEXT NOT NULL,
  set_by      VARCHAR(100) NOT NULL,
  set_at      TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS sdv_record (
  sdv_id            INTEGER PRIMARY KEY AUTOINCREMENT,
  trial_code        VARCHAR(100) NOT NULL,
  site_code         VARCHAR(100) NOT NULL,
  subject_id        VARCHAR(100) NOT NULL,
  form_name         VARCHAR(255) NOT NULL,
  verified          INTEGER NOT NULL DEFAULT 0,
  verified_by       VARCHAR(100),
  verified_at       TEXT,
  edc_last_modified TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sdv_record_scope_idx ON sdv_record(trial_code, site_code, subject_id);
CREATE TABLE IF NOT EXISTS ip_accountability_event (
  event_id          INTEGER PRIMARY KEY AUTOINCREMENT,
  trial_code        VARCHAR(100) NOT NULL,
  site_code         VARCHAR(100) NOT NULL,
  subject_id        VARCHAR(100),
  kit_id            VARCHAR(100) NOT NULL,
  stage             TEXT CHECK (stage IN ('RECEIPT','STORAGE','DISPENSING','RETURN','QUARANTINE','DISPOSITION')) NOT NULL,
  actor             VARCHAR(100) NOT NULL,
  signed_by         VARCHAR(100),
  event_at          TEXT NOT NULL,
  edc_last_modified TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ip_event_scope_idx ON ip_accountability_event(trial_code, site_code);
CREATE TABLE IF NOT EXISTS edc_support_meta (
  meta_key   VARCHAR(100) PRIMARY KEY,
  meta_value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS data_entry_record (
  entry_id          INTEGER PRIMARY KEY AUTOINCREMENT,
  trial_code        VARCHAR(100) NOT NULL,
  site_code         VARCHAR(100) NOT NULL,
  subject_id        VARCHAR(100) NOT NULL,
  visit_name        VARCHAR(255) NOT NULL,
  visit_date        TEXT NOT NULL,
  entered_at        TEXT,
  entered_by        VARCHAR(100),
  edc_last_modified TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS data_entry_scope_idx ON data_entry_record(trial_code, site_code);
CREATE TABLE IF NOT EXISTS ae_record (
  ae_id             INTEGER PRIMARY KEY AUTOINCREMENT,
  trial_code        VARCHAR(100) NOT NULL,
  site_code         VARCHAR(100) NOT NULL,
  subject_id        VARCHAR(100) NOT NULL,
  term              VARCHAR(255) NOT NULL,
  serious           INTEGER NOT NULL DEFAULT 0,
  reportable        INTEGER NOT NULL DEFAULT 0,
  grade             VARCHAR(20),
  onset_date        TEXT NOT NULL,
  edc_last_modified TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ae_scope_idx ON ae_record(trial_code, site_code);
CREATE TABLE IF NOT EXISTS lab_kit (
  kit_id            INTEGER PRIMARY KEY AUTOINCREMENT,
  trial_code        VARCHAR(100) NOT NULL,
  site_code         VARCHAR(100) NOT NULL,
  serial_number     VARCHAR(100) NOT NULL,
  direction         TEXT CHECK (direction IN ('RECEIVED','ISSUED')) NOT NULL,
  event_at          TEXT NOT NULL,
  expiration_date   TEXT NOT NULL,
  actor             VARCHAR(100),
  edc_last_modified TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS lab_kit_scope_idx ON lab_kit(trial_code, site_code);
CREATE TABLE IF NOT EXISTS protocol_deviation (
  deviation_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  trial_code        VARCHAR(100) NOT NULL,
  site_code         VARCHAR(100) NOT NULL,
  subject_id        VARCHAR(100) NOT NULL,
  category          VARCHAR(255) NOT NULL,
  description       TEXT NOT NULL,
  severity          TEXT CHECK (severity IN ('MAJOR','MINOR')) NOT NULL,
  status            TEXT CHECK (status IN ('OPEN','CLOSED')) NOT NULL,
  identified_date   TEXT NOT NULL,
  reported_by       VARCHAR(100),
  edc_last_modified TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS protocol_deviation_scope_idx ON protocol_deviation(trial_code, site_code);
`;

function dateDaysAgo(days: number): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function stampDaysAgo(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

function seed(db: DatabaseSync): void {
  const insertTrial = db.prepare(
    "INSERT INTO trial (trial_id,name,planned_total,start_date,end_date,status) VALUES (?,?,?,?,?,?)",
  );
  insertTrial.run("TRIAL-001", "Oncology Global Study", 1200, "2024-06-01", "2026-12-31", "ACTIVE");
  insertTrial.run("TRIAL-002", "Biomarker Sub-study", 300, "2025-01-15", "2026-06-30", "ACTIVE");

  const insertSite = db.prepare(
    "INSERT INTO site (site_id,trial_id,name,country_code,region,pi_name,planned_enrollment,status) VALUES (?,?,?,?,?,?,?,?)",
  );
  const sites = [
    ["SITE-003", "TRIAL-001", "Peking Union Medical College", "CN", "APAC", "Dr. Li Wei", 120, "ACTIVE"],
    ["SITE-004", "TRIAL-001", "Shanghai Renji Hospital", "CN", "APAC", "Dr. Chen Jing", 100, "ACTIVE"],
    ["SITE-005", "TRIAL-001", "Mayo Clinic", "US", "Americas", "Dr. Emily Carter", 160, "ACTIVE"],
    ["SITE-006", "TRIAL-001", "Cleveland Clinic", "US", "Americas", "Dr. Robert Chen", 120, "ACTIVE"],
  ] as const;
  for (const site of sites) insertSite.run(...site);

  const insertCra = db.prepare("INSERT INTO cra (cra_id,name,email,active_flag) VALUES (?,?,?,1)");
  insertCra.run("CRA-012", "Zhang San", "zhang.san@example.invalid");
  insertCra.run("CRA-013", "Emily Carter", "emily.carter@example.invalid");

  const insertMap = db.prepare(
    "INSERT INTO cra_site_map (cra_id,site_id,effective_from,effective_to,assigned_by) VALUES (?,?,?,NULL,?)",
  );
  insertMap.run("CRA-012", "SITE-003", "2025-01-01T00:00:00.000Z", "system");
  insertMap.run("CRA-012", "SITE-004", "2025-01-01T00:00:00.000Z", "system");
  insertMap.run("CRA-013", "SITE-005", "2025-01-01T00:00:00.000Z", "system");
  insertMap.run("CRA-013", "SITE-006", "2025-01-01T00:00:00.000Z", "system");

  const insertSubject = db.prepare(
    "INSERT INTO subject (subject_key,site_id,screening_date,enrollment_date,status,edc_last_modified) VALUES (?,?,?,?,?,?)",
  );
  for (const site of sites) {
    const siteNum = site[0].slice(-1);
    for (let i = 1; i <= 18; i += 1) {
      const status = i <= 12 ? "ENROLLED" : i <= 15 ? "SCREENING" : i <= 17 ? "FAILED" : "WITHDRAWN";
      const enrolled = status === "ENROLLED";
      const enrollmentDate = enrolled ? dateDaysAgo(Math.max(1, 56 - i * 3)) : null;
      const screeningDate = dateDaysAgo(Math.max(2, 62 - i * 3));
      insertSubject.run(
        `S-00${siteNum}-${String(i).padStart(3, "0")}`,
        site[0],
        screeningDate,
        enrollmentDate,
        status,
        stampDaysAgo(2 + (i % 5)),
      );
    }
  }

  const insertSnapshot = db.prepare(
    "INSERT OR REPLACE INTO enrollment_snapshot (snapshot_date,site_id,enrolled_count,planned_count) VALUES (?,?,?,?)",
  );
  const enrolledSubjects = db
    .prepare("SELECT site_id,enrollment_date FROM subject WHERE status='ENROLLED' AND enrollment_date IS NOT NULL")
    .all() as { site_id: string; enrollment_date: string }[];
  for (let day = 29; day >= 0; day -= 1) {
    const snapshotDate = dateDaysAgo(day);
    for (const site of sites) {
      const count = enrolledSubjects.filter(
        (s) => s.site_id === site[0] && s.enrollment_date <= snapshotDate,
      ).length;
      insertSnapshot.run(snapshotDate, site[0], count, site[6]);
    }
  }

  db.prepare(
    "INSERT INTO sync_log (sync_type,started_at,completed_at,records_processed,records_failed,status,error_detail) VALUES ('BATCH',?,?,72,0,'SUCCESS',NULL)",
  ).run(stampDaysAgo(2.2), stampDaysAgo(2));

  seedEfficacy(db);
}

/** Deterministic synthetic tumor-assessment data. No patient data. */
function seedEfficacy(db: DatabaseSync): void {
  const cutoff = "2026-12-01";
  db.prepare("INSERT INTO data_cutoff (trial_id,cutoff_date,set_by) VALUES (?,?,?)").run(
    "TRIAL-001",
    cutoff,
    "system",
  );

  const insertSubject = db.prepare(
    `INSERT INTO efficacy_subject
      (subject_key,site_id,enrollment_date,arm,first_dose_date,treatment_end_date,death_date,follow_up_end_date,status_at_cutoff,edc_last_modified)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  );
  const insertAssessment = db.prepare(
    `INSERT INTO tumor_assessment
      (subject_key,site_id,visit,assessment_date,overall_response,sod_target_mm,sod_baseline_mm,new_lesions,confirmed,edc_last_modified)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  );

  // 87 synthetic subjects: 3 CR, 29 PR, 38 SD, 12 PD, 5 not evaluable.
  // ORR = (3+29)/82 = 39.0%, matching the specification example.
  const responseOf = (i: number) =>
    i < 3 ? "CR" : i < 32 ? "PR" : i < 70 ? "SD" : i < 82 ? "PD" : "NE";
  const siteIds = ["SITE-003", "SITE-004", "SITE-005", "SITE-006"];
  const arms = ["Treatment_A", "Treatment_B"];
  const visits = ["Cycle 3 Scan", "Cycle 6 Scan", "Cycle 9 Scan", "Cycle 12 Scan"];
  const dayMs = 86_400_000;
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const cutoffMs = Date.parse(`${cutoff}T00:00:00Z`);

  for (let i = 0; i < 87; i += 1) {
    const siteId = siteIds[i % siteIds.length]!;
    const subjectKey = `SUBJ-${siteId.slice(-3)}-${String(i + 1).padStart(4, "0")}`;
    const arm = arms[i % arms.length]!;
    const enrollmentMs = cutoffMs - (90 + ((i * 17) % 430)) * dayMs;
    const firstDoseMs = enrollmentMs + 2 * dayMs;
    const baselineSod = Math.round((60 + ((i * 13) % 70) + 4.3) * 10) / 10;
    const response = responseOf(i);

    // Screening assessment (baseline, not assessable).
    insertAssessment.run(
      subjectKey,
      siteId,
      "Screening",
      iso(enrollmentMs - 5 * dayMs),
      "NE",
      baselineSod,
      baselineSod,
      0,
      1,
      stampDaysAgo(3),
    );

    if (response !== "NE") {
      const pct =
        response === "CR"
          ? -100
          : response === "PR"
            ? -31 - (i % 14)
            : response === "SD"
              ? -25 + (i % 9) * 5
              : 21 + (i % 8) * 5;
      const wantedScans = 2 + (i % 3);
      let scanCount = 0;
      for (let scan = 0; scan < wantedScans; scan += 1) {
        if (firstDoseMs + (scan + 1) * 63 * dayMs <= cutoffMs) scanCount += 1;
      }
      scanCount = Math.max(1, scanCount);
      for (let scan = 0; scan < scanCount; scan += 1) {
        const scanMs = firstDoseMs + (scan + 1) * 63 * dayMs;
        const fraction = (scan + 1) / scanCount;
        const runningPct = pct * fraction;
        const sod = Math.max(0, Math.round(baselineSod * (1 + runningPct / 100) * 10) / 10);
        const visitResponse =
          scan === scanCount - 1
            ? response
            : runningPct <= -30
              ? "PR"
              : runningPct >= 20
                ? "PD"
                : "SD";
        insertAssessment.run(
          subjectKey,
          siteId,
          visits[scan] || `Scan ${scan + 1}`,
          iso(scanMs),
          visitResponse,
          sod,
          baselineSod,
          response === "PD" && scan === scanCount - 1 ? 1 : 0,
          1,
          stampDaysAgo(3),
        );
      }
    }

    // Late progression among responders: best overall response stays CR/PR
    // (RECIST), but a PD event makes DOR/PFS estimable under Kaplan-Meier.
    let progressionMs: number | null = null;
    if ((response === "CR" || response === "PR") && i % 2 === 0) {
      const candidate = firstDoseMs + (180 + (i % 5) * 40) * dayMs;
      if (candidate < cutoffMs) {
        progressionMs = candidate;
        insertAssessment.run(
          subjectKey,
          siteId,
          "Progression Visit",
          iso(candidate),
          "PD",
          Math.round(baselineSod * 1.3 * 10) / 10,
          baselineSod,
          1,
          1,
          stampDaysAgo(3),
        );
      }
    }
    if (response === "PD") progressionMs = Math.min(cutoffMs - 20 * dayMs, firstDoseMs + 300 * dayMs);

    // Death events (any-cause) for OS. Keep within the observation window.
    const died = i % 13 === 0 || (response === "PD" && i % 4 === 0);
    const deathMs = died
      ? Math.min(cutoffMs - 10 * dayMs, firstDoseMs + (progressionMs ? 420 : 360) * dayMs)
      : null;

    // Some SD subjects stop treatment before 12 weeks, so CBR stays realistic.
    const shortTreatment = response === "SD" && i % 3 === 0;
    const withdrawalMs = i % 6 === 0 ? cutoffMs - 30 * dayMs : null;
    const endMs =
      deathMs ||
      progressionMs ||
      (shortTreatment ? Math.min(cutoffMs - 5 * dayMs, firstDoseMs + 70 * dayMs) : withdrawalMs);
    const status = deathMs
      ? "death"
      : progressionMs
        ? "pd"
        : shortTreatment || withdrawalMs
          ? "withdrawal"
          : "ongoing";
    insertSubject.run(
      subjectKey,
      siteId,
      iso(enrollmentMs),
      arm,
      iso(firstDoseMs),
      endMs ? iso(endMs) : null,
      deathMs ? iso(deathMs) : null,
      deathMs ? iso(deathMs) : cutoff,
      status,
      stampDaysAgo(3),
    );
  }
}

/**
 * Persistent, server-authoritative SDV and IP accountability records for the
 * CRC site workspace. Deterministic synthetic data only — no patient data.
 * Records are seeded once (guarded by edc_support_meta) so later API writes
 * and site-level changes survive restarts and rebuilds.
 */
function seedEdcSupport(db: DatabaseSync): void {
  const hash = (value: string) => {
    let result = 0;
    for (let i = 0; i < value.length; i += 1) result = (result * 31 + value.charCodeAt(i)) | 0;
    return Math.abs(result);
  };
  const isoDaysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const isoStampDaysAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

  const insertSdv = db.prepare(
    `INSERT INTO sdv_record (trial_code,site_code,subject_id,form_name,verified,verified_by,verified_at,edc_last_modified)
     VALUES (?,?,?,?,?,?,?,?)`,
  );
  const insertIp = db.prepare(
    `INSERT INTO ip_accountability_event (trial_code,site_code,subject_id,kit_id,stage,actor,signed_by,event_at,edc_last_modified)
     VALUES (?,?,?,?,?,?,?,?,?)`,
  );

  const sdvForms = [
    "Demographics",
    "Inclusion / Exclusion",
    "Medical History Log",
    "Concomitant Medication Log",
    "Adverse Event Log",
    "Vital Signs",
    "Physical Examination",
    "Laboratory Results",
    "Tumor Assessment Log",
    "Study Drug Administration",
    "Quality of Life",
    "Concomitant Procedure Log",
  ];

  for (const [trialCode, sites] of Object.entries(EDC_SUPPORT_SEED)) {
    for (const site of sites) {
      const siteNum = hash(site.code) % 97;
      for (const subject of site.subjects) {
        const subjectSeed = hash(`${site.code}/${subject.id}`);
        // Each subject has a subset of CRFs source-data-verified. The rate is
        // deterministic per subject and stable across restarts.
        const verifiedCount = Math.min(sdvForms.length, 5 + (subjectSeed % (sdvForms.length - 4)));
        sdvForms.forEach((form, index) => {
          const verified = index < verifiedCount ? 1 : 0;
          insertSdv.run(
            trialCode,
            site.code,
            subject.id,
            form,
            verified,
            verified ? `CRC-${String(siteNum).padStart(2, "0")}` : null,
            verified ? isoDaysAgo(2 + (subjectSeed % 20)) : null,
            isoStampDaysAgo(3 + (index % 6)),
          );
        });

        // IP accountability: one kit per active subject, with a receipt,
        // storage, dispensing and (for follow-up) return event. Each is a
        // separate attributable record rather than a single mutable status.
        const active = subject.status === "On Treatment" || subject.status === "Follow-up";
        if (active) {
          const kitId = `KIT-${String(siteNum).padStart(2, "0")}-${String(subjectSeed % 90 + 10)}`;
          const actor = `CRC-${String(siteNum).padStart(2, "0")}`;
          const stages: (typeof EDC_IP_STAGES)[number][] = ["RECEIPT", "STORAGE", "DISPENSING"];
          if (subject.status === "Follow-up") stages.push("RETURN");
          stages.forEach((stage, index) => {
            insertIp.run(
              trialCode,
              site.code,
              subject.id,
              kitId,
              stage,
              actor,
              actor,
              isoDaysAgo(28 - index * 7),
              isoStampDaysAgo(4 + index),
            );
          });
        }
      }

      // Site-level buffer stock: kits received and stored but not dispensed.
      const bufferSeed = hash(`${trialCode}/${site.code}/buffer`);
      const bufferKits = 2 + (bufferSeed % 4);
      for (let kit = 0; kit < bufferKits; kit += 1) {
        const kitId = `KIT-${String(siteNum).padStart(2, "0")}-S${String(kit + 1).padStart(2, "0")}`;
        const actor = `CRC-${String(siteNum).padStart(2, "0")}`;
        for (const [index, stage] of (["RECEIPT", "STORAGE"] as const).entries()) {
          insertIp.run(
            trialCode,
            site.code,
            null,
            kitId,
            stage,
            actor,
            actor,
            isoDaysAgo(40 - index * 3),
            isoStampDaysAgo(6 + index),
          );
        }
      }
    }
  }
  db.prepare("INSERT INTO edc_support_meta (meta_key,meta_value) VALUES (?,?)").run("seeded", "1");
}

/**
 * Second-wave CRC support records: data-entry compliance, AE/SAE and lab kits.
 * A separate marker is used so databases already carrying the first-wave seed
 * receive these rows exactly once without overwriting later writes.
 */
function seedEdcSupportV2(db: DatabaseSync): void {
  const hash = (value: string) => {
    let result = 0;
    for (let i = 0; i < value.length; i += 1) result = (result * 31 + value.charCodeAt(i)) | 0;
    return Math.abs(result);
  };
  const isoDaysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const isoStampDaysAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

  const insertEntry = db.prepare(
    `INSERT INTO data_entry_record (trial_code,site_code,subject_id,visit_name,visit_date,entered_at,entered_by,edc_last_modified)
     VALUES (?,?,?,?,?,?,?,?)`,
  );
  const insertAe = db.prepare(
    `INSERT INTO ae_record (trial_code,site_code,subject_id,term,serious,reportable,grade,onset_date,edc_last_modified)
     VALUES (?,?,?,?,?,?,?,?,?)`,
  );
  const insertKit = db.prepare(
    `INSERT INTO lab_kit (trial_code,site_code,serial_number,direction,event_at,expiration_date,actor,edc_last_modified)
     VALUES (?,?,?,?,?,?,?,?)`,
  );

  const entryVisits = ["Screening", "Cycle 1 Day 1", "Cycle 1 Day 15", "Cycle 2 Day 1", "Cycle 3 Day 1"];
  const aeTerms = ["Headache", "Nausea", "Fatigue", "Neutropenia", "Pyrexia", "Elevated ALT", "Rash"];
  const seriousTerms = ["Neutropenia", "Pyrexia", "Elevated ALT"];

  for (const [trialCode, sites] of Object.entries(EDC_SUPPORT_SEED)) {
    for (const site of sites) {
      const siteNum = hash(site.code) % 97;
      const actor = `CRC-${String(siteNum).padStart(2, "0")}`;
      for (const subject of site.subjects) {
        const subjectSeed = hash(`${site.code}/${subject.id}`);
        // Data entry: all studies use the same 5-day window after the visit.
        // A deterministic subset is on time, some are late, a few still pending.
        entryVisits.forEach((visit, index) => {
          const visitDate = isoDaysAgo(60 - index * 12);
          const roll = (subjectSeed + index * 17) % 10;
          const enteredAt = roll === 9 ? null : isoDaysAgo(60 - index * 12 - (roll < 7 ? 2 : 8));
          insertEntry.run(
            trialCode, site.code, subject.id, visit, visitDate,
            enteredAt, enteredAt ? actor : null, isoStampDaysAgo(3 + index),
          );
        });

        // AE / SAE: reportable SAE is a strict subset of SAE, which is a strict
        // subset of all AEs. Every event stays attributable to the subject.
        const aeCount = 1 + (subjectSeed % 3);
        for (let index = 0; index < aeCount; index += 1) {
          const serious = seriousTerms.includes(aeTerms[(subjectSeed + index) % aeTerms.length]) && (subjectSeed + index) % 2 === 0;
          const reportable = serious && (subjectSeed + index) % 4 === 2;
          insertAe.run(
            trialCode, site.code, subject.id,
            aeTerms[(subjectSeed + index) % aeTerms.length],
            serious ? 1 : 0, reportable ? 1 : 0,
            serious ? "3" : "1", isoDaysAgo(20 + index * 6), isoStampDaysAgo(5 + index),
          );
        }
      }

      // Lab kits: site-level receipts and issuances with serial and expiry.
      const kitCount = 3 + (hash(`${trialCode}/${site.code}/lab`) % 3);
      for (let kit = 0; kit < kitCount; kit += 1) {
        const serial = `LAB-${String(siteNum).padStart(2, "0")}-${String(hash(`${site.code}/lab/${kit}`) % 900 + 100)}`;
        const receivedAt = isoDaysAgo(50 - kit * 5);
        const expiration = new Date(Date.now() + (180 + kit * 30) * 86_400_000).toISOString().slice(0, 10);
        insertKit.run(trialCode, site.code, serial, "RECEIVED", receivedAt, expiration, actor, isoStampDaysAgo(8 + kit));
        if (kit % 2 === 0) {
          insertKit.run(trialCode, site.code, serial, "ISSUED", isoDaysAgo(42 - kit * 5), expiration, actor, isoStampDaysAgo(7 + kit));
        }
      }
    }
  }
  db.prepare("INSERT INTO edc_support_meta (meta_key,meta_value) VALUES (?,?)").run("seeded_v2", "1");
}

/**
 * Third-wave CRC support records: protocol deviations. Site- and subject-level
 * rows classified as major/minor and open/closed, seeded once so the Protocol
 * Deviation panel is backed by the same persistent CTMS source as SDV/IP.
 */
function seedEdcSupportV3(db: DatabaseSync): void {
  const hash = (value: string) => {
    let result = 0;
    for (let i = 0; i < value.length; i += 1) result = (result * 31 + value.charCodeAt(i)) | 0;
    return Math.abs(result);
  };
  const isoDaysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const isoStampDaysAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const insertDeviation = db.prepare(
    `INSERT INTO protocol_deviation (trial_code,site_code,subject_id,category,description,severity,status,identified_date,reported_by,edc_last_modified)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  );
  const deviations: [string, string][] = [
    ["Informed consent", "ICF re-consent completed after the updated protocol version"],
    ["Visit window", "Scheduled visit performed outside the protocol window"],
    ["IP handling", "IP accountability log entry completed late"],
    ["Laboratory procedure", "Central laboratory kit processed outside the protocol instruction"],
    ["Data entry", "Visit data entered after the 5-day window"],
    ["Protocol-specified assessment", "Required assessment not performed at the scheduled visit"],
  ];

  for (const [trialCode, sites] of Object.entries(EDC_SUPPORT_SEED)) {
    for (const site of sites) {
      const siteNum = hash(site.code) % 97;
      const reporter = `CRC-${String(siteNum).padStart(2, "0")}`;
      for (const subject of site.subjects) {
        const subjectSeed = hash(`${site.code}/${subject.id}`);
        const count = 1 + (subjectSeed % 2);
        for (let index = 0; index < count; index += 1) {
          const pick = (subjectSeed + index * 5) % deviations.length;
          const [category, description] = deviations[pick];
          const severity = (subjectSeed + index) % 3 === 0 ? "MAJOR" : "MINOR";
          const status = (subjectSeed + index) % 2 === 0 ? "OPEN" : "CLOSED";
          insertDeviation.run(
            trialCode, site.code, subject.id, category, description, severity, status,
            isoDaysAgo(9 + index * 11 + (subjectSeed % 8)), reporter, isoStampDaysAgo(4 + index),
          );
        }
      }
    }
  }
  db.prepare("INSERT INTO edc_support_meta (meta_key,meta_value) VALUES (?,?)").run("seeded_v3", "1");
}

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return rows.some((row) => row.name === column);
}

/** Rebuild tables created with the extended CHECK lists, preserving data. */
function migrateAnomalyColumns(db: DatabaseSync): void {
  const siteLegacy = !hasColumn(db, "site", "mapping_status");
  const subjectLegacy = !hasColumn(db, "subject", "raw_edc_status");
  if (!siteLegacy && !subjectLegacy) return;

  db.exec("PRAGMA foreign_keys=OFF");
  db.exec("PRAGMA legacy_alter_table=ON");
  try {
    if (siteLegacy) {
      db.exec("ALTER TABLE site RENAME TO site_legacy");
      db.exec(SITE_TABLE.replace("IF NOT EXISTS ", ""));
      db.exec(`
        INSERT INTO site (site_id,trial_id,name,country_code,region,pi_name,planned_enrollment,status,mapping_status)
        SELECT site_id,trial_id,name,country_code,region,pi_name,planned_enrollment,
          CASE WHEN status='UNMAPPED' THEN NULL ELSE status END,
          CASE WHEN status='UNMAPPED' THEN 'UNMAPPED' ELSE 'MAPPED' END
        FROM site_legacy
      `);
      db.exec("DROP TABLE site_legacy");
    }
    if (subjectLegacy) {
      db.exec("ALTER TABLE subject RENAME TO subject_legacy");
      db.exec(SUBJECT_TABLE.replace("IF NOT EXISTS ", ""));
      db.exec(`
        INSERT INTO subject (subject_key,site_id,screening_date,enrollment_date,status,raw_edc_status,edc_last_modified,synced_at)
        SELECT subject_key,site_id,screening_date,enrollment_date,
          CASE WHEN status='UNKNOWN' THEN NULL ELSE status END,
          CASE WHEN status='UNKNOWN' THEN status ELSE NULL END,
          edc_last_modified,synced_at
        FROM subject_legacy
      `);
      db.exec("DROP TABLE subject_legacy");
    }
  } finally {
    db.exec("PRAGMA legacy_alter_table=OFF");
    db.exec("PRAGMA foreign_keys=ON");
  }
}

export function getDb(): DatabaseSync {
  if (instance) return instance;
  const db = new DatabaseSync(dbPath);
  db.exec(SCHEMA);
  migrateAnomalyColumns(db);
  const count = db.prepare("SELECT COUNT(*) AS n FROM trial").get() as { n: number };
  if (count.n === 0) {
    db.exec("BEGIN");
    try {
      seed(db);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  // Efficacy tables may be added to an existing database. Seed them once by
  // checking the data_cutoff marker rather than the trial count.
  const cutoffCount = db.prepare("SELECT COUNT(*) AS n FROM data_cutoff").get() as { n: number };
  if (cutoffCount.n === 0) {
    db.exec("BEGIN");
    try {
      seedEfficacy(db);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  // EDC support records may be added to an existing database. Guard on the
  // dedicated marker so site-level writes are never overwritten by a reseed.
  const supportSeeded = db.prepare("SELECT meta_value FROM edc_support_meta WHERE meta_key='seeded'").get() as
    | { meta_value: string }
    | undefined;
  if (!supportSeeded) {
    db.exec("BEGIN");
    try {
      seedEdcSupport(db);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  const supportV2Seeded = db.prepare("SELECT meta_value FROM edc_support_meta WHERE meta_key='seeded_v2'").get() as
    | { meta_value: string }
    | undefined;
  if (!supportV2Seeded) {
    db.exec("BEGIN");
    try {
      seedEdcSupportV2(db);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  const supportV3Seeded = db.prepare("SELECT meta_value FROM edc_support_meta WHERE meta_key='seeded_v3'").get() as
    | { meta_value: string }
    | undefined;
  if (!supportV3Seeded) {
    db.exec("BEGIN");
    try {
      seedEdcSupportV3(db);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  instance = db;
  return db;
}

export function all(sql: string, ...params: unknown[]): CtmsRow[] {
  return getDb().prepare(sql).all(...params);
}

export function one(sql: string, ...params: unknown[]): CtmsRow | undefined {
  return getDb().prepare(sql).get(...params);
}

export function run(sql: string, ...params: unknown[]): { changes: number; lastInsertRowid: number | bigint } {
  return getDb().prepare(sql).run(...params);
}

export const ctmsDbPath = dbPath;
