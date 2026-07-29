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
    name: "Subject-Level Logs",
    forms: [
      "Medical History Log",
      "Current Medical Conditions with CTCAE Grade",
      "Medication Log",
      "Adverse Event Log",
      "Non-Drug Therapy Log",
      "Previous Oncology Treatment Log",
      "Subsequent Therapy Log",
      "Tumor Assessment Log",
    ],
  },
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

const ealRoutineForms = [
  "Visit Date",
  "Vital Signs",
  "Physical Examination",
  "ECOG Performance Status",
  "CBC / Hematology",
  "Serum Chemistry",
  "Coagulation",
  "Urinalysis / Stool Routine",
  "Lab Report Upload & Verification",
  "12-Lead ECG",
  "Concomitant Medication Review",
];

const ealVisit = (name: string, additionalForms: string[] = []): EdcVisitGroup => ({
  name,
  forms: [...ealRoutineForms, ...additionalForms],
});

const ealProtocolVisits: EdcVisitGroup[] = [
  {
    name: "Subject-Level Logs",
    forms: [
      "Medical History Log",
      "Current Medical Conditions with CTCAE Grade",
      "Medication Log",
      "Previous Oncology Treatment Log",
      "Adverse Event Log",
      "Serious Adverse Event Details",
      "Non-Drug Therapy Log",
      "Tumor Assessment Log",
      "Subsequent Therapy Log",
    ],
  },
  {
    name: "Screening (D-21 to D-1)",
    forms: [
      "Informed Consent",
      "Demographics",
      "Inclusion / Exclusion Criteria",
      "Medical Monitor Eligibility",
      "Medical History",
      "Height and Weight",
      ...ealRoutineForms.slice(1),
      "AFP",
      "HBV Panel / HBV DNA",
      "HCV Antibody / HCV RNA",
      "HIV / Syphilis Antibody",
      "Serum Pregnancy Test",
      "Antinuclear Antibody",
      "Child-Pugh Classification",
      "Tumor Imaging Assessment",
      "Clinical Stage",
    ],
  },
  ealVisit("W1D1 - Randomization", ["Randomization", "EAL Blood Collection"]),
  ealVisit("W1D2 - Radical Resection", ["Surgery Details", "Pathology / MVI"]),
  ealVisit("W1D7", ["EAL Blood Collection"]),
  ealVisit("W2D6", ["Resection Criteria Review", "EAL Blood Collection", "EAL Infusion"]),
  ealVisit("W3D5", ["EAL Blood Collection", "EAL Infusion"]),
  ealVisit("W4D4", ["Tumor Imaging Assessment", "TACE Procedure", "EAL Infusion"]),
  ealVisit("W5D3", ["EAL Blood Collection", "EAL Infusion"]),
  ealVisit("W7D1", ["EAL Blood Collection", "EAL Infusion"]),
  ealVisit("W8D6", ["AFP", "EAL Blood Collection", "EAL Infusion"]),
  ealVisit("W10D4", ["EAL Blood Collection", "EAL Infusion"]),
  ealVisit("W12D2", ["EAL Infusion"]),
  ealVisit("W13D4", ["EAL Blood Collection"]),
  ealVisit("W15D2", ["Tumor Imaging Assessment", "EAL Infusion"]),
  ealVisit("W16D4", ["EAL Blood Collection"]),
  ealVisit("W18D2", ["EAL Infusion"]),
  ealVisit("W19D4", ["EAL Blood Collection"]),
  ealVisit("W21D2", ["EAL Infusion"]),
  ealVisit("W22D4", ["EAL Blood Collection"]),
  ealVisit("W24D2", ["EAL Infusion"]),
  ealVisit("W26D4 - Extended Treatment", ["EAL Blood Collection"]),
  ealVisit("W28D2 - Extended Treatment", ["Tumor Imaging Assessment", "EAL Infusion"]),
  ealVisit("W30D4 - Extended Treatment", ["EAL Blood Collection"]),
  ealVisit("W32D2 - Extended Treatment", ["EAL Infusion"]),
  ealVisit("W34D4 - Extended Treatment", ["EAL Blood Collection"]),
  ealVisit("W36D2 - Extended Treatment", ["EAL Infusion"]),
  ealVisit("W38D4 - Extended Treatment", ["EAL Blood Collection"]),
  ealVisit("W40D2 - Extended Treatment", ["EAL Infusion"]),
  ealVisit("W42D4 - Extended Treatment", ["Tumor Imaging Assessment", "EAL Blood Collection"]),
  ealVisit("W44D2 - Extended Treatment", ["EAL Infusion"]),
  ealVisit("W46D4 - Extended Treatment", ["EAL Blood Collection"]),
  ealVisit("W48D2 - Extended Treatment", ["EAL Infusion"]),
  ealVisit("W50D4 - Extended Treatment", ["EAL Blood Collection"]),
  ealVisit("W52D2 - Extended Treatment", ["EAL Infusion"]),
  ealVisit("W54D4 - Extended Treatment", ["EAL Blood Collection"]),
  ealVisit("W56D2 - Extended Treatment", ["Tumor Imaging Assessment", "EAL Infusion"]),
  ealVisit("End of Treatment", ["Treatment Completion Status", "Reason Treatment Ended"]),
  ealVisit("Early Termination", ["Withdrawal / Termination Details", "Final Safety Assessment"]),
  ealVisit("Follow-up - Every 12 Weeks", ["Tumor Imaging Assessment", "Subsequent Anticancer Therapy"]),
  ealVisit("Survival Follow-up", ["Survival Status", "Subsequent Anticancer Therapy"]),
  ealVisit("End of Study", ["Study Completion Status", "Death Information"]),
  ealVisit("Unscheduled Visit", ["Reason for Unscheduled Visit", "Other Tests / Procedures"]),
];

const ealSubject = (id: string, status: EdcSubject["status"]): EdcSubject => ({
  id,
  status,
  visits: ealProtocolVisits,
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
      ealSubject("EAL-101-001", "On Treatment"),
      ealSubject("EAL-101-002", "Eligible"),
      ealSubject("EAL-101-003", "Screening"),
    ],
  },
  {
    code: "Site 102",
    name: "Beijing Oncology Center",
    subjects: [
      ealSubject("EAL-102-001", "Follow-up"),
      ealSubject("EAL-102-002", "On Treatment"),
    ],
  },
  {
    code: "Site 201",
    name: "US Clinical Research Center",
    subjects: [
      ealSubject("EAL-201-001", "On Treatment"),
      ealSubject("EAL-201-002", "Screening"),
      ealSubject("EAL-201-003", "Eligible"),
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
