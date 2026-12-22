import { all } from "./db";
import { EDC_SUPPORT_SEED, EDC_EFFICACY_MAP } from "./edc-support-seed";
import { buildEfficacy } from "./efficacy";

/**
 * Server-authoritative read model for the CRC site workspace.
 *
 * SDV percentages and IP accountability figures are aggregated from persisted
 * sdv_record / ip_accountability_event rows — never derived in the browser.
 * The caller supplies the site codes it is allowed to see; the aggregator
 * filters strictly by those codes so nothing leaks across assigned sites.
 */
export type SdvSubjectRow = {
  subject_id: string;
  site_code: string;
  total_crfs: number;
  verified_crfs: number;
  pending_crfs: number;
  percent: number;
};

export type IpEventRow = {
  event_id: number;
  kit_id: string;
  subject_id: string | null;
  stage: string;
  actor: string;
  signed_by: string | null;
  event_at: string;
};

export type DataEntryVisitRow = {
  subject_id: string;
  visit_name: string;
  visit_date: string;
  entered_at: string | null;
  entered_by: string | null;
  days_to_entry: number | null;
  on_time: boolean | null;
};

export type AeEventRow = {
  ae_id: number;
  subject_id: string;
  term: string;
  serious: boolean;
  reportable: boolean;
  grade: string;
  onset_date: string;
};

export type LabKitRow = {
  serial_number: string;
  direction: "RECEIVED" | "ISSUED";
  event_at: string;
  expiration_date: string;
  actor: string | null;
};

export type EfficacySubjectRow = {
  subject_id: string;
  site_id: string;
  arm: string | null;
  best_response: string;
  best_pct_change: number | null;
  pfs_months: number | null;
  dor_months: number | null;
  assessable: boolean;
};

export type EfficacySiteData = {
  available: boolean;
  trial_id: string | null;
  data_cutoff: string | null;
  summary: {
    total_subjects: number;
    assessable: number;
    cr_count: number;
    pr_count: number;
    sd_count: number;
    pd_count: number;
    orr_pct: number;
    cbr_pct: number;
    median_pfs_months: number | null;
    median_dor_months: number | null;
  } | null;
  subjects: EfficacySubjectRow[];
};

export type ProtocolDeviationRow = {
  deviation_id: number;
  subject_id: string;
  category: string;
  description: string;
  severity: "MAJOR" | "MINOR";
  status: "OPEN" | "CLOSED";
  identified_date: string;
  reported_by: string | null;
};

export type EdcSupportSite = {
  site_code: string;
  sdv: {
    total_crfs: number;
    verified_crfs: number;
    pending_crfs: number;
    percent: number;
    subjects: SdvSubjectRow[];
  };
  ip: {
    kits_on_hand: number;
    dispensed_subjects: number;
    accountability_records: number;
    events: IpEventRow[];
  };
  dataEntry: {
    visits_due: number;
    entered_within_window: number;
    entered_late: number;
    pending: number;
    percent: number;
    visits: DataEntryVisitRow[];
  };
  ae: {
    total: number;
    sae: number;
    reportable_sae: number;
    events: AeEventRow[];
  };
  labKits: {
    received: number;
    issued: number;
    on_hand: number;
    events: LabKitRow[];
  };
  protocolDeviation: {
    total: number;
    major: number;
    minor: number;
    open: number;
    closed: number;
    events: ProtocolDeviationRow[];
  };
  efficacy: EfficacySiteData;
};

export type EdcSupportPayload = {
  trial_code: string;
  source: "ctms-sqlite";
  as_of: string;
  sites: EdcSupportSite[];
  summary: {
    total_crfs: number;
    verified_crfs: number;
    pending_crfs: number;
    percent: number;
    kits_on_hand: number;
    dispensed_subjects: number;
    accountability_records: number;
    visits_due: number;
    entered_within_window: number;
    entered_late: number;
    pending: number;
    data_entry_percent: number;
    ae_total: number;
    sae_total: number;
    reportable_sae: number;
    lab_kits_received: number;
    lab_kits_issued: number;
    lab_kits_on_hand: number;
    deviations_total: number;
    deviations_major: number;
    deviations_open: number;
    efficacy_available: boolean;
    efficacy_total_subjects: number;
    efficacy_assessable: number;
    efficacy_responders: number;
    efficacy_orr_pct: number;
    efficacy_cbr_pct: number;
    efficacy_median_pfs_months: number | null;
    efficacy_median_dor_months: number | null;
  };
};

type SdvAgg = {
  site_code: string;
  subject_id: string;
  total_crfs: number;
  verified_crfs: number;
};

type IpAgg = {
  site_code: string;
  kits_on_hand: number;
  dispensed_subjects: number;
  accountability_records: number;
};

function percent(verified: number, total: number): number {
  return total > 0 ? Math.round((verified / total) * 100) : 0;
}

type EfficacySummary = NonNullable<EfficacySiteData["summary"]>;

function efficacyNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function efficacyNumberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function efficacySummary(raw: Record<string, unknown>): EfficacySummary {
  return {
    total_subjects: efficacyNumber(raw.total_subjects),
    assessable: efficacyNumber(raw.assessable),
    cr_count: efficacyNumber(raw.cr_count),
    pr_count: efficacyNumber(raw.pr_count),
    sd_count: efficacyNumber(raw.sd_count),
    pd_count: efficacyNumber(raw.pd_count),
    orr_pct: efficacyNumber(raw.orr_pct),
    cbr_pct: efficacyNumber(raw.cbr_pct),
    median_pfs_months: efficacyNumberOrNull(raw.median_pfs_months),
    median_dor_months: efficacyNumberOrNull(raw.median_dor_months),
  };
}

/** Case-insensitive intersection of the caller's sites with the trial's sites. */
export function allowedTrialSites(trialCode: string, siteCodes: string[]): string[] {
  const trialSites = EDC_SUPPORT_SEED[trialCode] || [];
  const requested = new Set(siteCodes.map((code) => code.toLowerCase().trim()));
  return trialSites
    .filter(
      (site) =>
        requested.has(site.code.toLowerCase()) || requested.has(site.name.toLowerCase()),
    )
    .map((site) => site.code);
}

export function allTrialSites(trialCode: string): string[] {
  return (EDC_SUPPORT_SEED[trialCode] || []).map((site) => site.code);
}

export function buildEdcSupport(trialCode: string, allowedSites: string[]): EdcSupportPayload {
  const scope = allowedSites.length ? allowedSites : [];
  const inScope = scope.length
    ? `site_code IN (${scope.map(() => "?").join(",")})`
    : "1=0";

  const sdvAgg = scope.length
    ? (all(
        `SELECT site_code,subject_id,COUNT(*) AS total_crfs,
          SUM(CASE WHEN verified=1 THEN 1 ELSE 0 END) AS verified_crfs
         FROM sdv_record WHERE trial_code=? AND ${inScope}
         GROUP BY site_code,subject_id ORDER BY site_code,subject_id`,
        trialCode,
        ...scope,
      ) as SdvAgg[])
    : [];

  const ipAgg = scope.length
    ? (all(
        `SELECT site_code,
          COUNT(DISTINCT CASE WHEN stage IN ('RECEIPT','STORAGE') AND kit_id NOT IN
            (SELECT kit_id FROM ip_accountability_event WHERE stage='DISPENSING' AND trial_code=? AND site_code=e.site_code)
            THEN kit_id END) AS kits_on_hand,
          COUNT(DISTINCT CASE WHEN stage='DISPENSING' THEN subject_id END) AS dispensed_subjects,
          COUNT(*) AS accountability_records
         FROM ip_accountability_event e
         WHERE trial_code=? AND ${inScope.replace("site_code", "e.site_code")}
         GROUP BY e.site_code ORDER BY e.site_code`,
        trialCode,
        trialCode,
        ...scope,
      ) as IpAgg[])
    : [];

  const bySite = new Map<string, EdcSupportSite>();
  for (const code of scope) {
    bySite.set(code, {
      site_code: code,
      sdv: { total_crfs: 0, verified_crfs: 0, pending_crfs: 0, percent: 0, subjects: [] },
      ip: { kits_on_hand: 0, dispensed_subjects: 0, accountability_records: 0, events: [] },
      dataEntry: { visits_due: 0, entered_within_window: 0, entered_late: 0, pending: 0, percent: 0, visits: [] },
      ae: { total: 0, sae: 0, reportable_sae: 0, events: [] },
      labKits: { received: 0, issued: 0, on_hand: 0, events: [] },
      protocolDeviation: { total: 0, major: 0, minor: 0, open: 0, closed: 0, events: [] },
      efficacy: { available: false, trial_id: null, data_cutoff: null, summary: null, subjects: [] },
    });
  }

  for (const row of sdvAgg) {
    const site = bySite.get(row.site_code);
    if (!site) continue;
    const total = Number(row.total_crfs);
    const verified = Number(row.verified_crfs);
    site.sdv.subjects.push({
      subject_id: row.subject_id,
      site_code: row.site_code,
      total_crfs: total,
      verified_crfs: verified,
      pending_crfs: total - verified,
      percent: percent(verified, total),
    });
    site.sdv.total_crfs += total;
    site.sdv.verified_crfs += verified;
  }
  for (const site of bySite.values()) {
    site.sdv.pending_crfs = site.sdv.total_crfs - site.sdv.verified_crfs;
    site.sdv.percent = percent(site.sdv.verified_crfs, site.sdv.total_crfs);
  }

  for (const row of ipAgg) {
    const site = bySite.get(row.site_code);
    if (!site) continue;
    site.ip.kits_on_hand = Number(row.kits_on_hand);
    site.ip.dispensed_subjects = Number(row.dispensed_subjects);
    site.ip.accountability_records = Number(row.accountability_records);
  }

  // Attach accountability events per site (small, deterministic data set).
  for (const site of bySite.values()) {
    site.ip.events = all(
      `SELECT event_id,kit_id,subject_id,stage,actor,signed_by,event_at
       FROM ip_accountability_event WHERE trial_code=? AND site_code=?
       ORDER BY event_at DESC, event_id DESC LIMIT 200`,
      trialCode,
      site.site_code,
    ) as IpEventRow[];
  }

  // Second-wave records: data-entry compliance (5-day window), AE/SAE and lab kits.
  // The 5-day rule applies to every study in the same way.
  for (const site of bySite.values()) {
    const entries = all(
      `SELECT subject_id,visit_name,visit_date,entered_at,entered_by
       FROM data_entry_record WHERE trial_code=? AND site_code=?
       ORDER BY visit_date, subject_id`,
      trialCode,
      site.site_code,
    ) as {
      subject_id: string;
      visit_name: string;
      visit_date: string;
      entered_at: string | null;
      entered_by: string | null;
    }[];
    for (const row of entries) {
      const due = new Date(`${row.visit_date}T00:00:00Z`).getTime();
      const entered = row.entered_at ? new Date(`${row.entered_at.slice(0, 10)}T00:00:00Z`).getTime() : null;
      const days = entered === null ? null : Math.round((entered - due) / 86_400_000);
      const onTime = days === null ? null : days >= 0 && days <= 5;
      site.dataEntry.visits.push({
        subject_id: row.subject_id,
        visit_name: row.visit_name,
        visit_date: row.visit_date,
        entered_at: row.entered_at,
        entered_by: row.entered_by,
        days_to_entry: days,
        on_time: onTime,
      });
      site.dataEntry.visits_due += 1;
      if (onTime === true) site.dataEntry.entered_within_window += 1;
      else if (onTime === false) site.dataEntry.entered_late += 1;
      else site.dataEntry.pending += 1;
    }
    site.dataEntry.percent = percent(site.dataEntry.entered_within_window, site.dataEntry.visits_due);

    const aeRows = all(
      `SELECT ae_id,subject_id,term,serious,reportable,grade,onset_date
       FROM ae_record WHERE trial_code=? AND site_code=? ORDER BY onset_date DESC, ae_id DESC`,
      trialCode,
      site.site_code,
    ) as {
      ae_id: number;
      subject_id: string;
      term: string;
      serious: number;
      reportable: number;
      grade: string;
      onset_date: string;
    }[];
    site.ae.events = aeRows.map((row) => ({
      ae_id: Number(row.ae_id),
      subject_id: row.subject_id,
      term: row.term,
      serious: Boolean(row.serious),
      reportable: Boolean(row.reportable),
      grade: row.grade,
      onset_date: row.onset_date,
    }));
    site.ae.total = aeRows.length;
    site.ae.sae = aeRows.filter((row) => row.serious === 1).length;
    site.ae.reportable_sae = aeRows.filter((row) => row.reportable === 1).length;

    const kitRows = all(
      `SELECT serial_number,direction,event_at,expiration_date,actor
       FROM lab_kit WHERE trial_code=? AND site_code=? ORDER BY event_at DESC, kit_id DESC`,
      trialCode,
      site.site_code,
    ) as LabKitRow[];
    site.labKits.events = kitRows;
    site.labKits.received = kitRows.filter((row) => row.direction === "RECEIVED").length;
    site.labKits.issued = kitRows.filter((row) => row.direction === "ISSUED").length;
    site.labKits.on_hand = site.labKits.received - site.labKits.issued;

    const deviationRows = all(
      `SELECT deviation_id,subject_id,category,description,severity,status,identified_date,reported_by
       FROM protocol_deviation WHERE trial_code=? AND site_code=? ORDER BY identified_date DESC, deviation_id DESC`,
      trialCode,
      site.site_code,
    ) as {
      deviation_id: number;
      subject_id: string;
      category: string;
      description: string;
      severity: "MAJOR" | "MINOR";
      status: "OPEN" | "CLOSED";
      identified_date: string;
      reported_by: string | null;
    }[];
    site.protocolDeviation.events = deviationRows.map((row) => ({
      deviation_id: Number(row.deviation_id),
      subject_id: row.subject_id,
      category: row.category,
      description: row.description,
      severity: row.severity,
      status: row.status,
      identified_date: row.identified_date,
      reported_by: row.reported_by,
    }));
    site.protocolDeviation.total = deviationRows.length;
    site.protocolDeviation.major = deviationRows.filter((row) => row.severity === "MAJOR").length;
    site.protocolDeviation.minor = deviationRows.filter((row) => row.severity === "MINOR").length;
    site.protocolDeviation.open = deviationRows.filter((row) => row.status === "OPEN").length;
    site.protocolDeviation.closed = deviationRows.filter((row) => row.status === "CLOSED").length;

    // Oncology efficacy: read the existing tumor_assessment / efficacy_subject
    // tables through the CTMS efficacy read model. Non-oncology trials have no
    // mapping and report available=false so the UI falls back to "Efficacy".
    const efficacyMap = EDC_EFFICACY_MAP[trialCode];
    const ctmsSite = efficacyMap?.sites[site.site_code];
    if (efficacyMap && ctmsSite) {
      const result = buildEfficacy(
        { trialId: efficacyMap.trialId, allowedSites: [ctmsSite], includeUnassessable: true },
        "swimming",
      );
      site.efficacy = {
        available: true,
        trial_id: result.trial_id,
        data_cutoff: result.data_cutoff,
        summary: efficacySummary(result.summary),
        subjects: result.subjects.map((subject) => ({
          subject_id: subject.subject_id,
          site_id: subject.site_id,
          arm: subject.arm,
          best_response: subject.best_response,
          best_pct_change: subject.best_pct_change,
          pfs_months: subject.pfs_months,
          dor_months: subject.dor_months,
          assessable: subject.assessable,
        })),
      };
    }
  }

  const sites = Array.from(bySite.values());
  const efficacyMap = EDC_EFFICACY_MAP[trialCode];
  const scopeCtmsSites = efficacyMap
    ? sites.map((site) => efficacyMap.sites[site.site_code]).filter((value): value is string => Boolean(value))
    : [];
  const overallEfficacy = efficacyMap && scopeCtmsSites.length
    ? buildEfficacy(
        { trialId: efficacyMap.trialId, allowedSites: scopeCtmsSites, includeUnassessable: true },
        "swimming",
      )
    : null;
  const overallSummary = overallEfficacy ? efficacySummary(overallEfficacy.summary) : null;

  const summary = {
    total_crfs: sites.reduce((sum, site) => sum + site.sdv.total_crfs, 0),
    verified_crfs: sites.reduce((sum, site) => sum + site.sdv.verified_crfs, 0),
    pending_crfs: sites.reduce((sum, site) => sum + site.sdv.pending_crfs, 0),
    percent: 0,
    kits_on_hand: sites.reduce((sum, site) => sum + site.ip.kits_on_hand, 0),
    dispensed_subjects: sites.reduce((sum, site) => sum + site.ip.dispensed_subjects, 0),
    accountability_records: sites.reduce((sum, site) => sum + site.ip.accountability_records, 0),
    visits_due: sites.reduce((sum, site) => sum + site.dataEntry.visits_due, 0),
    entered_within_window: sites.reduce((sum, site) => sum + site.dataEntry.entered_within_window, 0),
    entered_late: sites.reduce((sum, site) => sum + site.dataEntry.entered_late, 0),
    pending: sites.reduce((sum, site) => sum + site.dataEntry.pending, 0),
    data_entry_percent: 0,
    ae_total: sites.reduce((sum, site) => sum + site.ae.total, 0),
    sae_total: sites.reduce((sum, site) => sum + site.ae.sae, 0),
    reportable_sae: sites.reduce((sum, site) => sum + site.ae.reportable_sae, 0),
    lab_kits_received: sites.reduce((sum, site) => sum + site.labKits.received, 0),
    lab_kits_issued: sites.reduce((sum, site) => sum + site.labKits.issued, 0),
    lab_kits_on_hand: sites.reduce((sum, site) => sum + site.labKits.on_hand, 0),
    deviations_total: sites.reduce((sum, site) => sum + site.protocolDeviation.total, 0),
    deviations_major: sites.reduce((sum, site) => sum + site.protocolDeviation.major, 0),
    deviations_open: sites.reduce((sum, site) => sum + site.protocolDeviation.open, 0),
    efficacy_available: Boolean(overallSummary),
    efficacy_total_subjects: overallSummary?.total_subjects ?? 0,
    efficacy_assessable: overallSummary?.assessable ?? 0,
    efficacy_responders: overallSummary ? overallSummary.cr_count + overallSummary.pr_count : 0,
    efficacy_orr_pct: overallSummary?.orr_pct ?? 0,
    efficacy_cbr_pct: overallSummary?.cbr_pct ?? 0,
    efficacy_median_pfs_months: overallSummary?.median_pfs_months ?? null,
    efficacy_median_dor_months: overallSummary?.median_dor_months ?? null,
  };
  summary.percent = percent(summary.verified_crfs, summary.total_crfs);
  summary.data_entry_percent = percent(summary.entered_within_window, summary.visits_due);

  return {
    trial_code: trialCode,
    source: "ctms-sqlite",
    as_of: new Date().toISOString().slice(0, 10),
    sites,
    summary,
  };
}
