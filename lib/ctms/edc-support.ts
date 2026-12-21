import { all } from "./db";
import { EDC_SUPPORT_SEED } from "./edc-support-seed";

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

  const sites = Array.from(bySite.values());
  const summary = {
    total_crfs: sites.reduce((sum, site) => sum + site.sdv.total_crfs, 0),
    verified_crfs: sites.reduce((sum, site) => sum + site.sdv.verified_crfs, 0),
    pending_crfs: sites.reduce((sum, site) => sum + site.sdv.pending_crfs, 0),
    percent: 0,
    kits_on_hand: sites.reduce((sum, site) => sum + site.ip.kits_on_hand, 0),
    dispensed_subjects: sites.reduce((sum, site) => sum + site.ip.dispensed_subjects, 0),
    accountability_records: sites.reduce((sum, site) => sum + site.ip.accountability_records, 0),
  };
  summary.percent = percent(summary.verified_crfs, summary.total_crfs);

  return {
    trial_code: trialCode,
    source: "ctms-sqlite",
    as_of: new Date().toISOString().slice(0, 10),
    sites,
    summary,
  };
}
