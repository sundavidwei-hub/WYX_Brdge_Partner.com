"use client";

import { useEffect, useMemo, useState } from "react";
import { recordActivity } from "./activity-log";

/**
 * Oncology Efficacy visualization module (Swimming + Waterfall plots).
 * All data is read-only and sourced from the CTMS efficacy API; EDC remains
 * the source of truth. No patient identifiers are rendered — subjects are
 * shown with pseudo-anonymized IDs from the API.
 */

type ResponseCategory = "CR" | "PR" | "SD" | "PD" | "NE";
type Subject = {
  subject_id: string;
  site_name: string;
  site_id: string;
  cra_id: string | null;
  arm: string | null;
  best_response: ResponseCategory;
  response_type_color?: string;
  bar_color?: string;
  pct_change?: number | null;
  best_pct_change: number | null;
  dor_months: number | null;
  pfs_months: number | null;
  os_months: number | null;
  duration_on_treatment_months: number;
  bar_start_months?: number;
  bar_end_months?: number;
  endpoint_marker?: string;
  on_treatment_at_cutoff: boolean;
  unconfirmed_response: boolean;
  baseline_sod_mm: number | null;
  best_post_baseline_sod_mm: number | null;
  assessment_history: {
    visit: string;
    assessment_date: string;
    response: ResponseCategory;
    sod_mm: number | null;
    sod_baseline_mm: number | null;
    pct_change: number | null;
  }[];
};
type Summary = {
  total_subjects?: number;
  assessable?: number;
  not_evaluable?: number;
  cr_count?: number;
  pr_count?: number;
  sd_count?: number;
  pd_count?: number;
  orr_pct?: number;
  orr_ci_95?: [number, number];
  cbr_pct?: number;
  median_dor_months?: number | null;
  median_pfs_months?: number | null;
  median_os_months?: number | null;
  median_follow_up_months?: number | null;
};
type EfficacyData = {
  trial_id: string;
  data_cutoff: string;
  summary: Summary;
  subjects: Subject[];
};

const RESPONSE_COLORS: Record<ResponseCategory, string> = {
  CR: "#1B4F72",
  PR: "#4A90D9",
  SD: "#B0BEC5",
  PD: "#C0392B",
  NE: "#FFFFFF",
};
const RESPONSE_LABEL: Record<ResponseCategory, string> = {
  CR: "Complete Response",
  PR: "Partial Response",
  SD: "Stable Disease",
  PD: "Progressive Disease",
  NE: "Not Evaluable",
};

type Props = {
  role: string;
  approverToken: string;
  sessionToken: string;
};

export default function EfficacyPanel({ role, approverToken, sessionToken }: Props) {
  const [plot, setPlot] = useState<"swimming" | "waterfall">("waterfall");
  const [trials, setTrials] = useState<{ trial_id: string; name: string }[]>([]);
  const [trialId, setTrialId] = useState("");
  const [token, setToken] = useState("");
  const [data, setData] = useState<EfficacyData | null>(null);
  const [rawData, setRawData] = useState<EfficacyData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [siteFilter, setSiteFilter] = useState("");
  const [craFilter, setCraFilter] = useState("");
  const [armFilter, setArmFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [includeUnassessable, setIncludeUnassessable] = useState(false);
  const [hideNonResponders, setHideNonResponders] = useState(false);
  const [selected, setSelected] = useState<Subject | null>(null);
  const [hover, setHover] = useState<{ subject: Subject; x: number; y: number } | null>(null);

  const canExport = role === "admin" || role === "pm";

  useEffect(() => {
    let cancelled = false;
    const prepare = async () => {
      setError("");
      try {
        const body = approverToken
          ? { approverToken }
          : sessionToken
            ? { sessionToken }
            : { demo: true };
        const exchange = await fetch("/api/v1/ctms/auth/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          cache: "no-store",
        });
        if (!exchange.ok) throw new Error("Efficacy access could not be authorized.");
        const grant = (await exchange.json()) as { accessToken: string; trialIds: string[] };
        if (cancelled) return;
        setToken(grant.accessToken);
        const trialResponse = await fetch("/api/v1/ctms/trials", {
          headers: { Authorization: `Bearer ${grant.accessToken}` },
          cache: "no-store",
        });
        if (!trialResponse.ok) throw new Error("Trial list could not be loaded.");
        const list = (await trialResponse.json()) as { trial_id: string; name: string }[];
        if (cancelled) return;
        setTrials(list);
        const preferred = list.find((item) => /oncolog/i.test(item.name)) || list[0];
        setTrialId((current) => current || preferred?.trial_id || "");
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Efficacy access could not be prepared.");
      }
    };
    void prepare();
    return () => { cancelled = true; };
  }, [approverToken, sessionToken]);

  const load = async () => {
    if (!token || !trialId) return;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ trial_id: trialId });
      if (siteFilter) params.set("site_id", siteFilter);
      if (craFilter) params.set("cra_id", craFilter);
      if (armFilter) params.set("arm", armFilter);
      if (startDate) params.set("start_date", startDate);
      if (endDate) params.set("end_date", endDate);
      params.set("include_unassessable", String(includeUnassessable));
      params.set("include_not_evaluable", String(includeUnassessable));
      const endpoint = plot === "swimming" ? "swimming-plot" : "waterfall-plot";
      const response = await fetch(
        `/api/v1/ctms/trials/${encodeURIComponent(trialId)}/efficacy/${endpoint}?${params.toString()}`,
        { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" },
      );
      if (!response.ok) {
        const detail = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(detail.error || `Efficacy request failed (${response.status}).`);
      }
      const payload = (await response.json()) as EfficacyData;
      setRawData(payload);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Efficacy data could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [token, trialId, plot, siteFilter, craFilter, armFilter, startDate, endDate, includeUnassessable]);

  useEffect(() => {
    if (!rawData) { setData(null); return; }
    setData({
      ...rawData,
      subjects: hideNonResponders
        ? rawData.subjects.filter((s) => s.best_response === "CR" || s.best_response === "PR")
        : rawData.subjects,
    });
  }, [rawData, hideNonResponders]);

  const siteOptions = useMemo(() => {
    const map = new Map<string, string>();
    rawData?.subjects.forEach((s) => map.set(s.site_id, s.site_name));
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [rawData]);
  const craOptions = useMemo(() => {
    const set = new Set<string>();
    rawData?.subjects.forEach((s) => { if (s.cra_id) set.add(s.cra_id); });
    return [...set].sort();
  }, [rawData]);
  const armOptions = useMemo(() => {
    const set = new Set<string>();
    rawData?.subjects.forEach((s) => { if (s.arm) set.add(s.arm); });
    return [...set].sort();
  }, [rawData]);

  const exportCsv = () => {
    if (!data) return;
    const rows = [
      ["Subject ID", "Site", "CRA", "Arm", "Best Response", "% Change SOD", "DOR (mo)", "PFS (mo)", "OS (mo)", "Data as of"],
      ...data.subjects.map((s) => [
        s.subject_id, s.site_name, s.cra_id || "", s.arm || "", s.best_response,
        String(s.best_pct_change ?? ""), String(s.dor_months ?? ""), String(s.pfs_months ?? ""),
        String(s.os_months ?? ""), data.data_cutoff,
      ]),
    ];
    const csv = rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `wyx-efficacy-${plot}-${data.trial_id}-${data.data_cutoff}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    recordActivity({
      database: "CTMS",
      action: `Exported efficacy ${plot}`,
      detail: `${data.subjects.length} subjects · trial ${data.trial_id} · cutoff ${data.data_cutoff}`,
    });
  };

  const summary = data?.summary || {};
  const fmt = (value: number | null | undefined, suffix = "") =>
    value === null || value === undefined ? "—" : `${value}${suffix}`;

  return (
    <article className="activity-card efficacy-panel">
      <div className="card-head">
        <div>
          <p className="app-eyebrow">Oncology efficacy · read-only · EDC source of truth</p>
          <h2>Efficacy Output</h2>
          <p>Swimming and waterfall plots derived from tumor assessments. All time-to-event values are censored at the data cutoff. Subject IDs are pseudo-anonymized; no patient data is rendered.</p>
        </div>
        <span>{data ? `Cutoff ${data.data_cutoff}` : "Loading…"}</span>
      </div>

      <div className="efficacy-controls">
        <label>Plot<select value={plot} onChange={(event) => setPlot(event.target.value as "swimming" | "waterfall")}><option value="waterfall">Waterfall Plot</option><option value="swimming">Swimming Plot</option></select></label>
        <label>Trial<select value={trialId} onChange={(event) => { setTrialId(event.target.value); setSiteFilter(""); setCraFilter(""); setArmFilter(""); }}>{trials.map((item) => <option key={item.trial_id} value={item.trial_id}>{item.name} · {item.trial_id}</option>)}</select></label>
        <label>Site<select value={siteFilter} onChange={(event) => setSiteFilter(event.target.value)}><option value="">All assigned sites</option>{siteOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label>CRA<select value={craFilter} onChange={(event) => setCraFilter(event.target.value)}><option value="">All CRAs</option>{craOptions.map((id) => <option key={id} value={id}>{id}</option>)}</select></label>
        <label>Arm<select value={armFilter} onChange={(event) => setArmFilter(event.target.value)}><option value="">All arms</option>{armOptions.map((id) => <option key={id} value={id}>{id}</option>)}</select></label>
        <label>Enrolled from<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
        <label>Enrolled to<input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label>
        <label className="efficacy-check"><input type="checkbox" checked={includeUnassessable} onChange={(event) => setIncludeUnassessable(event.target.checked)} /> Include not evaluable</label>
        <label className="efficacy-check"><input type="checkbox" checked={hideNonResponders} onChange={(event) => setHideNonResponders(event.target.checked)} /> Responders only</label>
        <button onClick={() => void load()} disabled={loading}>{loading ? "Loading…" : "Refresh"}</button>
        {canExport && <button onClick={exportCsv} disabled={!data}>Export CSV</button>}
      </div>

      {error && <p className="efficacy-error">{error}</p>}

      {data && (
        <>
          <div className="efficacy-kpi">
            <div><b>EFFICACY SUMMARY</b><small>{data.trial_id} · Data cutoff {data.data_cutoff}</small></div>
            <div><strong>{summary.total_subjects ?? 0}</strong><span>Total N</span><small>{summary.assessable ?? 0} assessable</small></div>
            <div><strong>{fmt(summary.orr_pct, "%")}</strong><span>ORR</span><small>{summary.orr_ci_95 ? `[${summary.orr_ci_95[0]}–${summary.orr_ci_95[1]}]` : "95% CI —"}</small></div>
            <div><strong>{fmt(summary.cbr_pct, "%")}</strong><span>CBR</span><small>CR + PR + SD</small></div>
            <div><strong>{fmt(summary.median_dor_months, " mo")}</strong><span>Median DOR</span><small>PR + CR</small></div>
            <div><strong>{fmt(summary.median_os_months, " mo")}</strong><span>Median OS</span><small>all subjects</small></div>
            <div><strong>{fmt(summary.median_follow_up_months, " mo")}</strong><span>Median follow-up</span><small>censored at cutoff</small></div>
          </div>

          <div className="efficacy-legend">
            {(["CR", "PR", "SD", "PD", "NE"] as ResponseCategory[]).map((response) => (
              <span key={response}><i style={{ background: RESPONSE_COLORS[response] }} />{response} · {RESPONSE_LABEL[response]}</span>
            ))}
          </div>

          {plot === "waterfall"
            ? <WaterfallPlot subjects={data.subjects} onSelect={setSelected} onHover={setHover} />
            : <SwimmingPlot subjects={data.subjects} onSelect={setSelected} onHover={setHover} />}

          <p className="efficacy-footnote">
            RECIST v1.1 thresholds: PR ≤ −30%, PD ≥ +20% (≥5 mm absolute increase or new lesion). ORR = (CR + PR) / assessable N.
            {plot === "waterfall" ? " Bars sorted by best percent change from baseline SOD." : " Bar length = duration on treatment; end marker = status at cutoff."}
          </p>
        </>
      )}

      {hover && !selected && (
        <div className="efficacy-tooltip" style={{ left: hover.x, top: hover.y }}>
          <b>{hover.subject.subject_id}</b>
          <span>{hover.subject.site_name} · {hover.subject.cra_id || "no CRA"}</span>
          <span>Best response: {hover.subject.best_response}{hover.subject.unconfirmed_response ? " (unconfirmed)" : ""}</span>
          <span>SOD: {fmt(hover.subject.baseline_sod_mm)} → {fmt(hover.subject.best_post_baseline_sod_mm)} mm</span>
          <span>Change: {fmt(hover.subject.best_pct_change, "%")} · DOR {fmt(hover.subject.dor_months, " mo")}</span>
          <small>Click to open assessment history</small>
        </div>
      )}

      {selected && (
        <div className="efficacy-drilldown-backdrop" onClick={() => setSelected(null)}>
          <section className="efficacy-drilldown" onClick={(event) => event.stopPropagation()}>
            <div className="card-head"><div><p className="app-eyebrow">Subject detail · read-only</p><h2>{selected.subject_id}</h2><p>{selected.site_name} · {selected.arm || "No arm"} · CRA {selected.cra_id || "unassigned"}</p></div><button onClick={() => setSelected(null)}>Close</button></div>
            <div className="efficacy-detail-grid">
              <p><b>Best response</b><span>{selected.best_response} · {fmt(selected.best_pct_change, "%")} SOD change</span></p>
              <p><b>Duration on treatment</b><span>{fmt(selected.duration_on_treatment_months, " months")}</span></p>
              <p><b>DOR / PFS / OS</b><span>{fmt(selected.dor_months)} / {fmt(selected.pfs_months)} / {fmt(selected.os_months)} months</span></p>
              <p><b>Status at cutoff</b><span>{selected.endpoint_marker || (selected.on_treatment_at_cutoff ? "ongoing" : "off treatment")}</span></p>
            </div>
            <h3>Assessment history</h3>
            <div className="efficacy-timeline">
              {selected.assessment_history.map((entry, index) => (
                <div key={`${entry.assessment_date}-${index}`} className="efficacy-timeline-row">
                  <b>{entry.assessment_date}</b>
                  <span>{entry.visit}</span>
                  <span>Response <strong>{entry.response}</strong></span>
                  <span>SOD {fmt(entry.sod_mm)} mm</span>
                  <span>Change {fmt(entry.pct_change, "%")}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </article>
  );
}

type PlotProps = {
  subjects: Subject[];
  onSelect: (subject: Subject) => void;
  onHover: (value: { subject: Subject; x: number; y: number } | null) => void;
};

function WaterfallPlot({ subjects, onSelect, onHover }: PlotProps) {
  if (!subjects.length) return <p className="efficacy-empty">No evaluable subjects match the current filters.</p>;
  const width = Math.max(720, subjects.length * 8);
  const height = 380;
  const pad = { top: 24, right: 20, bottom: 54, left: 54 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const y = (value: number) => pad.top + ((50 - Math.max(-100, Math.min(50, value))) / 150) * plotH;
  const barW = Math.max(3, plotW / subjects.length - 2);
  return (
    <div className="efficacy-chart-scroll">
      <svg viewBox={`0 0 ${width} ${height}`} className="efficacy-svg waterfall" role="img" aria-label="Waterfall plot of best percent change in target lesion sum of diameters">
        {[-100, -50, 0, 20, 50].map((tick) => (
          <g key={tick}>
            <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "#8a97a5" : "#e3e8ed"} strokeDasharray={tick === 0 ? undefined : "4 4"} />
            <text x={pad.left - 8} y={y(tick) + 4} textAnchor="end" className="efficacy-axis-label">{tick}%</text>
          </g>
        ))}
        {[-30, 20].map((threshold) => (
          <g key={`t-${threshold}`}>
            <line x1={pad.left} x2={width - pad.right} y1={y(threshold)} y2={y(threshold)} stroke={threshold === -30 ? "#1B4F72" : "#C0392B"} strokeWidth="1.5" strokeDasharray="6 4" />
            <text x={width - pad.right} y={y(threshold) - 6} textAnchor="end" className="efficacy-threshold-label">{threshold === -30 ? "RECIST PR −30%" : "RECIST PD +20%"}</text>
          </g>
        ))}
        {subjects.map((subject, index) => {
          const value = subject.pct_change ?? subject.best_pct_change ?? 0;
          const top = Math.min(y(value), y(0));
          const barHeight = Math.abs(y(value) - y(0));
          const color = subject.bar_color || RESPONSE_COLORS[subject.best_response];
          return (
            <g key={subject.subject_id} onMouseEnter={(event) => onHover({ subject, x: event.clientX + 12, y: event.clientY - 90 })} onMouseLeave={() => onHover(null)} onClick={() => onSelect(subject)} className="efficacy-bar-group">
              <rect x={pad.left + index * (plotW / subjects.length)} y={top} width={barW} height={Math.max(1, barHeight)} fill={subject.best_response === "NE" ? "#fff" : color} stroke={subject.best_response === "NE" ? "#B0BEC5" : "none"} />
              {subject.dor_months !== null && <circle cx={pad.left + index * (plotW / subjects.length) + barW / 2} cy={top - 6} r="2.5" fill="#147184" />}
            </g>
          );
        })}
        <text x={pad.left + plotW / 2} y={height - 12} textAnchor="middle" className="efficacy-axis-title">Subjects sorted by best % change in SOD (greatest shrinkage → greatest progression)</text>
        <text x={14} y={pad.top + plotH / 2} textAnchor="middle" transform={`rotate(-90 14 ${pad.top + plotH / 2})`} className="efficacy-axis-title">% change from baseline SOD</text>
      </svg>
    </div>
  );
}

function SwimmingPlot({ subjects, onSelect, onHover }: PlotProps) {
  if (!subjects.length) return <p className="efficacy-empty">No subjects match the current filters.</p>;
  const ordered = [...subjects].reverse();
  const width = 900;
  const rowH = 12;
  const pad = { top: 30, right: 130, bottom: 44, left: 120 };
  const height = pad.top + ordered.length * rowH + pad.bottom;
  const plotW = width - pad.left - pad.right;
  const maxMonths = Math.max(1, ...ordered.map((s) => s.bar_end_months ?? s.duration_on_treatment_months ?? 0));
  const x = (months: number) => pad.left + (months / maxMonths) * plotW;
  const ticks = 5;
  return (
    <div className="efficacy-chart-scroll efficacy-swim-scroll">
      <svg viewBox={`0 0 ${width} ${height}`} className="efficacy-svg swimming" role="img" aria-label="Swimming plot of treatment duration by best overall response">
        {Array.from({ length: ticks + 1 }, (_, i) => {
          const month = (maxMonths / ticks) * i;
          return (
            <g key={i}>
              <line x1={x(month)} x2={x(month)} y1={pad.top} y2={height - pad.bottom} stroke="#e3e8ed" />
              <text x={x(month)} y={height - pad.bottom + 16} textAnchor="middle" className="efficacy-axis-label">{month.toFixed(0)}</text>
            </g>
          );
        })}
        <text x={pad.left + plotW / 2} y={height - 8} textAnchor="middle" className="efficacy-axis-title">Months from enrollment</text>
        {ordered.map((subject, index) => {
          const yPos = pad.top + index * rowH;
          const start = subject.bar_start_months ?? 0;
          const end = subject.bar_end_months ?? subject.duration_on_treatment_months ?? 0;
          const color = subject.response_type_color || RESPONSE_COLORS[subject.best_response];
          const marker = subject.endpoint_marker || (subject.on_treatment_at_cutoff ? "ongoing" : "withdrawal");
          return (
            <g key={subject.subject_id} onMouseEnter={(event) => onHover({ subject, x: event.clientX + 12, y: event.clientY - 90 })} onMouseLeave={() => onHover(null)} onClick={() => onSelect(subject)} className="efficacy-bar-group">
              <text x={pad.left - 8} y={yPos + rowH - 2} textAnchor="end" className="efficacy-subject-label">{subject.subject_id}</text>
              <rect x={x(start)} y={yPos + 1} width={Math.max(2, x(end) - x(start))} height={rowH - 3} fill={subject.best_response === "NE" ? "#fff" : color} stroke={subject.best_response === "NE" ? "#B0BEC5" : "none"} />
              <text x={x(end) + 8} y={yPos + rowH - 2} className="efficacy-endpoint-label">{marker === "death" ? "✝" : marker === "pd" ? "◆" : marker === "withdrawal" ? "●" : "▲"}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
