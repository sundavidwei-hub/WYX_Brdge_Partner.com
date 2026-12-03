"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { edcSitesByTrial } from "./edc-navigation";
import { recordActivity } from "./activity-log";
import { canManageCtmsPiSite } from "./platform-access";
import CtmsVisitReports, { type VisitAssignmentOption } from "./ctms-visit-reports";

export type CtmsSection = "activation" | "pi" | "site" | "visits";

export const CTMS_PI_SITE_LABELS: Record<CtmsSection, string> = {
  activation: "Site & PI Activation (SIV)",
  pi: "PI Database",
  site: "Site / Institution Database",
  visits: "Monitoring Visits · PSV / SIV / IMV / COV",
};

const STORAGE_KEY = "wyx-ctms-pi-site-v1";
const CHANGE_EVENT = "wyx-ctms-pi-site-change";

export type CtmsPiRecord = {
  id: string;
  name: string;
  credentials: string;
  email: string;
  affiliation: string;
  country: string;
  trials: string[];
  createdAt: string;
  createdBy: string;
};

export type CtmsSiteRecord = {
  id: string;
  code: string;
  name: string;
  institution: string;
  country: string;
  trials: string[];
  createdAt: string;
  createdBy: string;
};

export type ProposedPi = {
  name: string;
  credentials: string;
  email: string;
  affiliation: string;
  country: string;
};

export type ProposedSite = {
  code: string;
  name: string;
  institution: string;
  country: string;
};

export type CtmsSitePiAssignment = {
  id: string;
  trial: string;
  piId: string | null;
  siteId: string | null;
  proposedPi: ProposedPi | null;
  proposedSite: ProposedSite | null;
  status: "Planned" | "SIV Activated";
  createdAt: string;
  activatedAt?: string;
  activatedBy?: string;
  sivDate?: string;
};

type CtmsSitePiStore = {
  pis: CtmsPiRecord[];
  sites: CtmsSiteRecord[];
  assignments: CtmsSitePiAssignment[];
  updatedAt: string;
};

type ActivatedSiteDetail = { code: string; name: string };

type Props = {
  trial: string;
  mode: CtmsSection | "summary";
  loginRole: string;
  onOpen?: (section: CtmsSection) => void;
  onClose?: () => void;
  onActivated?: (site: ActivatedSiteDetail) => void;
};

const emptyPiDraft = (): ProposedPi => ({
  name: "",
  credentials: "",
  email: "",
  affiliation: "",
  country: "",
});

const emptySiteDraft = (): ProposedSite => ({
  code: "",
  name: "",
  institution: "",
  country: "",
});

const clean = (value: string) => value.trim().replace(/\s+/g, " ");
const fold = (value: string) => clean(value).toLowerCase();
const unique = (values: string[]) => [...new Set(values.map(clean).filter(Boolean))];

function nextId(prefix: string, records: { id: string }[]): string {
  const highest = records.reduce((max, record) => {
    const suffix = record.id.match(/(\d+)$/)?.[1];
    return suffix ? Math.max(max, Number(suffix)) : max;
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(3, "0")}`;
}

function seedStore(): CtmsSitePiStore {
  const now = new Date().toISOString();
  const piNames: Record<string, { name: string; credentials: string }> = {
    "101": { name: "Dr. Li Wei", credentials: "MD" },
    "102": { name: "Dr. Zhang Min", credentials: "MD" },
    "201": { name: "Dr. Emily Carter", credentials: "MD" },
    "301": { name: "Dr. Chen Hao", credentials: "MD" },
    "401": { name: "Dr. Sarah Miller", credentials: "MD" },
  };

  const sites = new Map<string, CtmsSiteRecord>();
  const pis = new Map<string, CtmsPiRecord>();
  const assignments: CtmsSitePiAssignment[] = [];
  let sequence = 0;

  for (const [trialName, trialSites] of Object.entries(edcSitesByTrial)) {
    if (trialName === "WYX") continue;
    for (const site of trialSites) {
      const suffix = site.code.match(/(\d+)/)?.[1] || "000";
      const siteId = `SITE-${suffix}`;
      const piId = `PI-${suffix}`;
      const country = /US|United States/i.test(site.name) ? "United States" : "China";
      const knownPi = piNames[suffix] || { name: `Dr. ${site.name}`, credentials: "MD" };

      const existingSite = sites.get(siteId);
      if (existingSite) {
        existingSite.trials = unique([...existingSite.trials, trialName]);
      } else {
        sites.set(siteId, {
          id: siteId,
          code: site.code,
          name: site.name,
          institution: site.name,
          country,
          trials: [trialName],
          createdAt: now,
          createdBy: "SYSTEM",
        });
      }

      const existingPi = pis.get(piId);
      if (existingPi) {
        existingPi.trials = unique([...existingPi.trials, trialName]);
      } else {
        pis.set(piId, {
          id: piId,
          name: knownPi.name,
          credentials: knownPi.credentials,
          email: `pi${suffix}@demo.wyx.local`,
          affiliation: site.name,
          country,
          trials: [trialName],
          createdAt: now,
          createdBy: "SYSTEM",
        });
      }

      sequence += 1;
      assignments.push({
        id: `SIV-${String(sequence).padStart(3, "0")}`,
        trial: trialName,
        piId,
        siteId,
        proposedPi: null,
        proposedSite: null,
        status: "SIV Activated",
        createdAt: now,
        activatedAt: now,
        activatedBy: "SYSTEM",
        sivDate: now.slice(0, 10),
      });
    }
  }

  return {
    pis: [...pis.values()],
    sites: [...sites.values()],
    assignments,
    updatedAt: now,
  };
}

function applyRenames(store: CtmsSitePiStore): CtmsSitePiStore {
  let audit: { oldName?: string; newName?: string }[] = [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem("wyx-trial-rename-audit-v1") || "[]");
    if (Array.isArray(parsed)) audit = parsed;
  } catch {
    return store;
  }

  return {
    ...store,
    pis: store.pis.map((pi) => ({
      ...pi,
      trials: audit.reduce(
        (names, entry) => names.map((name) => (entry.oldName && name === entry.oldName ? entry.newName || name : name)),
        pi.trials,
      ),
    })),
    sites: store.sites.map((site) => ({
      ...site,
      trials: audit.reduce(
        (names, entry) => names.map((name) => (entry.oldName && name === entry.oldName ? entry.newName || name : name)),
        site.trials,
      ),
    })),
    assignments: store.assignments.map((assignment) => ({
      ...assignment,
      trial: audit.reduce(
        (name, entry) => (entry.oldName && name === entry.oldName ? entry.newName || name : name),
        assignment.trial,
      ),
    })),
  };
}

function loadStore(): CtmsSitePiStore {
  if (typeof window === "undefined") {
    return { pis: [], sites: [], assignments: [], updatedAt: "" };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return seedStore();
    const parsed = JSON.parse(raw) as Partial<CtmsSitePiStore>;
    if (!Array.isArray(parsed.pis) || !Array.isArray(parsed.sites) || !Array.isArray(parsed.assignments)) return seedStore();
    return applyRenames({
      pis: parsed.pis,
      sites: parsed.sites,
      assignments: parsed.assignments,
      updatedAt: parsed.updatedAt || "",
    });
  } catch {
    return seedStore();
  }
}

function useCtmsSitePiStore() {
  const [store, setStore] = useState<CtmsSitePiStore>({ pis: [], sites: [], assignments: [], updatedAt: "" });
  const [ready, setReady] = useState(false);

  const reload = useCallback(() => {
    setStore(loadStore());
    setReady(true);
  }, []);

  useEffect(() => {
    reload();
    window.addEventListener(CHANGE_EVENT, reload);
    return () => window.removeEventListener(CHANGE_EVENT, reload);
  }, [reload]);

  const update = useCallback((mutate: (current: CtmsSitePiStore) => CtmsSitePiStore) => {
    const next = mutate(loadStore());
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...next, updatedAt: new Date().toISOString() }));
    } catch {
      /* browser storage unavailable — the in-memory change still applies */
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
    setStore(next);
    return next;
  }, []);

  return { store, ready, update };
}

function trialsLabel(trials: string[]) {
  return trials.length ? trials.join(", ") : "Not activated in a trial";
}

export default function CtmsSitePiManager({ trial, mode, loginRole, onOpen, onClose, onActivated }: Props) {
  const { store, ready, update } = useCtmsSitePiStore();
  const canEdit = canManageCtmsPiSite(loginRole);
  const [message, setMessage] = useState("");
  const [piChoice, setPiChoice] = useState("");
  const [siteChoice, setSiteChoice] = useState("");
  const [piDraft, setPiDraft] = useState<ProposedPi>(emptyPiDraft);
  const [siteDraft, setSiteDraft] = useState<ProposedSite>(emptySiteDraft);
  const [piDraftDb, setPiDraftDb] = useState<ProposedPi>(emptyPiDraft);
  const [siteDraftDb, setSiteDraftDb] = useState<ProposedSite>(emptySiteDraft);
  const [editingPi, setEditingPi] = useState<string | null>(null);
  const [editingSite, setEditingSite] = useState<string | null>(null);

  const trialAssignments = useMemo(
    () => store.assignments.filter((assignment) => assignment.trial === trial),
    [store.assignments, trial],
  );
  const activatedCount = trialAssignments.filter((assignment) => assignment.status === "SIV Activated").length;
  const plannedCount = trialAssignments.filter((assignment) => assignment.status === "Planned").length;

  useEffect(() => {
    setPiChoice("");
    setSiteChoice("");
    setPiDraft(emptyPiDraft());
    setSiteDraft(emptySiteDraft());
    setMessage("");
  }, [trial]);

  const setField = <T extends object>(setter: (value: T) => void, draft: T, key: keyof T, value: string) => {
    setter({ ...draft, [key]: value });
  };

  const resolvePi = (current: CtmsSitePiStore, assignment: CtmsSitePiAssignment) => {
    if (assignment.piId) return current.pis.find((pi) => pi.id === assignment.piId) || null;
    const proposed = assignment.proposedPi;
    if (!proposed) return null;
    return (
      current.pis.find(
        (pi) => fold(pi.name) === fold(proposed.name) || (fold(pi.email) && fold(pi.email) === fold(proposed.email)),
      ) || null
    );
  };

  const resolveSite = (current: CtmsSitePiStore, assignment: CtmsSitePiAssignment) => {
    if (assignment.siteId) return current.sites.find((site) => site.id === assignment.siteId) || null;
    const proposed = assignment.proposedSite;
    if (!proposed) return null;
    return (
      current.sites.find(
        (site) => fold(site.name) === fold(proposed.name) || (fold(site.code) && fold(site.code) === fold(proposed.code)),
      ) || null
    );
  };

  const addPlannedSelection = () => {
    if (!canEdit) return;
    const selectedPi = piChoice && piChoice !== "__new__" ? store.pis.find((pi) => pi.id === piChoice) : null;
    const selectedSite = siteChoice && siteChoice !== "__new__" ? store.sites.find((site) => site.id === siteChoice) : null;
    const hasNewPi = piChoice === "__new__" && Boolean(clean(piDraft.name));
    const hasNewSite = siteChoice === "__new__" && Boolean(clean(siteDraft.name));

    if (!selectedPi && !hasNewPi) {
      setMessage("Select a PI from the database or enter a new PI name.");
      return;
    }
    if (!selectedSite && !hasNewSite) {
      setMessage("Select a site/institution/hospital from the database or enter a new one.");
      return;
    }
    if (piChoice === "__new__" && !hasNewPi) {
      setMessage("Enter the new PI's name.");
      return;
    }
    if (siteChoice === "__new__" && !hasNewSite) {
      setMessage("Enter the new site or hospital name.");
      return;
    }

    const assignment: CtmsSitePiAssignment = {
      id: nextId("SIV", store.assignments),
      trial,
      piId: selectedPi?.id || null,
      siteId: selectedSite?.id || null,
      proposedPi: selectedPi ? null : piDraft,
      proposedSite: selectedSite ? null : siteDraft,
      status: "Planned",
      createdAt: new Date().toISOString(),
    };

    update((current) => ({ ...current, assignments: [...current.assignments, assignment] }));
    setPiChoice("");
    setSiteChoice("");
    setPiDraft(emptyPiDraft());
    setSiteDraft(emptySiteDraft());
    setMessage(
      `Planned ${selectedSite ? selectedSite.name : clean(siteDraft.name)} with ${selectedPi ? selectedPi.name : clean(piDraft.name)}. Activate SIV to add or link the database records.`,
    );
    recordActivity({
      database: "CTMS",
      action: "Planned site and PI for SIV",
      detail: `${trial} · ${selectedSite?.name || clean(siteDraft.name)} · ${selectedPi?.name || clean(piDraft.name)}`,
    });
  };

  const activateSiv = (assignmentId: string) => {
    if (!canEdit) return;
    let activationDetail = "";
    const next = update((current) => {
      const assignment = current.assignments.find((item) => item.id === assignmentId);
      if (!assignment || assignment.status === "SIV Activated") return current;

      let pis = [...current.pis];
      let sites = [...current.sites];
      let piId = assignment.piId;
      let siteId = assignment.siteId;
      const reused: string[] = [];

      const existingPi = resolvePi(current, assignment);
      if (existingPi) {
        piId = existingPi.id;
        reused.push(`PI record ${existingPi.id}`);
      } else if (assignment.proposedPi) {
        piId = nextId("PI", pis);
        const record: CtmsPiRecord = {
          id: piId,
          name: clean(assignment.proposedPi.name),
          credentials: clean(assignment.proposedPi.credentials),
          email: clean(assignment.proposedPi.email),
          affiliation: clean(assignment.proposedPi.affiliation),
          country: clean(assignment.proposedPi.country),
          trials: [trial],
          createdAt: new Date().toISOString(),
          createdBy: loginRole.toUpperCase(),
        };
        pis = [...pis, record];
      }

      const existingSite = resolveSite(current, assignment);
      if (existingSite) {
        siteId = existingSite.id;
        reused.push(`site record ${existingSite.id}`);
      } else if (assignment.proposedSite) {
        siteId = nextId("SITE", sites);
        const record: CtmsSiteRecord = {
          id: siteId,
          name: clean(assignment.proposedSite.name),
          code: clean(assignment.proposedSite.code) || siteId.replace("SITE-", "Site "),
          institution: clean(assignment.proposedSite.institution) || clean(assignment.proposedSite.name),
          country: clean(assignment.proposedSite.country),
          trials: [trial],
          createdAt: new Date().toISOString(),
          createdBy: loginRole.toUpperCase(),
        };
        sites = [...sites, record];
      }

      pis = pis.map((pi) => (pi.id === piId ? { ...pi, trials: unique([...pi.trials, trial]) } : pi));
      sites = sites.map((site) => (site.id === siteId ? { ...site, trials: unique([...site.trials, trial]) } : site));

      const activatedAt = new Date().toISOString();
      const assignments = current.assignments.map((item) =>
        item.id === assignmentId
          ? {
              ...item,
              piId,
              siteId,
              proposedPi: null,
              proposedSite: null,
              status: "SIV Activated" as const,
              activatedAt,
              activatedBy: loginRole.toUpperCase(),
              sivDate: activatedAt.slice(0, 10),
            }
          : item,
      );
      const activatedPi = pis.find((pi) => pi.id === piId);
      const activatedSite = sites.find((site) => site.id === siteId);
      activationDetail = `${activatedSite?.name || "site"} · ${activatedPi?.name || "PI"}${reused.length ? ` · reused ${reused.join(" and ")}` : " · new database records added"}`;

      return { ...current, pis, sites, assignments };
    });

    const activated = next.assignments.find((item) => item.id === assignmentId);
    const activatedSite = activated?.siteId ? next.sites.find((site) => site.id === activated.siteId) : null;
    if (activatedSite) onActivated?.({ code: activatedSite.code, name: activatedSite.name });
    setMessage(`SIV activated. ${activationDetail}`);
    recordActivity({ database: "CTMS", action: "Activated site and PI at SIV", detail: `${trial} · ${activationDetail}` });
  };

  const removeAssignment = (assignmentId: string) => {
    if (!canEdit) return;
    update((current) => ({
      ...current,
      assignments: current.assignments.filter((assignment) => assignment.id !== assignmentId || assignment.status === "SIV Activated"),
    }));
    setMessage("Planned selection removed.");
  };

  const addPiToDatabase = () => {
    if (!canEdit || !clean(piDraftDb.name)) {
      setMessage("Enter the PI's name.");
      return;
    }
    const existing = store.pis.find((pi) => fold(pi.name) === fold(piDraftDb.name) || (fold(piDraftDb.email) && fold(pi.email) === fold(piDraftDb.email)));
    if (existing) {
      setMessage(`${existing.name} is already in the PI database as ${existing.id}. Select that record from the SIV form instead.`);
      return;
    }
    const record: CtmsPiRecord = {
      id: nextId("PI", store.pis),
      name: clean(piDraftDb.name),
      credentials: clean(piDraftDb.credentials),
      email: clean(piDraftDb.email),
      affiliation: clean(piDraftDb.affiliation),
      country: clean(piDraftDb.country),
      trials: [],
      createdAt: new Date().toISOString(),
      createdBy: loginRole.toUpperCase(),
    };
    update((current) => ({ ...current, pis: [...current.pis, record] }));
    setPiDraftDb(emptyPiDraft());
    setMessage(`${record.name} added to the PI database.`);
    recordActivity({ database: "CTMS", action: "Added PI to database", detail: `${record.id} · ${record.name}` });
  };

  const addSiteToDatabase = () => {
    if (!canEdit || !clean(siteDraftDb.name)) {
      setMessage("Enter the site, institution, or hospital name.");
      return;
    }
    const existing = store.sites.find(
      (site) => fold(site.name) === fold(siteDraftDb.name) || (fold(siteDraftDb.code) && fold(site.code) === fold(siteDraftDb.code)),
    );
    if (existing) {
      setMessage(`${existing.name} is already in the site database as ${existing.id}. Select that record from the SIV form instead.`);
      return;
    }
    const record: CtmsSiteRecord = {
      id: nextId("SITE", store.sites),
      code: clean(siteDraftDb.code) || `Site ${String(store.sites.length + 1).padStart(3, "0")}`,
      name: clean(siteDraftDb.name),
      institution: clean(siteDraftDb.institution) || clean(siteDraftDb.name),
      country: clean(siteDraftDb.country),
      trials: [],
      createdAt: new Date().toISOString(),
      createdBy: loginRole.toUpperCase(),
    };
    update((current) => ({ ...current, sites: [...current.sites, record] }));
    setSiteDraftDb(emptySiteDraft());
    setMessage(`${record.name} added to the site database.`);
    recordActivity({ database: "CTMS", action: "Added site to database", detail: `${record.id} · ${record.name}` });
  };

  const savePiRow = (id: string, value: string, affiliation: string) => {
    if (!canEdit || !clean(value)) {
      setMessage("A PI record needs a name.");
      return;
    }
    update((current) => ({
      ...current,
      pis: current.pis.map((pi) => (pi.id === id ? { ...pi, name: clean(value), affiliation: clean(affiliation) } : pi)),
    }));
    setEditingPi(null);
    setMessage(`PI ${id} updated. Linked trials remain unchanged.`);
    recordActivity({ database: "CTMS", action: "Updated PI database record", detail: `${id} · ${clean(value)}` });
  };

  const saveSiteRow = (id: string, code: string, name: string, institution: string) => {
    if (!canEdit || !clean(name)) {
      setMessage("A site record needs a name.");
      return;
    }
    update((current) => ({
      ...current,
      sites: current.sites.map((site) =>
        site.id === id ? { ...site, code: clean(code) || site.code, name: clean(name), institution: clean(institution) || clean(name) } : site,
      ),
    }));
    setEditingSite(null);
    setMessage(`Site ${id} updated. Linked trials remain unchanged.`);
    recordActivity({ database: "CTMS", action: "Updated site database record", detail: `${id} · ${clean(name)}` });
  };

  const removePi = (id: string) => {
    if (!canEdit) return;
    const inUse = store.pis.find((pi) => pi.id === id)?.trials.length || store.assignments.some((assignment) => assignment.piId === id);
    if (inUse) {
      setMessage(`${id} is linked to a trial or SIV assignment and cannot be removed. Edit it instead.`);
      return;
    }
    update((current) => ({ ...current, pis: current.pis.filter((pi) => pi.id !== id) }));
    setMessage(`PI ${id} removed from the database.`);
    recordActivity({ database: "CTMS", action: "Removed PI database record", detail: id });
  };

  const removeSite = (id: string) => {
    if (!canEdit) return;
    const inUse = store.sites.find((site) => site.id === id)?.trials.length || store.assignments.some((assignment) => assignment.siteId === id);
    if (inUse) {
      setMessage(`${id} is linked to a trial or SIV assignment and cannot be removed. Edit it instead.`);
      return;
    }
    update((current) => ({ ...current, sites: current.sites.filter((site) => site.id !== id) }));
    setMessage(`Site ${id} removed from the database.`);
    recordActivity({ database: "CTMS", action: "Removed site database record", detail: id });
  };

  if (mode === "summary") {
    return (
      <section className="ctms-pi-site-summary">
        <div className="ctms-pi-site-summary-head">
          <div>
            <h3>PI &amp; Site Database</h3>
            <p>Sites and principal investigators selected at SIV are added once and reused when they participate in another trial.</p>
          </div>
          <span>{ready ? `${store.pis.length} PIs · ${store.sites.length} sites` : "Loading database…"}</span>
        </div>
        <div className="ctms-pi-site-stats">
          <span><small>Activated in {trial}</small><b>{activatedCount}</b></span>
          <span><small>Planned SIV selections</small><b>{plannedCount}</b></span>
          <span><small>PI records</small><b>{ready ? store.pis.length : "—"}</b></span>
          <span><small>Site / hospital records</small><b>{ready ? store.sites.length : "—"}</b></span>
        </div>
        {onOpen && (
          <div className="ctms-pi-site-actions">
            <button onClick={() => onOpen("activation")}><b>Open SIV activation</b><small>Select or add a site and PI for {trial}</small></button>
            <button onClick={() => onOpen("visits")}><b>Open monitoring visits</b><small>PSV, SIV, IMV and COV reports · CRA completes, PM approves</small></button>
            <button onClick={() => onOpen("pi")}><b>Manage PI database</b><small>Review, add, edit, and check trial participation</small></button>
            <button onClick={() => onOpen("site")}><b>Manage site database</b><small>Institutions and hospitals across all trials</small></button>
          </div>
        )}
      </section>
    );
  }

  const title = CTMS_PI_SITE_LABELS[mode];
  const sortedPiOptions = [...store.pis].sort((a, b) => a.name.localeCompare(b.name));
  const sortedSiteOptions = [...store.sites].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <article className="document-only ctms-pi-site-manager">
      <header>
        <div>
          <p>CTMS · {trial}</p>
          <h1>{title}</h1>
        </div>
        <div>
          {onClose && <button onClick={onClose}>Back to CTMS</button>}
        </div>
      </header>

      {message && <p className="ctms-pi-site-message">{message}</p>}

      {mode === "activation" && (
        <section className="ctms-pi-site-activation">
          <p className="ctms-pi-site-note">
            Select an existing PI or site to reuse its database record and add <b>{trial}</b> to its trial participation. Enter a new name only when the record is not in the database. New records are committed when SIV is activated.
          </p>
          <div className="ctms-pi-site-grid">
            <div className="ctms-pi-site-form">
              <h3>Principal investigator</h3>
              <label>
                PI from database
                <select value={piChoice} onChange={(event) => setPiChoice(event.target.value)} disabled={!canEdit}>
                  <option value="">Choose an existing PI</option>
                  {sortedPiOptions.map((pi) => (
                    <option key={pi.id} value={pi.id}>{pi.name} · {pi.id} — {trialsLabel(pi.trials)}</option>
                  ))}
                  <option value="__new__">+ Enter a new PI</option>
                </select>
              </label>
              {piChoice === "__new__" && (
                <div className="ctms-pi-site-fields">
                  <label>Name<input value={piDraft.name} onChange={(event) => setField(setPiDraft, piDraft, "name", event.target.value)} placeholder="Dr. Full Name" /></label>
                  <label>Credentials<input value={piDraft.credentials} onChange={(event) => setField(setPiDraft, piDraft, "credentials", event.target.value)} placeholder="MD / PhD" /></label>
                  <label>Email<input value={piDraft.email} onChange={(event) => setField(setPiDraft, piDraft, "email", event.target.value)} placeholder="name@hospital.org" /></label>
                  <label>Affiliation<input value={piDraft.affiliation} onChange={(event) => setField(setPiDraft, piDraft, "affiliation", event.target.value)} placeholder="Institution or department" /></label>
                  <label>Country / region<input value={piDraft.country} onChange={(event) => setField(setPiDraft, piDraft, "country", event.target.value)} placeholder="China / United States" /></label>
                </div>
              )}
              {piChoice && piChoice !== "__new__" && store.pis.find((pi) => pi.id === piChoice) && (
                <p className="ctms-pi-site-selection">
                  Selected: <b>{store.pis.find((pi) => pi.id === piChoice)?.name}</b> · trials: {trialsLabel(store.pis.find((pi) => pi.id === piChoice)?.trials || [])}
                </p>
              )}
            </div>

            <div className="ctms-pi-site-form">
              <h3>Site / institution / hospital</h3>
              <label>
                Site from database
                <select value={siteChoice} onChange={(event) => setSiteChoice(event.target.value)} disabled={!canEdit}>
                  <option value="">Choose an existing site</option>
                  {sortedSiteOptions.map((site) => (
                    <option key={site.id} value={site.id}>{site.code} · {site.name} — {trialsLabel(site.trials)}</option>
                  ))}
                  <option value="__new__">+ Enter a new site / hospital</option>
                </select>
              </label>
              {siteChoice === "__new__" && (
                <div className="ctms-pi-site-fields">
                  <label>Site code<input value={siteDraft.code} onChange={(event) => setField(setSiteDraft, siteDraft, "code", event.target.value)} placeholder="Site 501" /></label>
                  <label>Site / hospital name<input value={siteDraft.name} onChange={(event) => setField(setSiteDraft, siteDraft, "name", event.target.value)} placeholder="Hospital or clinical center" /></label>
                  <label>Institution<input value={siteDraft.institution} onChange={(event) => setField(setSiteDraft, siteDraft, "institution", event.target.value)} placeholder="Institution or hospital system" /></label>
                  <label>Country / region<input value={siteDraft.country} onChange={(event) => setField(setSiteDraft, siteDraft, "country", event.target.value)} placeholder="China / United States" /></label>
                </div>
              )}
              {siteChoice && siteChoice !== "__new__" && store.sites.find((site) => site.id === siteChoice) && (
                <p className="ctms-pi-site-selection">
                  Selected: <b>{store.sites.find((site) => site.id === siteChoice)?.name}</b> · trials: {trialsLabel(store.sites.find((site) => site.id === siteChoice)?.trials || [])}
                </p>
              )}
            </div>
          </div>
          {canEdit && <button className="ctms-pi-site-primary" onClick={addPlannedSelection}>Add planned SIV selection</button>}

          <div className="ctms-pi-site-table-wrap">
            <div className="ctms-pi-site-table-head">
              <h3>{trial} site / PI activation</h3>
              <span>{activatedCount} activated · {plannedCount} planned</span>
            </div>
            {trialAssignments.length === 0 ? (
              <p className="ctms-pi-site-empty">No site or PI has been selected for this trial yet.</p>
            ) : (
              <table className="ctms-pi-site-table">
                <thead>
                  <tr><th>Site / hospital</th><th>Principal investigator</th><th>Status</th><th>SIV date</th><th>Database participation</th><th /></tr>
                </thead>
                <tbody>
                  {trialAssignments.map((assignment) => {
                    const pi = resolvePi(store, assignment);
                    const site = resolveSite(store, assignment);
                    const piName = pi?.name || clean(assignment.proposedPi?.name || "") || "Not assigned";
                    const siteName = site ? `${site.code} · ${site.name}` : clean(assignment.proposedSite?.name || "") || "Not assigned";
                    return (
                      <tr key={assignment.id}>
                        <td><b>{siteName}</b><small>{assignment.siteId || "New record on SIV"}</small></td>
                        <td><b>{piName}</b><small>{assignment.piId || "New record on SIV"}</small></td>
                        <td><span className={`ctms-pi-site-status ${assignment.status === "SIV Activated" ? "active" : "planned"}`}>{assignment.status}</span></td>
                        <td>{assignment.sivDate || "—"}</td>
                        <td>
                          <span>Site: {trialsLabel(site?.trials || [])}</span>
                          <span>PI: {trialsLabel(pi?.trials || [])}</span>
                        </td>
                        <td>
                          {assignment.status === "Planned" && canEdit && (
                            <div className="ctms-pi-site-row-actions">
                              <button className="ctms-pi-site-primary" onClick={() => activateSiv(assignment.id)}>Activate SIV</button>
                              <button onClick={() => removeAssignment(assignment.id)}>Remove</button>
                            </div>
                          )}
                          {assignment.status === "SIV Activated" && <small>By {assignment.activatedBy || "SYSTEM"}</small>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {mode === "visits" && (
        <section className="ctms-pi-site-visits">
          <CtmsVisitReports
            trial={trial}
            role={loginRole}
            assignments={trialAssignments.map((assignment): VisitAssignmentOption => ({
              id: assignment.id,
              siteName: resolveSite(store, assignment)?.name || clean(assignment.proposedSite?.name || "") || assignment.id,
              piName: resolvePi(store, assignment)?.name || clean(assignment.proposedPi?.name || "") || "PI not assigned",
              status: assignment.status,
            }))}
            onClose={onClose || (() => setMessage("Use the CTMS module home to return to the trial workspace."))}
          />
        </section>
      )}

      {mode === "pi" && (
        <section className="ctms-pi-site-admin">
          <div className="ctms-pi-site-form">
            <h3>Add PI to shared database</h3>
            <div className="ctms-pi-site-fields">
              <label>Name<input value={piDraftDb.name} onChange={(event) => setField(setPiDraftDb, piDraftDb, "name", event.target.value)} disabled={!canEdit} placeholder="Dr. Full Name" /></label>
              <label>Credentials<input value={piDraftDb.credentials} onChange={(event) => setField(setPiDraftDb, piDraftDb, "credentials", event.target.value)} disabled={!canEdit} placeholder="MD / PhD" /></label>
              <label>Email<input value={piDraftDb.email} onChange={(event) => setField(setPiDraftDb, piDraftDb, "email", event.target.value)} disabled={!canEdit} placeholder="name@hospital.org" /></label>
              <label>Affiliation<input value={piDraftDb.affiliation} onChange={(event) => setField(setPiDraftDb, piDraftDb, "affiliation", event.target.value)} disabled={!canEdit} placeholder="Institution or department" /></label>
              <label>Country / region<input value={piDraftDb.country} onChange={(event) => setField(setPiDraftDb, piDraftDb, "country", event.target.value)} disabled={!canEdit} placeholder="China / United States" /></label>
            </div>
            {canEdit && <button className="ctms-pi-site-primary" onClick={addPiToDatabase}>Add PI to database</button>}
          </div>
          <div className="ctms-pi-site-table-wrap">
            <div className="ctms-pi-site-table-head">
              <h3>Principal Investigator database</h3>
              <span>{store.pis.length} records</span>
            </div>
            <table className="ctms-pi-site-table">
              <thead><tr><th>ID / PI</th><th>Affiliation &amp; contact</th><th>Trials</th><th>Added</th><th /></tr></thead>
              <tbody>
                {store.pis.map((pi) => (
                  <tr key={pi.id}>
                    <td>
                      {editingPi === pi.id ? (
                        <div className="ctms-pi-site-fields">
                          <label>Name<input defaultValue={pi.name} id={`pi-name-${pi.id}`} /></label>
                          <label>Affiliation<input defaultValue={pi.affiliation} id={`pi-affiliation-${pi.id}`} /></label>
                        </div>
                      ) : (
                        <><b>{pi.name}</b><small>{pi.id}{pi.credentials ? ` · ${pi.credentials}` : ""}</small></>
                      )}
                    </td>
                    <td><span>{pi.affiliation || "—"}</span><span>{pi.email || "No email recorded"}</span></td>
                    <td><span>{trialsLabel(pi.trials)}</span><small>{pi.trials.length} trial{pi.trials.length === 1 ? "" : "s"}</small></td>
                    <td><span>{pi.createdAt.slice(0, 10)}</span><small>By {pi.createdBy}</small></td>
                    <td>
                      {canEdit && (editingPi === pi.id ? (
                        <div className="ctms-pi-site-row-actions">
                          <button
                            className="ctms-pi-site-primary"
                            onClick={() => savePiRow(
                              pi.id,
                              (document.getElementById(`pi-name-${pi.id}`) as HTMLInputElement | null)?.value || "",
                              (document.getElementById(`pi-affiliation-${pi.id}`) as HTMLInputElement | null)?.value || "",
                            )}
                          >Save</button>
                          <button onClick={() => setEditingPi(null)}>Cancel</button>
                        </div>
                      ) : (
                        <div className="ctms-pi-site-row-actions">
                          <button onClick={() => setEditingPi(pi.id)}>Edit</button>
                          <button onClick={() => removePi(pi.id)}>Remove</button>
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {mode === "site" && (
        <section className="ctms-pi-site-admin">
          <div className="ctms-pi-site-form">
            <h3>Add site / institution / hospital to shared database</h3>
            <div className="ctms-pi-site-fields">
              <label>Site code<input value={siteDraftDb.code} onChange={(event) => setField(setSiteDraftDb, siteDraftDb, "code", event.target.value)} disabled={!canEdit} placeholder="Site 501" /></label>
              <label>Site / hospital name<input value={siteDraftDb.name} onChange={(event) => setField(setSiteDraftDb, siteDraftDb, "name", event.target.value)} disabled={!canEdit} placeholder="Hospital or clinical center" /></label>
              <label>Institution<input value={siteDraftDb.institution} onChange={(event) => setField(setSiteDraftDb, siteDraftDb, "institution", event.target.value)} disabled={!canEdit} placeholder="Institution or hospital system" /></label>
              <label>Country / region<input value={siteDraftDb.country} onChange={(event) => setField(setSiteDraftDb, siteDraftDb, "country", event.target.value)} disabled={!canEdit} placeholder="China / United States" /></label>
            </div>
            {canEdit && <button className="ctms-pi-site-primary" onClick={addSiteToDatabase}>Add site to database</button>}
          </div>
          <div className="ctms-pi-site-table-wrap">
            <div className="ctms-pi-site-table-head">
              <h3>Site / Institution / Hospital database</h3>
              <span>{store.sites.length} records</span>
            </div>
            <table className="ctms-pi-site-table">
              <thead><tr><th>ID / code</th><th>Site / hospital</th><th>Trials</th><th>Added</th><th /></tr></thead>
              <tbody>
                {store.sites.map((site) => (
                  <tr key={site.id}>
                    <td><b>{site.id}</b><small>{site.code}</small></td>
                    <td>
                      {editingSite === site.id ? (
                        <div className="ctms-pi-site-fields">
                          <label>Code<input defaultValue={site.code} id={`site-code-${site.id}`} /></label>
                          <label>Name<input defaultValue={site.name} id={`site-name-${site.id}`} /></label>
                          <label>Institution<input defaultValue={site.institution} id={`site-institution-${site.id}`} /></label>
                        </div>
                      ) : (
                        <><b>{site.name}</b><span>{site.institution}{site.country ? ` · ${site.country}` : ""}</span></>
                      )}
                    </td>
                    <td><span>{trialsLabel(site.trials)}</span><small>{site.trials.length} trial{site.trials.length === 1 ? "" : "s"}</small></td>
                    <td><span>{site.createdAt.slice(0, 10)}</span><small>By {site.createdBy}</small></td>
                    <td>
                      {canEdit && (editingSite === site.id ? (
                        <div className="ctms-pi-site-row-actions">
                          <button
                            className="ctms-pi-site-primary"
                            onClick={() => saveSiteRow(
                              site.id,
                              (document.getElementById(`site-code-${site.id}`) as HTMLInputElement | null)?.value || "",
                              (document.getElementById(`site-name-${site.id}`) as HTMLInputElement | null)?.value || "",
                              (document.getElementById(`site-institution-${site.id}`) as HTMLInputElement | null)?.value || "",
                            )}
                          >Save</button>
                          <button onClick={() => setEditingSite(null)}>Cancel</button>
                        </div>
                      ) : (
                        <div className="ctms-pi-site-row-actions">
                          <button onClick={() => setEditingSite(site.id)}>Edit</button>
                          <button onClick={() => removeSite(site.id)}>Remove</button>
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </article>
  );
}
