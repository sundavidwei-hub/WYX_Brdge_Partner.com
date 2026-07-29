export type EdcTemplateForm = {
  id: number;
  name: string;
};

export type EdcTemplateGroup = {
  name: string;
  shortName: string;
  forms: EdcTemplateForm[];
};

const numbered = (start: number, names: string[]): EdcTemplateForm[] =>
  names.map((name, index) => ({ id: start + index, name }));

export const wyxEdcTemplate: EdcTemplateGroup[] = [
  {
    name: "Subject-Level Logs",
    shortName: "Subject Logs",
    forms: numbered(122, [
      "Medical History Log",
      "Current Medical Conditions with CTCAE Grade",
      "Adverse Event Log",
      "Medication Log",
      "Non-Drug Therapy Log",
      "Previous Oncology Treatment Log",
      "Tumor Assessment Log",
      "Subsequent Therapy Log",
    ]),
  },
  {
    name: "Screening",
    shortName: "Screening",
    forms: numbered(1, [
      "Informed Consent",
      "Informed Consent – Biomarker",
      "Subject Identification",
      "Demographics",
      "Medical History",
      "Family History",
      "Allergy History",
      "Substance Abuse History",
      "Tumor History",
      "Prior Surgery",
      "Prior Radiotherapy",
      "Prior Chemotherapy – Drugs",
      "Prior Chemotherapy – Regimens",
      "Prior Other Therapy",
      "Physical Examination",
      "Vital Signs",
      "ECOG Performance Status",
      "12-Lead ECG",
      "Echocardiogram",
      "Hematology",
      "Serum Chemistry",
      "Coagulation",
      "Urinalysis",
      "24-Hour Urine Protein",
      "Pregnancy Test",
      "Viral Serology",
      "HBV DNA Test",
      "HCV RNA Test",
      "Thyroid Function Test",
      "Cardiac Function Markers",
      "Tumor Assessment – Target Lesions",
      "Tumor Assessment – Non-Target Lesions",
      "Tumor Assessment – New Lesions",
      "Efficacy Assessment",
      "Eligibility Criteria",
      "Eligibility Submission Workflow",
      "Medical Monitor Eligibility Review",
    ]),
  },
  {
    name: "Treatment Cycles",
    shortName: "Treatment",
    forms: numbered(36, [
      "Visit Date",
      "Physical Examination",
      "Vital Signs",
      "ECOG Performance Status",
      "12-Lead ECG",
      "Echocardiogram",
      "Hematology",
      "Serum Chemistry",
      "Coagulation",
      "Urinalysis",
      "24-Hour Urine Protein",
      "Pregnancy Test",
      "Viral Serology",
      "HBV DNA Test",
      "HCV RNA Test",
      "Thyroid Function Test",
      "Cardiac Function Markers",
      "PK Sample Collection",
      "ADA Sample Collection",
      "Biomarker",
      "Study Drug Administration",
      "Cycle End",
      "Adverse Events",
      "Prior / Concomitant Medications",
      "Prior / Concomitant Non-Drug Therapies",
      "EORTC QLQ-C30",
      "EQ-5D-5L",
      "Drug Dispensing",
    ]),
  },
  {
    name: "End of Treatment",
    shortName: "End of Treatment",
    forms: numbered(64, ["Visit Date", "End of Treatment Summary"]),
  },
  {
    name: "Safety Follow-up",
    shortName: "Safety Follow-up",
    forms: numbered(66, [
      "Visit Date",
      "Physical Examination",
      "Vital Signs",
      "ECOG Performance Status",
      "12-Lead ECG",
      "Hematology",
      "Serum Chemistry",
      "Coagulation",
      "Urinalysis",
      "24-Hour Urine Protein",
      "Pregnancy Test",
      "Viral Serology",
      "HBV DNA Test",
      "HCV RNA Test",
      "Thyroid Function Test",
      "Cardiac Function Markers",
      "PK Sample Collection",
      "ADA Sample Collection",
      "Adverse Events",
      "Prior / Concomitant Medications",
      "Prior / Concomitant Non-Drug Therapies",
    ]),
  },
  {
    name: "Survival Follow-up",
    shortName: "Survival Follow-up",
    forms: numbered(87, ["Survival Status"]),
  },
  {
    name: "Unscheduled Visit",
    shortName: "Unscheduled",
    forms: numbered(88, [
      "Visit Date",
      "Unscheduled Visit Procedures",
      "Physical Examination",
      "Vital Signs",
      "ECOG Performance Status",
      "12-Lead ECG",
      "Echocardiogram",
      "Hematology",
      "Serum Chemistry",
      "Coagulation",
      "Urinalysis",
      "24-Hour Urine Protein",
      "Pregnancy Test",
      "Viral Serology",
      "HBV DNA Test",
      "HCV RNA Test",
      "Thyroid Function Test",
      "Cardiac Function Markers",
      "PK Sample Collection",
      "ADA Sample Collection",
      "Biomarker PD-L1",
      "Biomarker MSI / TMB",
      "NYHA Classification",
      "Pancreatic Enzymes",
      "Adverse Events",
      "Prior / Concomitant Medications",
      "Other Tests",
    ]),
  },
  {
    name: "Post-Treatment Subsequent Therapies",
    shortName: "Post-Treatment",
    forms: numbered(115, [
      "Subsequent Radiotherapy",
      "Subsequent Surgery",
      "Subsequent Chemotherapy – Drugs",
      "Subsequent Chemotherapy – Regimens",
      "Subsequent Other Therapy",
      "Death Information",
    ]),
  },
  {
    name: "Study End",
    shortName: "Study End",
    forms: numbered(121, ["Study End"]),
  },
];

export const wyxEdcTemplateFormCount = wyxEdcTemplate.reduce(
  (total, group) => total + group.forms.length,
  0,
);

export function wyxTemplateFields(formName: string): string[] {
  if (formName === "Demographics") {
    return ["Date of Birth", "Age (auto-calculated)", "Sex at Birth", "Ethnicity", "Other Ethnicity", "Re-screened?", "Original Subject ID"];
  }
  if (formName === "Eligibility Criteria") {
    return ["Criterion Type", "Criterion Number", "Protocol Criterion Text", "Criterion Met? Yes / No", "CRC Comment", "Medical Monitor Review"];
  }
  if (formName.includes("Medical History")) {
    return ["Any Medical History?", "History Term", "CTCAE Grade", "Start Date", "Ongoing?", "End Date", "Comments"];
  }
  if (formName.includes("Adverse Events")) {
    return ["Any AE?", "AE Term", "CTCAE Grade", "Serious?", "SAE Type", "Start Date", "Ongoing?", "End Date", "Relationship to Study Drug", "Action Taken", "Outcome", "Comments"];
  }
  if (formName.includes("Concomitant Medications")) {
    return ["Any Medication?", "Medication Name", "Indication", "Dose", "Dose Unit", "Frequency", "Route", "Start Date", "Ongoing?", "End Date", "Linked AE / Medical History"];
  }
  if (formName.includes("Tumor Assessment")) {
    return ["Assessment Performed?", "Assessment Date", "Lesion Number", "Lesion Site", "Assessment Method", "Longest Diameter (mm)", "Short Diameter (mm)", "Response", "Not Evaluable Reason"];
  }
  if (formName === "Vital Signs") {
    return ["Assessment Performed?", "Assessment Date", "Height (cm)", "Weight (kg)", "BMI (auto-calculated)", "Systolic BP", "Diastolic BP", "Pulse", "Temperature", "Respiratory Rate"];
  }
  if (["Hematology","Serum Chemistry","Coagulation","Urinalysis"].includes(formName)) {
    return ["Sample Collected?", "If No, Reason", "Collection Date", "Collection Time", "Laboratory Name", "Test Result", "Original Unit", "Reference Range", "Clinical Significance"];
  }
  if (formName === "Study Drug Administration") {
    return ["Drug Name", "Planned Dose", "Actual Dose", "Start Date / Time", "End Date / Time", "Action Taken", "Reason for Action", "Linked AE"];
  }
  if (formName === "Survival Status") {
    return ["Follow-up Type", "Follow-up Date", "Subject Status", "Date Last Known Alive", "New Anticancer Therapy?", "Therapy Type", "Therapy Start Date"];
  }
  return ["Performed / Applicable?", "Assessment or Event Date", "Result / Status", "If Not Done, Reason", "Clinical Significance", "Comments"];
}
