import { baseTrialName } from "./platform-access";

export type VisitPdfControlSettings = {
  enabled: boolean;
  roles: string[];
  sites: string[];
  updatedBy: string;
  updatedAt: string;
};

const storageKey = "wyx-visit-pdf-controls-v1";

const defaultSettings: VisitPdfControlSettings = {
  enabled: true,
  roles: ["crc", "cra"],
  sites: [],
  updatedBy: "ADMIN",
  updatedAt: "",
};

export const loadVisitPdfControls = (): Record<string, VisitPdfControlSettings> => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

export const loadVisitPdfControlsFor = (trial: string): VisitPdfControlSettings => {
  const all = loadVisitPdfControls();
  return all[trial] || all[baseTrialName(trial)] || { ...defaultSettings, roles: [...defaultSettings.roles] };
};

export const saveVisitPdfControls = (trial: string, settings: VisitPdfControlSettings) => {
  const all = loadVisitPdfControls();
  const base = baseTrialName(trial);
  if (base !== trial) delete all[base];
  all[trial] = settings;
  window.localStorage.setItem(storageKey, JSON.stringify(all));
};

export const visitPdfControlStatus = (trial: string, role: string, site: string): { allowed: boolean; reason: string } => {
  const settings = loadVisitPdfControlsFor(trial);
  if (!settings.enabled) {
    return { allowed: false, reason: "Visit PDF extraction and eTMF filing is switched off by the administrator for this trial." };
  }
  if (!settings.roles.includes(role)) {
    return { allowed: false, reason: "Visit PDF extraction and eTMF filing is not assigned to your role for this trial." };
  }
  if (settings.sites.length && !settings.sites.includes(site)) {
    return { allowed: false, reason: "Visit PDF extraction and eTMF filing is not enabled for this site for this trial." };
  }
  return { allowed: true, reason: "" };
};
