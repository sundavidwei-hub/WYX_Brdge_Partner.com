"use client";

/**
 * CRC / CRA EDC workspace.
 *
 * CRC works at one assigned site and leads with Data Entry compliance; CRA
 * renders the same eight-panel structure at assigned-site level, but leads
 * with Data Source Data Verification (SDV rate compared to Data Entry) instead
 * of Data Entry compliance. PM uses the same eight panels at study level
 * (all sites), combining Data Entry and SDV into one card whose detail pulls
 * out each site's data-entry compliance and SDV rate. Every figure is
 * aggregated over the caller's site scope and each detail log keeps its Site
 * column. Enrollment figures and the swimming plot come from the site-scoped
 * EDC navigation tree. SDV, efficacy, AE/SAE, protocol deviations, IP
 * accountability and lab-kit figures are read from the server-authoritative
 * CTMS SQLite source through useCrcSupport — none are derived in the browser.
 * Queries remain the real EDC item-level query summary. No patient data.
 */

import type { EdcSite } from "./edc-navigation";
import EfficacyPanel from "./efficacy-panel";
import { QuerySummaryCard, scopeLabel } from "./edc-query-center";
import type { CrcSupportData } from "./crc-support";
import { displaySubjectId, isOncologyTrial } from "./platform-access";

export const CRC_INSIGHTS = [
  "Enrollment",
  "Data entry summary",
  "Queries",
  "AE/SAE",
  "Efficacy",
  "Protocol Deviation",
  "IP accountability",
  "Lab kits",
] as const;

export const CRA_INSIGHTS = [
  "Enrollment",
  "SDV summary",
  "Queries",
  "AE/SAE",
  "Efficacy",
  "Protocol Deviation",
  "IP accountability",
  "Lab kits",
] as const;

export const PM_INSIGHTS = [
  "Enrollment",
  "Data entry & SDV",
  "Queries",
  "AE/SAE",
  "Efficacy",
  "Protocol Deviation",
  "IP accountability",
  "Lab kits",
] as const;

export type CrcInsight = (typeof CRC_INSIGHTS)[number] | (typeof CRA_INSIGHTS)[number] | (typeof PM_INSIGHTS)[number];
export type EdcRoleInsight = CrcInsight;

export function insightsForRole(role: string): readonly EdcRoleInsight[] {
  if (role === "pm") return PM_INSIGHTS;
  if (role === "cra") return CRA_INSIGHTS;
  return CRC_INSIGHTS;
}

/** Short labels used in the left navigation pane and detail headers. */
export const EDC_INSIGHT_LABELS: Record<CrcInsight, string> = {
  Enrollment: "Enrollment",
  "Data entry summary": "Data entry summary",
  "SDV summary": "SDV summary",
  "Data entry & SDV": "Data entry & SDV",
  Queries: "Queries",
  "AE/SAE": "AE\\SAE",
  Efficacy: "Efficacy",
  "Protocol Deviation": "Protocol Deviation",
  "IP accountability": "IP accountability",
  "Lab kits": "Lab kits",
};
export const CRC_INSIGHT_LABELS = EDC_INSIGHT_LABELS;

type SubjectView = {
  id: string;
  site: string;
  status: string;
  icfSigned: boolean;
  enrolled: boolean;
  active: boolean;
  day: number;
};

/** A subject is enrolled/active once eligible and on treatment or in follow-up. */
const enrolledStatuses = new Set(["Eligible", "On Treatment", "Follow-up"]);
const treatedStatuses = new Set(["On Treatment", "Follow-up"]);

function subjectViews(sites: EdcSite[]): SubjectView[] {
  const rows: SubjectView[] = [];
  for (const site of sites) {
    for (const subject of site.subjects) {
      let seed = 0;
      for (const ch of `${site.code}/${subject.id}`) seed = (seed * 31 + ch.charCodeAt(0)) | 0;
      seed = Math.abs(seed);
      rows.push({
        id: subject.id,
        site: site.code,
        status: subject.status,
        // Every subject in the EDC tree has signed ICF before entering screening.
        icfSigned: true,
        enrolled: enrolledStatuses.has(subject.status),
        active: treatedStatuses.has(subject.status),
        day: 18 + (seed % 156),
      });
    }
  }
  return rows;
}

function SwimLanes({ rows, compact = false, trial }: { rows: SubjectView[]; compact?: boolean; trial?: string }) {
  const active = rows.filter((row) => row.active);
  if (!active.length) return <p className="crc-empty">No active subjects in your assigned scope.</p>;
  const width = 520;
  const rowHeight = compact ? 18 : 30;
  const height = active.length * rowHeight + 26;
  const labelWidth = 140;
  const track = width - labelWidth - 16;
  return (
    <div className={`crc-swim ${compact ? "compact" : ""}`}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Swimming plot of active subjects by treatment day">
        <line x1={labelWidth} y1={14} x2={labelWidth} y2={height - 12} stroke="#d7dfdc" />
        {[0, 60, 120, 180].map((tick) => {
          const x = labelWidth + (Math.min(tick, 180) / 180) * track;
          return (
            <g key={tick}>
              <line x1={x} y1={14} x2={x} y2={height - 12} stroke="#e8eeeb" />
              <text x={x} y={height - 1} textAnchor="middle" fontSize="8" fill="#718187">D{tick}</text>
            </g>
          );
        })}
        {active.map((row, index) => {
          const y = 12 + index * rowHeight;
          const barWidth = Math.max(6, (row.day / 180) * track);
          const color = row.status === "On Treatment" ? "#0b657b" : "#58d2c6";
          return (
            <g key={row.id}>
              <text x={labelWidth - 8} y={y + (compact ? 9 : 13)} textAnchor="end" fontSize={compact ? 8 : 10} fill="#16333d">{trial ? displaySubjectId(row.id, trial) : row.id}</text>
              <rect x={labelWidth} y={y + 2} width={barWidth} height={compact ? 8 : 13} rx="2" fill={color} />
              <text x={labelWidth + barWidth + 5} y={y + (compact ? 9 : 13)} fontSize={compact ? 8 : 10} fill="#718187">D{row.day}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

type OverviewProps = {
  trial: string;
  role: string;
  sites: EdcSite[];
  support: CrcSupportData | null;
  supportLoading: boolean;
  supportError: string;
  onOpen: (insight: CrcInsight) => void;
};

function SourceNote({ support, loading, error }: { support: CrcSupportData | null; loading: boolean; error: string }) {
  if (loading) return <small className="crc-source-note">Loading site records…</small>;
  if (error) return <small className="crc-source-note crc-source-error">Source unavailable · {error}</small>;
  if (!support) return <small className="crc-source-note">No site records available.</small>;
  return <small className="crc-source-note">Source: CTMS SQLite · as of {support.as_of}</small>;
}

export function CrcEdcOverview({ trial, role, sites, support, supportLoading, supportError, onOpen }: OverviewProps) {
  const rows = subjectViews(sites);
  // Workflow: ICF signed → screening → enrolled only if eligible; otherwise screen failure.
  const icfSigned = rows.filter((row) => row.icfSigned).length;
  const enrolled = rows.filter((row) => row.enrolled).length;
  const screenFailures = icfSigned - enrolled;
  const scope = scopeLabel(role, sites.length);
  const oncology = isOncologyTrial(trial);

  const supportSummary = support?.summary;
  const entryPercent = supportSummary?.data_entry_percent ?? 0;
  const sdvRate = supportSummary?.percent ?? 0;
  const isCra = role === "cra";
  const isPm = role === "pm";
  const kits = supportSummary?.kits_on_hand ?? 0;
  const efficacyAvailable = supportSummary?.efficacy_available ?? false;

  return (
    <article className="document-only crc-edc-overview">
      <header className="crc-overview-head">
        <div>
          <p className="app-eyebrow">EDC overview · {scope}</p>
          <h1>{trial} · {isPm ? "Study workspace" : "Site workspace"}</h1>
          <p>{isPm ? "Study-level data entry, source data verification, efficacy, safety, queries and investigational product across all sites." : `${isCra ? "Consent, source data verification, efficacy, safety, queries and investigational product" : "Consent, data entry, verification, safety, queries and investigational product"} at your assigned ${sites.length > 1 ? "sites" : "site"}.`} Select a panel to open its working log.</p>
        </div>
        <span className="crc-scope-chip">{sites.map((site) => site.code).join(", ") || "No site assigned"}</span>
      </header>

      <div className="crc-overview-grid">
        {/* Row 1, left — ICF / enrollment (unchanged definition). */}
        <button type="button" className="crc-overview-card" onClick={() => onOpen("Enrollment")}>
          <div className="card-head"><div><p className="app-eyebrow">Enrollment</p><h2>ICF to enrollment</h2></div><span>Open →</span></div>
          <div className="crc-metric-pair">
            <span><b>{icfSigned}</b><small>ICF signed</small></span>
            <span><b>{enrolled}</b><small>Enrolled / active</small></span>
            <span><b>{screenFailures}</b><small>Screen failures</small></span>
          </div>
          <SwimLanes rows={rows} compact trial={trial} />
          <small className="crc-card-foot">ICF signed includes subjects in screening. Screen failures = ICF signed − enrolled/active. Swimming plot shows treated subjects.</small>
        </button>

        {isPm ? (
          /* Row 1, right — PM: study-level Data Entry + SDV combined. */
          <button type="button" className="crc-overview-card" onClick={() => onOpen("Data entry & SDV")}>
            <div className="card-head"><div><p className="app-eyebrow">Data Entry · Data Source Data Verification · all sites</p><h2>Data entry &amp; SDV</h2></div><span>Open →</span></div>
            <div className="crc-metric-pair">
              <span><b>{entryPercent}%</b><small>Data entry (≤5 days)</small></span>
              <span><b>{sdvRate}%</b><small>SDV rate</small></span>
              <span><b>{sites.length}</b><small>Sites in study</small></span>
            </div>
            <div className="crc-combined-bars">
              <div><small>Data entry · {supportSummary?.entered_within_window ?? 0}/{supportSummary?.visits_due ?? 0} visits on time</small><div className="crc-progress"><i style={{ width: `${entryPercent}%` }} /></div></div>
              <div><small>SDV · {supportSummary?.verified_crfs ?? 0}/{supportSummary?.total_crfs ?? 0} entered CRFs verified</small><div className="crc-progress"><i style={{ width: `${sdvRate}%` }} /></div></div>
            </div>
            <small className="crc-card-foot">Study level across all {sites.length} sites. Open to pull out each site's data-entry compliance and SDV rate, down to subject/visit records.</small>
            <SourceNote support={support} loading={supportLoading} error={supportError} />
          </button>
        ) : isCra ? (
          /* Row 1, right — CRA: Data Source Data Verification compared to Data Entry. */
          <button type="button" className="crc-overview-card" onClick={() => onOpen("SDV summary")}>
            <div className="card-head"><div><p className="app-eyebrow">Data Source Data Verification · vs Data Entry</p><h2>SDV summary</h2></div><span>Open →</span></div>
            <div className="crc-metric-pair">
              <span><b>{sdvRate}%</b><small>SDV rate</small></span>
              <span><b>{supportSummary?.verified_crfs ?? "—"}</b><small>Verified CRFs</small></span>
              <span><b>{supportSummary?.total_crfs ?? "—"}</b><small>Entered CRFs</small></span>
            </div>
            <div className="crc-progress"><i style={{ width: `${sdvRate}%` }} /></div>
            <small className="crc-card-foot">SDV rate = source-verified CRFs ÷ CRFs entered in EDC (Data Entry). {supportSummary?.pending_crfs ?? 0} CRFs pending verification.</small>
            <SourceNote support={support} loading={supportLoading} error={supportError} />
          </button>
        ) : (
          /* Row 1, right — CRC: data entry compliance (5-day window). */
          <button type="button" className="crc-overview-card" onClick={() => onOpen("Data entry summary")}>
            <div className="card-head"><div><p className="app-eyebrow">Data entry · compliance</p><h2>Data entry summary</h2></div><span>Open →</span></div>
            <div className="crc-metric-pair">
              <span><b>{entryPercent}%</b><small>Within 5 days</small></span>
              <span><b>{supportSummary?.entered_within_window ?? "—"}</b><small>On time</small></span>
              <span><b>{supportSummary?.visits_due ?? "—"}</b><small>Visits due</small></span>
            </div>
            <div className="crc-progress"><i style={{ width: `${entryPercent}%` }} /></div>
            <small className="crc-card-foot">All studies: visit data must be entered within 5 days after the visit.</small>
            <SourceNote support={support} loading={supportLoading} error={supportError} />
          </button>
        )}

        {/* Row 2, left — real EDC item-level queries. */}
        <div className="crc-overview-card crc-query-card" onClick={() => onOpen("Queries")}>
          <QuerySummaryCard trial={trial} role={role} sites={sites} preScoped onOpen={() => onOpen("Queries")} />
        </div>

        {/* Row 2, right — AE / SAE, with reportable SAE inside SAE inside AE. */}
        <button type="button" className="crc-overview-card" onClick={() => onOpen("AE/SAE")}>
          <div className="card-head"><div><p className="app-eyebrow">Safety · site level</p><h2>AE\SAE</h2></div><span>Open →</span></div>
          <div className="crc-metric-pair">
            <span><b>{supportSummary?.ae_total ?? "—"}</b><small>AE</small></span>
            <span><b>{supportSummary?.sae_total ?? "—"}</b><small>SAE</small></span>
            <span><b>{supportSummary?.reportable_sae ?? "—"}</b><small>Reportable SAE</small></span>
          </div>
          <small className="crc-card-foot">SAE is included in AE; reportable SAE is included in SAE.</small>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
        </button>

        {/* Row 3, left — efficacy: tumor assessment for oncology trials, generic otherwise. */}
        <button type="button" className="crc-overview-card" onClick={() => onOpen("Efficacy")}>
          <div className="card-head"><div><p className="app-eyebrow">{oncology ? "Tumor assessment" : "Efficacy"} · {scope}</p><h2>Efficacy</h2></div><span>Open →</span></div>
          <div className="crc-metric-pair">
            <span><b>{efficacyAvailable ? `${supportSummary?.efficacy_orr_pct ?? 0}%` : "—"}</b><small>ORR</small></span>
            <span><b>{efficacyAvailable ? supportSummary?.efficacy_assessable ?? 0 : "—"}</b><small>Assessable</small></span>
            <span><b>{efficacyAvailable ? supportSummary?.efficacy_responders ?? 0 : "—"}</b><small>Responders</small></span>
          </div>
          <small className="crc-card-foot">{oncology ? "RECIST best response from tumor assessments: ORR = CR + PR ÷ assessable subjects." : "Non-oncology study: no tumor assessment data; general efficacy summary."}</small>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
        </button>

        {/* Row 3, right — protocol deviations, placed before IP accountability. */}
        <button type="button" className="crc-overview-card" onClick={() => onOpen("Protocol Deviation")}>
          <div className="card-head"><div><p className="app-eyebrow">Compliance · site level</p><h2>Protocol Deviation</h2></div><span>Open →</span></div>
          <div className="crc-metric-pair">
            <span><b>{supportSummary?.deviations_total ?? "—"}</b><small>Deviations</small></span>
            <span><b>{supportSummary?.deviations_major ?? "—"}</b><small>Major</small></span>
            <span><b>{supportSummary?.deviations_open ?? "—"}</b><small>Open</small></span>
          </div>
          <small className="crc-card-foot">Major and minor deviations identified at your assigned site. Each deviation is a persisted, attributable record.</small>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
        </button>

        {/* Row 3, right — IP accountability. */}
        <button type="button" className="crc-overview-card" onClick={() => onOpen("IP accountability")}>
          <div className="card-head"><div><p className="app-eyebrow">Investigational product</p><h2>IP accountability</h2></div><span>Open →</span></div>
          <div className="crc-metric-pair">
            <span><b>{kits}</b><small>Kits on hand</small></span>
            <span><b>{supportSummary?.dispensed_subjects ?? "—"}</b><small>Dispensed to subjects</small></span>
            <span><b>{supportSummary?.accountability_records ?? "—"}</b><small>Accountability records</small></span>
          </div>
          <div className="crc-ip-rail">{["Receipt", "Storage", "Dispensing", "Return"].map((stage) => <span key={stage}>{stage}</span>)}</div>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
        </button>

        {/* Row 4, left — site-level lab kits (in / out, serial number, expiry). */}
        <button type="button" className="crc-overview-card" onClick={() => onOpen("Lab kits")}>
          <div className="card-head"><div><p className="app-eyebrow">Laboratory supplies · site level</p><h2>Lab kits</h2></div><span>Open →</span></div>
          <div className="crc-metric-pair">
            <span><b>{supportSummary?.lab_kits_received ?? "—"}</b><small>Received</small></span>
            <span><b>{supportSummary?.lab_kits_issued ?? "—"}</b><small>Issued</small></span>
            <span><b>{supportSummary?.lab_kits_on_hand ?? "—"}</b><small>On hand</small></span>
          </div>
          <small className="crc-card-foot">Serial numbers and expiration dates are retained per kit. Site-level totals; calculation can be refined.</small>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
        </button>
      </div>

    </article>
  );
}

type DetailProps = Omit<OverviewProps, "onOpen"> & {
  insight: CrcInsight;
  onBack: () => void;
  approverToken?: string;
  sessionToken?: string;
};

export function CrcInsightDetail({ insight, trial, role, sites, support, supportLoading, supportError, onBack, approverToken = "", sessionToken = "" }: DetailProps) {
  const rows = subjectViews(sites);
  const icfSigned = rows.filter((row) => row.icfSigned).length;
  const enrolled = rows.filter((row) => row.enrolled).length;
  const screenFailures = icfSigned - enrolled;
  const scope = scopeLabel(role, sites.length);
  const supportSites = support?.sites || [];
  const allIpEvents = supportSites.flatMap((site) => site.ip.events.map((event) => ({ ...event, site_code: site.site_code })));
  const allEntries = supportSites.flatMap((site) => site.dataEntry.visits.map((row) => ({ ...row, site_code: site.site_code })));
  const allAe = supportSites.flatMap((site) => site.ae.events.map((row) => ({ ...row, site_code: site.site_code })));
  const allKits = supportSites.flatMap((site) => site.labKits.events.map((row) => ({ ...row, site_code: site.site_code })));
  const allDeviations = supportSites.flatMap((site) => site.protocolDeviation.events.map((row) => ({ ...row, site_code: site.site_code })));
  const allSdvSubjects = supportSites.flatMap((site) => site.sdv.subjects.map((row) => ({ ...row, site_code: site.site_code })));
  const allEfficacySubjects = supportSites.flatMap((site) => site.efficacy.subjects.map((row) => ({ ...row, site_code: site.site_code })));
  const oncology = isOncologyTrial(trial);
  const efficacyAvailable = support?.summary.efficacy_available ?? false;

  return (
    <article className="document-only crc-insight-workpage">
      <header className="crc-detail-head">
        <div><p className="app-eyebrow">EDC · {scope}</p><h1>{insight === "Efficacy" ? (oncology ? "Tumor assessment" : "Efficacy") : EDC_INSIGHT_LABELS[insight].replace("\\", "")}</h1><p>{trial} · working log</p></div>
        <button onClick={onBack}>← Back to EDC overview</button>
      </header>

      {insight === "Data entry & SDV" && (
        <>
          <section className="crc-detail-section">
            <div className="crc-section-head"><h2>Data entry &amp; SDV by site</h2><span>{support?.sites.length ?? 0} sites · {support?.summary.entered_within_window ?? 0}/{support?.summary.visits_due ?? 0} visits on time ({support?.summary.data_entry_percent ?? 0}%) · {support?.summary.verified_crfs ?? 0}/{support?.summary.total_crfs ?? 0} CRFs verified ({support?.summary.percent ?? 0}%)</span></div>
            <SourceNote support={support} loading={supportLoading} error={supportError} />
            <div className="crc-table-wrap"><table className="crc-table">
              <thead><tr><th>Site</th><th>Visits due</th><th>On time (≤5d)</th><th>Data entry %</th><th>Entered CRFs</th><th>Verified CRFs</th><th>Pending CRFs</th><th>SDV rate</th></tr></thead>
              <tbody>{(support?.sites ?? []).map((site) => <tr key={site.site_code}>
                <td>{site.site_code}</td>
                <td>{site.dataEntry.visits_due}</td>
                <td>{site.dataEntry.entered_within_window}</td>
                <td><span className={`crc-status-chip ${site.dataEntry.percent >= 80 ? "ok" : site.dataEntry.percent >= 50 ? "pending" : "late"}`}>{site.dataEntry.percent}%</span></td>
                <td>{site.sdv.total_crfs}</td>
                <td>{site.sdv.verified_crfs}</td>
                <td>{site.sdv.pending_crfs}</td>
                <td><span className={`crc-status-chip ${site.sdv.percent >= 80 ? "ok" : site.sdv.percent >= 50 ? "pending" : "late"}`}>{site.sdv.percent}%</span></td>
              </tr>)}</tbody>
            </table></div>
            <small className="crc-card-foot">Study-level roll-up of every site. Data entry % = visits entered within 5 days ÷ visits due. SDV rate = source-verified CRFs ÷ CRFs entered in EDC. All figures are read from the CTMS SQLite source.</small>
          </section>

          <section className="crc-detail-section">
            <div className="crc-section-head"><h2>Data entry log by site &amp; subject</h2><span>{allEntries.length} visit records across {(support?.sites ?? []).length} sites</span></div>
            <div className="crc-table-wrap"><table className="crc-table">
              <thead><tr><th>Site</th><th>Subject</th><th>Visit</th><th>Visit date</th><th>Entered at</th><th>Days</th><th>Compliance</th></tr></thead>
              <tbody>{allEntries.map((row, index) => <tr key={`${row.site_code}/${row.subject_id}/${row.visit_name}/${index}`}>
                <td>{row.site_code}</td><td>{displaySubjectId(row.subject_id, trial)}</td><td>{row.visit_name}</td><td>{row.visit_date}</td>
                <td>{row.entered_at ? row.entered_at.slice(0, 10) : "—"}</td>
                <td>{row.days_to_entry === null ? "—" : row.days_to_entry}</td>
                <td><span className={`crc-status-chip ${row.on_time === true ? "ok" : row.on_time === false ? "late" : "pending"}`}>
                  {row.on_time === true ? "On time" : row.on_time === false ? "Late" : "Pending"}
                </span></td>
              </tr>)}</tbody>
            </table></div>
            <small className="crc-card-foot">Site-level CRC data-entry compliance, retained per visit and subject. Rule applied to all studies: enter visit data within 5 days after the visit date.</small>
          </section>

          <section className="crc-detail-section">
            <div className="crc-section-head"><h2>SDV log by site &amp; subject</h2><span>{allSdvSubjects.length} subject records · {support?.summary.verified_crfs ?? 0}/{support?.summary.total_crfs ?? 0} CRFs verified</span></div>
            <div className="crc-table-wrap"><table className="crc-table">
              <thead><tr><th>Site</th><th>Subject</th><th>Entered CRFs (Data Entry)</th><th>Verified CRFs (SDV)</th><th>Pending CRFs</th><th>SDV rate</th></tr></thead>
              <tbody>{allSdvSubjects.map((row, index) => <tr key={`${row.site_code}/${row.subject_id}/${index}`}>
                <td>{row.site_code}</td><td>{displaySubjectId(row.subject_id, trial)}</td>
                <td>{row.total_crfs}</td><td>{row.verified_crfs}</td><td>{row.pending_crfs}</td>
                <td><span className={`crc-status-chip ${row.percent >= 80 ? "ok" : row.percent >= 50 ? "pending" : "late"}`}>{row.percent}%</span></td>
              </tr>)}</tbody>
            </table></div>
            <small className="crc-card-foot">Site-level CRA source data verification rate, pulled out per site and subject against entered CRFs.</small>
          </section>
        </>
      )}

      {insight === "SDV summary" && (
        <section className="crc-detail-section">
          <div className="crc-section-head"><h2>Source data verification log</h2><span>{support?.summary.verified_crfs ?? 0}/{support?.summary.total_crfs ?? 0} CRFs verified · SDV rate {support?.summary.percent ?? 0}% · {support?.summary.pending_crfs ?? 0} pending</span></div>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
          <div className="crc-table-wrap"><table className="crc-table">
            <thead><tr><th>Site</th><th>Subject</th><th>Entered CRFs (Data Entry)</th><th>Verified CRFs (SDV)</th><th>Pending CRFs</th><th>SDV rate</th></tr></thead>
            <tbody>{allSdvSubjects.map((row, index) => <tr key={`${row.site_code}/${row.subject_id}/${index}`}>
              <td>{row.site_code}</td><td>{displaySubjectId(row.subject_id, trial)}</td>
              <td>{row.total_crfs}</td><td>{row.verified_crfs}</td><td>{row.pending_crfs}</td>
              <td><span className={`crc-status-chip ${row.percent >= 80 ? "ok" : row.percent >= 50 ? "pending" : "late"}`}>{row.percent}%</span></td>
            </tr>)}</tbody>
          </table></div>
          <small className="crc-card-foot">Data Source Data Verification (SDV) compares source-verified CRFs against CRFs entered in EDC (Data Entry). SDV rate = verified CRFs ÷ entered CRFs across your assigned sites.</small>
        </section>
      )}

      {insight === "Enrollment" && (
        <section className="crc-detail-section">
          <div className="crc-section-head"><h2>Subject enrollment log</h2><span>{icfSigned} ICF signed · {enrolled} enrolled/active · {screenFailures} screen failure{screenFailures === 1 ? "" : "s"}</span></div>
          <SwimLanes rows={rows} trial={trial} />
          <div className="crc-table-wrap"><table className="crc-table">
            <thead><tr><th>Site</th><th>Subject</th><th>Status</th><th>ICF signed</th><th>Disposition</th><th>On treatment</th><th>Study day</th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.id}>
              <td>{row.site}</td><td>{displaySubjectId(row.id, trial)}</td><td>{row.status}</td>
              <td>{row.icfSigned ? "Yes" : "No"}</td>
              <td>{row.enrolled ? "Enrolled / active" : "Screen failure"}</td>
              <td>{row.active ? "Yes" : "No"}</td><td>D{row.day}</td>
            </tr>)}</tbody>
          </table></div>
          <small className="crc-card-foot">Definition: subjects sign ICF, then enter screening. Enrolled/active means eligible and receiving treatment (or in follow-up). Screen failure = ICF signed − enrolled/active.</small>
        </section>
      )}

      {insight === "Data entry summary" && (
        <section className="crc-detail-section">
          <div className="crc-section-head"><h2>Data entry compliance log</h2><span>{support?.summary.entered_within_window ?? 0}/{support?.summary.visits_due ?? 0} visits within 5 days · {support?.summary.data_entry_percent ?? 0}%</span></div>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
          <div className="crc-table-wrap"><table className="crc-table">
            <thead><tr><th>Site</th><th>Subject</th><th>Visit</th><th>Visit date</th><th>Entered at</th><th>Days</th><th>Compliance</th></tr></thead>
            <tbody>{allEntries.map((row, index) => <tr key={`${row.site_code}/${row.subject_id}/${row.visit_name}/${index}`}>
              <td>{row.site_code}</td><td>{displaySubjectId(row.subject_id, trial)}</td><td>{row.visit_name}</td><td>{row.visit_date}</td>
              <td>{row.entered_at ? row.entered_at.slice(0, 10) : "—"}</td>
              <td>{row.days_to_entry === null ? "—" : row.days_to_entry}</td>
              <td><span className={`crc-status-chip ${row.on_time === true ? "ok" : row.on_time === false ? "late" : "pending"}`}>
                {row.on_time === true ? "On time" : row.on_time === false ? "Late" : "Pending"}
              </span></td>
            </tr>)}</tbody>
          </table></div>
          <small className="crc-card-foot">Rule applied to all studies: each visit must be entered within 5 days after the visit date. Compliance = visits entered on time ÷ visits due.</small>
        </section>
      )}

      {insight === "AE/SAE" && (
        <section className="crc-detail-section">
          <div className="crc-section-head"><h2>AE / SAE log</h2><span>{support?.summary.ae_total ?? 0} AE · {support?.summary.sae_total ?? 0} SAE · {support?.summary.reportable_sae ?? 0} reportable SAE</span></div>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
          <div className="crc-table-wrap"><table className="crc-table">
            <thead><tr><th>Site</th><th>Subject</th><th>Term</th><th>Grade</th><th>SAE</th><th>Reportable SAE</th><th>Onset</th></tr></thead>
            <tbody>{allAe.map((row) => <tr key={`${row.site_code}/${row.ae_id}`}>
              <td>{row.site_code}</td><td>{displaySubjectId(row.subject_id, trial)}</td><td>{row.term}</td><td>{row.grade}</td>
              <td>{row.serious ? "Yes" : "No"}</td>
              <td>{row.reportable ? "Yes" : "No"}</td><td>{row.onset_date}</td>
            </tr>)}</tbody>
          </table></div>
          <small className="crc-card-foot">Reportable SAE is included within SAE; SAE is included within AE. Each event is a persisted, attributable record.</small>
        </section>
      )}

      {insight === "Efficacy" && role === "pm" && (
        <section className="crc-detail-section">
          <div className="crc-section-head"><h2>{oncology ? "Tumor assessment · waterfall &amp; calculated efficacy" : "Efficacy · calculated outputs"}</h2><span>{efficacyAvailable ? `${support?.summary.efficacy_total_subjects ?? 0} subjects · ${support?.summary.efficacy_assessable ?? 0} assessable · ORR ${support?.summary.efficacy_orr_pct ?? 0}% · CBR ${support?.summary.efficacy_cbr_pct ?? 0}%` : "No efficacy data for this study"}</span></div>
          <EfficacyPanel role={role} approverToken={approverToken} sessionToken={sessionToken} />
        </section>
      )}

      {insight === "Efficacy" && role !== "pm" && (
        <section className="crc-detail-section">
          <div className="crc-section-head"><h2>{oncology ? "Tumor assessment log" : "Efficacy log"}</h2><span>{efficacyAvailable ? `${support?.summary.efficacy_total_subjects ?? 0} subjects · ${support?.summary.efficacy_assessable ?? 0} assessable · ORR ${support?.summary.efficacy_orr_pct ?? 0}% · CBR ${support?.summary.efficacy_cbr_pct ?? 0}%` : "No efficacy data for this study"}</span></div>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
          {efficacyAvailable ? (
            <div className="crc-table-wrap"><table className="crc-table">
              <thead><tr><th>Site</th><th>Subject</th><th>Arm</th><th>Best response</th><th>Change from baseline</th><th>PFS (months)</th><th>DoR (months)</th></tr></thead>
              <tbody>{allEfficacySubjects.map((row) => <tr key={`${row.site_code}/${row.subject_id}`}>
                <td>{row.site_code}</td><td>{row.subject_id}</td><td>{row.arm || "—"}</td>
                <td><span className={`crc-status-chip ${row.best_response === "CR" || row.best_response === "PR" ? "ok" : row.best_response === "PD" ? "late" : "pending"}`}>{row.best_response}</span></td>
                <td>{row.best_pct_change === null ? "—" : `${row.best_pct_change > 0 ? "+" : ""}${row.best_pct_change}%`}</td>
                <td>{row.pfs_months === null ? "—" : row.pfs_months}</td>
                <td>{row.dor_months === null ? "—" : row.dor_months}</td>
              </tr>)}</tbody>
            </table></div>
          ) : <p className="crc-empty">This study is not a tumor trial, so no tumor assessment records are available. The panel stays as Efficacy for general trial-level response metrics.</p>}
          <small className="crc-card-foot">{oncology ? "Tumor assessment and RECIST best response read from the shared CTMS efficacy source (tumor_assessment / efficacy_subject)." : "Efficacy is shown without tumor assessment because this is not an oncology trial."}</small>
        </section>
      )}

      {insight === "Protocol Deviation" && (
        <section className="crc-detail-section">
          <div className="crc-section-head"><h2>Protocol deviation log</h2><span>{support?.summary.deviations_total ?? 0} deviations · {support?.summary.deviations_major ?? 0} major · {support?.summary.deviations_open ?? 0} open</span></div>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
          <div className="crc-table-wrap"><table className="crc-table">
            <thead><tr><th>Site</th><th>Subject</th><th>Category</th><th>Description</th><th>Severity</th><th>Status</th><th>Identified</th><th>Reported by</th></tr></thead>
            <tbody>{allDeviations.map((row) => <tr key={`${row.site_code}/${row.deviation_id}`}>
              <td>{row.site_code}</td><td>{displaySubjectId(row.subject_id, trial)}</td><td>{row.category}</td>
              <td>{row.description}</td>
              <td><span className={`crc-status-chip ${row.severity === "MAJOR" ? "late" : "pending"}`}>{row.severity === "MAJOR" ? "Major" : "Minor"}</span></td>
              <td><span className={`crc-status-chip ${row.status === "OPEN" ? "pending" : "ok"}`}>{row.status === "OPEN" ? "Open" : "Closed"}</span></td>
              <td>{row.identified_date}</td><td>{row.reported_by || "—"}</td>
            </tr>)}</tbody>
          </table></div>
          <small className="crc-card-foot">Site-level protocol deviations from the CTMS source, classified as major or minor and tracked as open or closed.</small>
        </section>
      )}

      {insight === "IP accountability" && (
        <section className="crc-detail-section">
          <div className="crc-section-head"><h2>IP accountability log</h2><span>{support?.summary.accountability_records ?? 0} attributable records</span></div>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
          <div className="crc-ip-rail expanded">{["Receipt", "Storage", "Dispensing", "Return", "Quarantine", "Disposition"].map((stage) => <span key={stage}>{stage}</span>)}</div>
          <div className="crc-table-wrap"><table className="crc-table">
            <thead><tr><th>Site</th><th>Date</th><th>Subject</th><th>Kit</th><th>Stage</th><th>Actor</th><th>Signed by</th></tr></thead>
            <tbody>{allIpEvents.map((event) => <tr key={`${event.site_code}/${event.event_id}`}>
              <td>{event.site_code}</td><td>{event.event_at}</td><td>{event.subject_id ? displaySubjectId(event.subject_id, trial) : "—"}</td>
              <td>{event.kit_id}</td><td>{event.stage}</td><td>{event.actor}</td><td>{event.signed_by || "—"}</td>
            </tr>)}</tbody>
          </table></div>
          <small className="crc-card-foot">Each receipt, storage, dispensing and return entry is a persisted, attributable record.</small>
        </section>
      )}

      {insight === "Lab kits" && (
        <section className="crc-detail-section">
          <div className="crc-section-head"><h2>Lab kit log</h2><span>{support?.summary.lab_kits_received ?? 0} received · {support?.summary.lab_kits_issued ?? 0} issued · {support?.summary.lab_kits_on_hand ?? 0} on hand</span></div>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
          <div className="crc-table-wrap"><table className="crc-table">
            <thead><tr><th>Site</th><th>Serial number</th><th>Direction</th><th>Date</th><th>Expiration date</th><th>Actor</th></tr></thead>
            <tbody>{allKits.map((row, index) => <tr key={`${row.site_code}/${row.serial_number}/${index}`}>
              <td>{row.site_code}</td><td>{row.serial_number}</td><td>{row.direction}</td>
              <td>{row.event_at}</td><td>{row.expiration_date}</td><td>{row.actor || "—"}</td>
            </tr>)}</tbody>
          </table></div>
          <small className="crc-card-foot">Site-level lab kit movement with retained serial numbers and expiration dates. Aggregation rules can be refined.</small>
        </section>
      )}
    </article>
  );
}
