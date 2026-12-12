import { DatabaseSync } from "node:sqlite";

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
