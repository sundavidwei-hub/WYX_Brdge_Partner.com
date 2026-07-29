import { wyxEdcTemplate } from "./edc-template";

export type EdcVisitGroup = {
  name: string;
  forms: string[];
};

export type EdcSubject = {
  id: string;
  status: "Screening" | "Eligible" | "On Treatment" | "Follow-up";
  visits: EdcVisitGroup[];
};

export type EdcSite = {
  code: string;
  name: string;
  subjects: EdcSubject[];
};

const standardVisits: EdcVisitGroup[] = [
  {
    name: "Screen",
    forms: ["Demographics", "Inclusion / Exclusion", "Medical Monitor Eligibility"],
  },
  {
    name: "Treatment Visits",
    forms: ["Cycle 1 Day 1", "Cycle 2 Day 1", "Cycle 3 Day 1"],
  },
  {
    name: "Follow-up Visits",
    forms: ["30-Day Safety Follow-up", "Survival Follow-up"],
  },
];

const subject = (id: string, status: EdcSubject["status"]): EdcSubject => ({
  id,
  status,
  visits: standardVisits,
});

const templateVisits: EdcVisitGroup[] = wyxEdcTemplate.map(group=>({
  name: group.name,
  forms: group.forms.map(form=>`${String(form.id).padStart(3,"0")} · ${form.name}`),
}));

const wyxTemplateSites: EdcSite[] = [
  {
    code: "WYX Template",
    name: "Reusable protocol visit and CRF library",
    subjects: [{
      id: "Protocol Visit Library",
      status: "Eligible",
      visits: templateVisits,
    }],
  },
];

const ealSites: EdcSite[] = [
  {
    code: "Site 101",
    name: "Shanghai Central Hospital",
    subjects: [
      subject("EAL-101-001", "On Treatment"),
      subject("EAL-101-002", "Eligible"),
      subject("EAL-101-003", "Screening"),
    ],
  },
  {
    code: "Site 102",
    name: "Beijing Oncology Center",
    subjects: [
      subject("EAL-102-001", "Follow-up"),
      subject("EAL-102-002", "On Treatment"),
    ],
  },
  {
    code: "Site 201",
    name: "US Clinical Research Center",
    subjects: [
      subject("EAL-201-001", "On Treatment"),
      subject("EAL-201-002", "Screening"),
      subject("EAL-201-003", "Eligible"),
    ],
  },
];

const wyx301Sites: EdcSite[] = [
  {
    code: "Site 301",
    name: "WYX-301 China Clinical Center",
    subjects: [
      subject("WYX301-301-001", "On Treatment"),
      subject("WYX301-301-002", "Screening"),
    ],
  },
  {
    code: "Site 401",
    name: "WYX-301 US Clinical Center",
    subjects: [
      subject("WYX301-401-001", "Eligible"),
    ],
  },
];

export const edcSitesByTrial: Record<string, EdcSite[]> = {
  WYX: wyxTemplateSites,
  "EAL-HCC-001": ealSites,
  "WYX-301": wyx301Sites,
};
