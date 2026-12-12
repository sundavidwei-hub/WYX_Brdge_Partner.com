import { all, one } from "./db";

/**
 * Oncology efficacy statistics. EDC (via tumor_assessment / efficacy_subject)
 * is the sole source of truth; CTMS only derives read-only views.
 * All data here is synthetic. Medians use Kaplan-Meier product-limit estimates
 * with censoring at the trial data cutoff.
 */

export type ResponseCategory = "CR" | "PR" | "SD" | "PD" | "NE";
export type EndpointMarker = "ongoing" | "pd" | "death" | "withdrawal";

export type EfficacyFilters = {
  trialId: string;
  allowedSites: string[];
  startDate?: string;
  endDate?: string;
  siteId?: string;
  craId?: string;
  arm?: string;
  includeUnassessable: boolean;
};

type AssessmentRow = {
  subject_key: string;
  visit: string;
  assessment_date: string;
  overall_response: string;
  sod_target_mm: number | null;
  sod_baseline_mm: number | null;
  new_lesions: number;
  confirmed: number;
};

type SubjectRow = {
  subject_key: string;
  site_id: string;
  site_name: string | null;
  enrollment_date: string | null;
  arm: string | null;
  first_dose_date: string | null;
  treatment_end_date: string | null;
  death_date: string | null;
  follow_up_end_date: string | null;
  status_at_cutoff: string | null;
};

export type DerivedSubject = {
  subject_id: string;
  site_id: string;
  site_name: string;
  cra_id: string | null;
  arm: string | null;
  enrollment_date: string | null;
  assessment_history: {
    visit: string;
    assessment_date: string;
    response: ResponseCategory;
    sod_mm: number | null;
    sod_baseline_mm: number | null;
    pct_change: number | null;
  }[];
  baseline_sod_mm: number | null;
  best_post_baseline_sod_mm: number | null;
  best_pct_change: number | null;
  best_response: ResponseCategory;
  response_date: string | null;
  pd_date: string | null;
  death_date: string | null;
  dor_months: number | null;
  pfs_months: number | null;
  os_months: number | null;
  follow_up_months: number | null;
  duration_on_treatment_months: number;
  endpoint_marker: EndpointMarker;
  on_treatment_at_cutoff: boolean;
  assessable: boolean;
  unconfirmed_response: boolean;
};

const DAYS_PER_MONTH = 30.44;
const CUTOFF_FALLBACK = "2026-12-01";

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function text(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function monthsBetween(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const diff = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`);
  if (!Number.isFinite(diff)) return null;
  return Math.max(0, Math.round((diff / 86_400_000 / DAYS_PER_MONTH) * 10) / 10);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function responseFromPct(pct: number | null, newLesion: boolean, hasPostBaseline: boolean): ResponseCategory {
  if (!hasPostBaseline) return "NE";
  if (newLesion) return "PD";
  if (pct === null) return "NE";
  if (pct <= -30) return "PR";
  if (pct >= 20) return "PD";
  return "SD";
}

/** Wilson score 95% interval for a binomial proportion. */
function wilsonInterval(k: number, n: number): [number, number] {
  if (n === 0) return [0, 0];
  const z = 1.959963984540054;
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.round(clamp(center - margin, 0, 1) * 1000) / 10, Math.round(clamp(center + margin, 0, 1) * 1000) / 10];
}

type Obs = { time: number; event: boolean };
/** Kaplan-Meier median with Greenwood-based 95% CI bounds. */
function kmMedian(observations: Obs[]): { median: number | null; ci: [number | null, number | null] } {
  const usable = observations.filter((o) => Number.isFinite(o.time) && o.time >= 0);
  if (!usable.length) return { median: null, ci: [null, null] };
  const atRiskTotal = usable.length;
  const events = new Map<number, number>();
  const censored = new Map<number, number>();
  for (const o of usable) {
    const t = Math.round(o.time * 10) / 10;
    if (o.event) events.set(t, (events.get(t) || 0) + 1);
    else censored.set(t, (censored.get(t) || 0) + 1);
  }
  const times = [...new Set([...events.keys(), ...censored.keys()])].sort((a, b) => a - b);
  let survival = 1;
  let risk = atRiskTotal;
  let median: number | null = null;
  const curve: { time: number; s: number }[] = [{ time: 0, s: 1 }];
  for (const t of times) {
    const deaths = events.get(t) || 0;
    if (deaths > 0) {
      survival *= 1 - deaths / risk;
      if (median === null && survival <= 0.5) median = t;
    }
    curve.push({ time: t, s: survival });
    risk -= deaths + (censored.get(t) || 0);
    if (risk <= 0) break;
  }
  if (median === null) return { median: null, ci: [null, null] };
  // Approximate 95% CI by the times where the survival curve crosses
  // 0.5 ± 1.96 * Greenwood SE estimated at the median.
  let riskAtMedian = atRiskTotal;
  let deathsBefore = 0;
  for (const t of times) {
    if (t >= median) break;
    riskAtMedian -= (events.get(t) || 0) + (censored.get(t) || 0);
    deathsBefore += events.get(t) || 0;
  }
  const se = survival > 0 && survival < 1 && riskAtMedian > 0
    ? Math.sqrt((survival * (1 - survival)) / riskAtMedian)
    : 0;
  const lowerTarget = clamp(0.5 + 1.96 * se, 0, 1);
  const upperTarget = clamp(0.5 - 1.96 * se, 0, 1);
  const crossing = (target: number): number | null => {
    for (let i = 1; i < curve.length; i += 1) {
      if (curve[i]!.s <= target && curve[i - 1]!.s > target) return curve[i]!.time;
    }
    return null;
  };
  return { median: Math.round(median * 10) / 10, ci: [crossing(lowerTarget), crossing(upperTarget)] };
}

function cutoffFor(trialId: string): string {
  const row = one("SELECT cutoff_date FROM data_cutoff WHERE trial_id=?", trialId) as { cutoff_date: string } | undefined;
  return row?.cutoff_date || CUTOFF_FALLBACK;
}

function loadSubjects(filters: EfficacyFilters): SubjectRow[] {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filters.allowedSites.length) {
    clauses.push(`e.site_id IN (${filters.allowedSites.map(() => "?").join(",")})`);
    params.push(...filters.allowedSites);
  } else {
    return [];
  }
  if (filters.startDate) { clauses.push("e.enrollment_date >= ?"); params.push(filters.startDate); }
  if (filters.endDate) { clauses.push("e.enrollment_date <= ?"); params.push(filters.endDate); }
  if (filters.siteId) { clauses.push("e.site_id = ?"); params.push(filters.siteId); }
  if (filters.arm) { clauses.push("e.arm = ?"); params.push(filters.arm); }
  if (filters.craId) {
    clauses.push(
      `EXISTS (SELECT 1 FROM cra_site_map m WHERE m.site_id=e.site_id AND m.effective_to IS NULL AND m.cra_id=?)`,
    );
    params.push(filters.craId);
  }
  return all(
    `SELECT e.subject_key,e.site_id,si.name AS site_name,e.enrollment_date,e.arm,e.first_dose_date,
            e.treatment_end_date,e.death_date,e.follow_up_end_date,e.status_at_cutoff
     FROM efficacy_subject e LEFT JOIN site si ON si.site_id=e.site_id
     WHERE ${clauses.join(" AND ")} ORDER BY e.enrollment_date, e.subject_key`,
    ...params,
  ) as SubjectRow[];
}

function currentCra(siteId: string): string | null {
  const row = one(
    `SELECT cra_id FROM cra_site_map WHERE site_id=? AND effective_to IS NULL LIMIT 1`,
    siteId,
  ) as { cra_id: string } | undefined;
  return row?.cra_id || null;
}

function derive(subject: SubjectRow, cutoff: string): DerivedSubject {
  const rows = all(
    `SELECT subject_key,visit,assessment_date,overall_response,sod_target_mm,sod_baseline_mm,new_lesions,confirmed
     FROM tumor_assessment WHERE subject_key=? AND assessment_date<=? ORDER BY assessment_date`,
    subject.subject_key,
    cutoff,
  ) as AssessmentRow[];
  const baselineRow = rows.find((r) => r.visit === "Screening") || rows[0];
  const baseline = num(baselineRow?.sod_target_mm) ?? num(baselineRow?.sod_baseline_mm);
  const post = rows.filter((r) => r.visit !== "Screening" && num(r.sod_target_mm) !== null);
  const bestSod = post.length ? Math.min(...post.map((r) => num(r.sod_target_mm)!)) : null;
  const bestPct = baseline && baseline > 0 && bestSod !== null
    ? Math.round(((bestSod - baseline) / baseline) * 1000) / 10
    : null;
  const newLesion = post.some((r) => r.new_lesions === 1);
  const storedResponses = post.map((r) => r.overall_response);
  let bestResponse = responseFromPct(bestPct, newLesion, post.length > 0);
  // RECIST hierarchy from recorded EDC response: CR > PR > SD > PD.
  if (storedResponses.includes("CR")) bestResponse = "CR";
  else if (storedResponses.includes("PR")) bestResponse = "PR";
  else if (bestResponse !== "PD" && storedResponses.includes("PD")) bestResponse = "PD";

  const responseRow = post.find((r) => r.overall_response === "CR" || r.overall_response === "PR");
  const pdRow = post.find((r) => r.overall_response === "PD" || r.new_lesions === 1);
  const responseDate = text(responseRow?.assessment_date);
  const pdDate = text(pdRow?.assessment_date) || text(subject.treatment_end_date);
  const deathDate = text(subject.death_date);
  const isResponder = bestResponse === "CR" || bestResponse === "PR";
  const dorEnd = deathDate || pdDate || cutoff;
  const dor = isResponder && responseDate ? monthsBetween(responseDate, dorEnd) : null;
  const pfsEnd = deathDate || pdDate || cutoff;
  const pfs = monthsBetween(subject.enrollment_date, pfsEnd);
  const osEnd = deathDate || cutoff;
  const os = monthsBetween(subject.enrollment_date, osEnd);
  const treatmentEnd = text(subject.treatment_end_date) || cutoff;
  const onTreatment = !text(subject.treatment_end_date) || subject.status_at_cutoff === "ongoing";
  const marker: EndpointMarker = deathDate
    ? "death"
    : pdRow
      ? "pd"
      : subject.status_at_cutoff === "withdrawal" || subject.status_at_cutoff === "lost_to_followup"
        ? "withdrawal"
        : "ongoing";
  const lastAssessment = post[post.length - 1];
  const unconfirmed = Boolean(
    lastAssessment && (lastAssessment.overall_response === "CR" || lastAssessment.overall_response === "PR") &&
    lastAssessment.confirmed === 0,
  );

  return {
    subject_id: subject.subject_key,
    site_id: subject.site_id,
    site_name: subject.site_name || subject.site_id,
    cra_id: currentCra(subject.site_id),
    arm: text(subject.arm),
    enrollment_date: text(subject.enrollment_date),
    assessment_history: rows.map((r) => {
      const sod = num(r.sod_target_mm);
      return {
        visit: r.visit,
        assessment_date: r.assessment_date,
        response: r.overall_response as ResponseCategory,
        sod_mm: sod,
        sod_baseline_mm: num(r.sod_baseline_mm),
        pct_change: sod !== null && baseline && baseline > 0
          ? Math.round(((sod - baseline) / baseline) * 1000) / 10
          : null,
      };
    }),
    baseline_sod_mm: baseline,
    best_post_baseline_sod_mm: bestSod,
    best_pct_change: bestPct,
    best_response: bestResponse,
    response_date: responseDate,
    pd_date: pdRow ? text(pdRow.assessment_date) : null,
    death_date: deathDate,
    dor_months: dor,
    pfs_months: pfs,
    os_months: os,
    follow_up_months: monthsBetween(subject.enrollment_date, deathDate || cutoff),
    duration_on_treatment_months: monthsBetween(subject.first_dose_date, treatmentEnd) ?? 0,
    endpoint_marker: marker,
    on_treatment_at_cutoff: onTreatment,
    assessable: post.length > 0,
    unconfirmed_response: unconfirmed,
  };
}

export type EfficacyResult = {
  trial_id: string;
  data_cutoff: string;
  summary: Record<string, unknown>;
  subjects: DerivedSubject[];
};

function summarize(derived: DerivedSubject[]) {
  const assessable = derived.filter((s) => s.assessable);
  const count = (r: ResponseCategory) => assessable.filter((s) => s.best_response === r).length;
  const cr = count("CR");
  const pr = count("PR");
  const sd = count("SD");
  const pd = count("PD");
  const ne = count("NE");
  const n = assessable.length;
  const orr = n ? Math.round(((cr + pr) / n) * 1000) / 10 : 0;
  const cbr = n
    ? Math.round(((cr + pr + assessable.filter((s) => s.best_response === "SD" && (s.duration_on_treatment_months || 0) >= 2.8).length) / n) * 1000) / 10
    : 0;
  const responders = derived.filter((s) => s.dor_months !== null);
  const dorObs: Obs[] = responders.map((s) => ({
    time: s.dor_months!,
    event: s.endpoint_marker === "death" || s.endpoint_marker === "pd",
  }));
  const pfsObs: Obs[] = derived.filter((s) => s.pfs_months !== null).map((s) => ({
    time: s.pfs_months!,
    event: s.endpoint_marker === "death" || s.endpoint_marker === "pd",
  }));
  const osObs: Obs[] = derived.filter((s) => s.os_months !== null).map((s) => ({
    time: s.os_months!,
    event: s.endpoint_marker === "death",
  }));
  const dor = kmMedian(dorObs);
  const pfs = kmMedian(pfsObs);
  const os = kmMedian(osObs);
  const followUps = derived.map((s) => s.follow_up_months).filter((v): v is number => v !== null).sort((a, b) => a - b);
  const medianFollow = followUps.length
    ? Math.round(followUps[Math.floor(followUps.length / 2)]! * 10) / 10
    : null;
  return {
    total_subjects: derived.length,
    assessable: n,
    not_evaluable: derived.length - n + ne,
    cr_count: cr,
    pr_count: pr,
    sd_count: sd,
    pd_count: pd,
    orr_pct: orr,
    orr_ci_95: wilsonInterval(cr + pr, n),
    cbr_pct: cbr,
    median_dor_months: dor.median,
    median_dor_ci_95: dor.ci,
    median_pfs_months: pfs.median,
    median_pfs_ci_95: pfs.ci,
    median_os_months: os.median,
    median_os_ci_95: os.ci,
    median_follow_up_months: medianFollow,
  };
}

export function buildEfficacy(filters: EfficacyFilters, mode: "swimming" | "waterfall"): EfficacyResult {
  const cutoff = cutoffFor(filters.trialId);
  const subjects = loadSubjects(filters).map((s) => derive(s, cutoff));
  const visible = filters.includeUnassessable ? subjects : subjects.filter((s) => s.assessable);
  const sorted = [...visible];
  if (mode === "waterfall") {
    sorted.sort((a, b) => (a.best_pct_change ?? -1000) - (b.best_pct_change ?? -1000));
  }
  return {
    trial_id: filters.trialId,
    data_cutoff: cutoff,
    summary: summarize(visible),
    subjects: sorted,
  };
}

export function efficacyColor(response: ResponseCategory): string {
  switch (response) {
    case "CR": return "#1B4F72";
    case "PR": return "#4A90D9";
    case "SD": return "#B0BEC5";
    case "PD": return "#C0392B";
    default: return "#FFFFFF";
  }
}
