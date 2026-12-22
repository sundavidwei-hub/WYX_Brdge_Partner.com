"use client";

import { useEffect, useState } from "react";
import type { EdcSite } from "./edc-navigation";
import { baseTrialName } from "./platform-access";

/**
 * Client reader for the CRC site-level SDV + IP accountability data source.
 * Mirrors the efficacy panel's token-exchange pattern: demo sessions get a
 * read-only CTA token carrying the CRC's demo site scope; working sessions
 * exchange their signed platform token, whose site assignments are embedded in
 * the CTMS JWT. All figures come from the server — none are derived here.
 */
export type CrcSdvSubject = {
  subject_id: string;
  site_code: string;
  total_crfs: number;
  verified_crfs: number;
  pending_crfs: number;
  percent: number;
};

export type CrcIpEvent = {
  event_id: number;
  kit_id: string;
  subject_id: string | null;
  stage: string;
  actor: string;
  signed_by: string | null;
  event_at: string;
};

export type CrcDataEntryVisit = {
  subject_id: string;
  visit_name: string;
  visit_date: string;
  entered_at: string | null;
  entered_by: string | null;
  days_to_entry: number | null;
  on_time: boolean | null;
};

export type CrcAeEvent = {
  ae_id: number;
  subject_id: string;
  term: string;
  serious: boolean;
  reportable: boolean;
  grade: string;
  onset_date: string;
};

export type CrcLabKit = {
  serial_number: string;
  direction: "RECEIVED" | "ISSUED";
  event_at: string;
  expiration_date: string;
  actor: string | null;
};

export type CrcEfficacySubject = {
  subject_id: string;
  site_id: string;
  arm: string | null;
  best_response: string;
  best_pct_change: number | null;
  pfs_months: number | null;
  dor_months: number | null;
  assessable: boolean;
};

export type CrcEfficacySite = {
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
  subjects: CrcEfficacySubject[];
};

export type CrcProtocolDeviation = {
  deviation_id: number;
  subject_id: string;
  category: string;
  description: string;
  severity: "MAJOR" | "MINOR";
  status: "OPEN" | "CLOSED";
  identified_date: string;
  reported_by: string | null;
};

export type CrcSupportSite = {
  site_code: string;
  sdv: {
    total_crfs: number;
    verified_crfs: number;
    pending_crfs: number;
    percent: number;
    subjects: CrcSdvSubject[];
  };
  ip: {
    kits_on_hand: number;
    dispensed_subjects: number;
    accountability_records: number;
    events: CrcIpEvent[];
  };
  dataEntry: {
    visits_due: number;
    entered_within_window: number;
    entered_late: number;
    pending: number;
    percent: number;
    visits: CrcDataEntryVisit[];
  };
  ae: {
    total: number;
    sae: number;
    reportable_sae: number;
    events: CrcAeEvent[];
  };
  labKits: {
    received: number;
    issued: number;
    on_hand: number;
    events: CrcLabKit[];
  };
  protocolDeviation: {
    total: number;
    major: number;
    minor: number;
    open: number;
    closed: number;
    events: CrcProtocolDeviation[];
  };
  efficacy: CrcEfficacySite;
};

export type CrcSupportData = {
  trial_code: string;
  source: "ctms-sqlite";
  as_of: string;
  sites: CrcSupportSite[];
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

type Args = {
  enabled: boolean;
  trial: string;
  sites: EdcSite[];
  approverToken: string;
  sessionToken: string;
};

export function useCrcSupport({ enabled, trial, sites, approverToken, sessionToken }: Args) {
  const [data, setData] = useState<CrcSupportData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const siteKey = sites.map((site) => `${site.code}:${site.name}`).join("|");
  // The server trial-config renamed EAL-HCC-001 → WYX-001 for display. The
  // EDC/CTMS data stores are keyed to the base identity, so resolve it here.
  const baseTrial = baseTrialName(trial);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const siteIdentifiers = sites.flatMap((site) => [site.code, site.name]);
        const exchangeBody = approverToken
          ? { approverToken }
          : sessionToken
            ? { sessionToken }
            : { demo: true, sites: siteIdentifiers };
        const exchange = await fetch("/api/v1/ctms/auth/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(exchangeBody),
          cache: "no-store",
        });
        if (!exchange.ok) throw new Error("Site data access could not be authorized.");
        const grant = (await exchange.json()) as { accessToken: string };
        if (cancelled) return;

        const params = new URLSearchParams({ trial_code: baseTrial });
        const response = await fetch(`/api/v1/ctms/edc-support?${params.toString()}`, {
          headers: { Authorization: `Bearer ${grant.accessToken}` },
          cache: "no-store",
        });
        if (!response.ok) {
          const detail = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(detail.error || `Site data request failed (${response.status}).`);
        }
        const payload = (await response.json()) as CrcSupportData;
        if (!cancelled) setData(payload);
      } catch (cause) {
        if (!cancelled) {
          setData(null);
          setError(cause instanceof Error ? cause.message : "Site data could not be loaded.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
    // siteKey captures the site scope without depending on array identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, baseTrial, approverToken, sessionToken, siteKey]);

  return { data, loading, error };
}
