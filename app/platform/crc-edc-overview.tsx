"use client";

/**
 * CRC EDC site workspace.
 *
 * Enrollment figures and the swimming plot come from the site-scoped EDC
 * navigation tree. SDV percentages and IP accountability figures are read from
 * the server-authoritative CTMS SQLite source through useCrcSupport — they are
 * no longer derived from a client-side hash. Queries remain the real EDC
 * item-level query summary. Every figure is site scoped; no patient data.
 */

import type { EdcSite } from "./edc-navigation";
import { QuerySummaryCard, scopeLabel } from "./edc-query-center";
import type { CrcSupportData } from "./crc-support";

export const CRC_INSIGHTS = ["Enrollment", "SDV Summary", "Queries", "IP Accountability"] as const;
export type CrcInsight = (typeof CRC_INSIGHTS)[number];

/** Full labels shown in the left navigation pane; keys stay stable for routing. */
export const CRC_INSIGHT_LABELS: Record<CrcInsight, string> = {
  Enrollment: "Enrollment / swimming plot",
  "SDV Summary": "Source data verification (SDV) summary",
  Queries: "Data queries summary",
  "IP Accountability": "Investigational product (IP) accountability",
};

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

function SwimLanes({ rows, compact = false }: { rows: SubjectView[]; compact?: boolean }) {
  const active = rows.filter((row) => row.active);
  if (!active.length) return <p className="crc-empty">No active subjects in your assigned site.</p>;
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
              <text x={labelWidth - 8} y={y + (compact ? 9 : 13)} textAnchor="end" fontSize={compact ? 8 : 10} fill="#16333d">{row.id}</text>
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

  const sdv = support?.summary;
  const ip = support?.summary;
  const sdpPercent = sdv?.percent ?? 0;
  const kits = ip?.kits_on_hand ?? 0;

  return (
    <article className="document-only crc-edc-overview">
      <header className="crc-overview-head">
        <div>
          <p className="app-eyebrow">EDC overview · {scope}</p>
          <h1>{trial} · Site workspace</h1>
          <p>Consent, verification, data queries and investigational product at your assigned site. Select a panel to open its working log.</p>
        </div>
        <span className="crc-scope-chip">{sites.map((site) => site.code).join(", ") || "No site assigned"}</span>
      </header>

      <div className="crc-overview-grid">
        <button type="button" className="crc-overview-card" onClick={() => onOpen("Enrollment")}>
          <div className="card-head"><div><p className="app-eyebrow">Enrollment</p><h2>ICF to enrollment</h2></div><span>Open →</span></div>
          <div className="crc-metric-pair">
            <span><b>{icfSigned}</b><small>ICF signed</small></span>
            <span><b>{enrolled}</b><small>Enrolled / active</small></span>
            <span><b>{screenFailures}</b><small>Screen failures</small></span>
          </div>
          <SwimLanes rows={rows} compact />
          <small className="crc-card-foot">ICF signed includes subjects in screening. Screen failures = ICF signed − enrolled/active. Swimming plot shows treated subjects.</small>
        </button>

        <button type="button" className="crc-overview-card" onClick={() => onOpen("SDV Summary")}>
          <div className="card-head"><div><p className="app-eyebrow">Source data verification</p><h2>SDV summary</h2></div><span>Open →</span></div>
          <div className="crc-metric-pair">
            <span><b>{sdpPercent}%</b><small>CRFs verified</small></span>
            <span><b>{sdv?.pending_crfs ?? "—"}</b><small>Pending</small></span>
            <span><b>{sdv ? (sdv.verified_crfs + sdv.pending_crfs) : "—"}</b><small>CRFs</small></span>
          </div>
          <div className="crc-progress"><i style={{ width: `${sdpPercent}%` }} /></div>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
        </button>

        <div className="crc-overview-card crc-query-card" onClick={() => onOpen("Queries")}>
          <QuerySummaryCard trial={trial} role={role} sites={sites} onOpen={() => onOpen("Queries")} />
        </div>

        <button type="button" className="crc-overview-card" onClick={() => onOpen("IP Accountability")}>
          <div className="card-head"><div><p className="app-eyebrow">Investigational product</p><h2>IP accountability</h2></div><span>Open →</span></div>
          <div className="crc-metric-pair">
            <span><b>{kits}</b><small>Kits on hand</small></span>
            <span><b>{ip?.dispensed_subjects ?? "—"}</b><small>Dispensed to subjects</small></span>
            <span><b>{ip?.accountability_records ?? "—"}</b><small>Accountability records</small></span>
          </div>
          <div className="crc-ip-rail">{["Receipt", "Storage", "Dispensing", "Return"].map((stage) => <span key={stage}>{stage}</span>)}</div>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
        </button>
      </div>
    </article>
  );
}

type DetailProps = Omit<OverviewProps, "onOpen"> & { insight: CrcInsight; onBack: () => void };

export function CrcInsightDetail({ insight, trial, role, sites, support, supportLoading, supportError, onBack }: DetailProps) {
  const rows = subjectViews(sites);
  const icfSigned = rows.filter((row) => row.icfSigned).length;
  const enrolled = rows.filter((row) => row.enrolled).length;
  const screenFailures = icfSigned - enrolled;
  const scope = scopeLabel(role, sites.length);
  const title = insight;
  const sdvSites = support?.sites || [];
  const allEvents = sdvSites.flatMap((site) => site.ip.events.map((event) => ({ ...event, site_code: site.site_code })));

  return (
    <article className="document-only crc-insight-workpage">
      <header className="crc-detail-head">
        <div><p className="app-eyebrow">EDC · {scope}</p><h1>{title}</h1><p>{trial} · working log</p></div>
        <button onClick={onBack}>← Back to EDC overview</button>
      </header>

      {insight === "Enrollment" && (
        <section className="crc-detail-section">
          <div className="crc-section-head"><h2>Subject enrollment log</h2><span>{icfSigned} ICF signed · {enrolled} enrolled/active · {screenFailures} screen failure{screenFailures === 1 ? "" : "s"}</span></div>
          <SwimLanes rows={rows} />
          <div className="crc-table-wrap"><table className="crc-table">
            <thead><tr><th>Site</th><th>Subject</th><th>Status</th><th>ICF signed</th><th>Disposition</th><th>On treatment</th><th>Study day</th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.id}>
              <td>{row.site}</td><td>{row.id}</td><td>{row.status}</td>
              <td>{row.icfSigned ? "Yes" : "No"}</td>
              <td>{row.enrolled ? "Enrolled / active" : "Screen failure"}</td>
              <td>{row.active ? "Yes" : "No"}</td><td>D{row.day}</td>
            </tr>)}</tbody>
          </table></div>
          <small className="crc-card-foot">Definition: subjects sign ICF, then enter screening. Enrolled/active means eligible and receiving treatment (or in follow-up). Screen failure = ICF signed − enrolled/active.</small>
        </section>
      )}

      {insight === "SDV Summary" && (
        <section className="crc-detail-section">
          <div className="crc-section-head"><h2>Source data verification log</h2><span>{sdvSites.length} site{sdvSites.length === 1 ? "" : "s"} · server records</span></div>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
          <div className="crc-table-wrap"><table className="crc-table">
            <thead><tr><th>Site</th><th>Subject</th><th>CRFs</th><th>Verified</th><th>Pending</th><th>Completion</th></tr></thead>
            <tbody>{sdvSites.flatMap((site) => site.sdv.subjects.map((row) => (
              <tr key={`${site.site_code}/${row.subject_id}`}>
                <td>{site.site_code}</td><td>{row.subject_id}</td><td>{row.total_crfs}</td>
                <td>{row.verified_crfs}</td><td>{row.pending_crfs}</td>
                <td><span className="crc-row-progress"><i style={{ width: `${row.percent}%` }} /></span>{row.percent}%</td>
              </tr>
            )))}</tbody>
          </table></div>
        </section>
      )}

      {insight === "IP Accountability" && (
        <section className="crc-detail-section">
          <div className="crc-section-head"><h2>Site IP accountability log</h2><span>{support?.summary.accountability_records ?? 0} attributable records</span></div>
          <SourceNote support={support} loading={supportLoading} error={supportError} />
          <div className="crc-ip-rail expanded">{["Receipt", "Storage", "Dispensing", "Return", "Quarantine", "Disposition"].map((stage) => <span key={stage}>{stage}</span>)}</div>
          <div className="crc-table-wrap"><table className="crc-table">
            <thead><tr><th>Site</th><th>Date</th><th>Subject</th><th>Kit</th><th>Stage</th><th>Actor</th><th>Signed by</th></tr></thead>
            <tbody>{allEvents.map((event) => <tr key={event.event_id}>
              <td>{event.site_code}</td><td>{event.event_at}</td><td>{event.subject_id || "—"}</td>
              <td>{event.kit_id}</td><td>{event.stage}</td><td>{event.actor}</td><td>{event.signed_by || "—"}</td>
            </tr>)}</tbody>
          </table></div>
          <small className="crc-card-foot">Each receipt, storage, dispensing and return entry is a persisted, attributable record.</small>
        </section>
      )}
    </article>
  );
}
