/**
 * Canonical EDC demo site/subject catalog used by the CRC workspace.
 *
 * These identifiers match app/platform/edc-navigation.ts, which is what a
 * coordinator actually sees in the EDC tree. Kept dependency-free so both the
 * SQLite seeder (lib/ctms/db.ts) and the read model (lib/ctms/edc-support.ts)
 * can share it without a circular import.
 *
 * All records are synthetic. No patient data is stored.
 */
export type SeedSubject = { id: string; status: "Screening" | "Eligible" | "On Treatment" | "Follow-up" };
export type SeedSite = { code: string; name: string; subjects: SeedSubject[] };

export const EDC_SUPPORT_SEED: Record<string, SeedSite[]> = {
  "EAL-HCC-001": [
    {
      code: "Site 101",
      name: "Shanghai Central Hospital",
      subjects: [
        { id: "EAL-101-001", status: "On Treatment" },
        { id: "EAL-101-002", status: "Eligible" },
        { id: "EAL-101-003", status: "Screening" },
      ],
    },
    {
      code: "Site 102",
      name: "Beijing Oncology Center",
      subjects: [
        { id: "EAL-102-001", status: "Follow-up" },
        { id: "EAL-102-002", status: "On Treatment" },
      ],
    },
    {
      code: "Site 201",
      name: "US Clinical Research Center",
      subjects: [
        { id: "EAL-201-001", status: "On Treatment" },
        { id: "EAL-201-002", status: "Screening" },
        { id: "EAL-201-003", status: "Eligible" },
      ],
    },
  ],
  "WYX-301": [
    {
      code: "Site 301",
      name: "WYX-301 China Clinical Center",
      subjects: [
        { id: "WYX301-301-001", status: "On Treatment" },
        { id: "WYX301-301-002", status: "Screening" },
      ],
    },
    {
      code: "Site 401",
      name: "WYX-301 US Clinical Center",
      subjects: [{ id: "WYX301-401-001", status: "Eligible" }],
    },
  ],
};

export const EDC_IP_STAGES = ["RECEIPT", "STORAGE", "DISPENSING", "RETURN", "QUARANTINE", "DISPOSITION"] as const;

/**
 * Oncology efficacy bridge: platform trial/site codes → CTMS trial/site IDs
 * used by the efficacy tables (tumor_assessment / efficacy_subject).
 * Only oncology trials appear here; non-oncology trials fall back to a plain
 * "Efficacy" panel with no tumor-assessment data.
 */
export const EDC_EFFICACY_MAP: Record<string, { trialId: string; sites: Record<string, string> }> = {
  "EAL-HCC-001": {
    trialId: "TRIAL-001",
    sites: { "Site 101": "SITE-003", "Site 102": "SITE-004", "Site 201": "SITE-005" },
  },
};
