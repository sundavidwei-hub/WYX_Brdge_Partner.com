export type SopSection = {
  code: string;
  name: string;
  files: string[];
};

export const sopSections: SopSection[] = [
  {
    code: "ALL",
    name: "Complete SOP Library",
    files: ["CTOS_Bilingual_SOP_Library_Draft_v0.3.pdf"],
  },
  {
    code: "CLN",
    name: "Clinical Operations",
    files: [
      "CLN-001_Clinical_Study_Start-Up_Bilingual_Draft_v0.3.pdf",
      "CLN-002_Protocol_Development_and_Amendment_Control_Bilingual_Draft_v0.3.pdf",
      "CLN-003_Site_Feasibility_and_Selection_Bilingual_Draft_v0.3.pdf",
      "CLN-004_Site_Initiation_and_Activation_Bilingual_Draft_v0.3.pdf",
      "CLN-005_Informed_Consent_Process_Bilingual_Draft_v0.3.pdf",
      "CLN-006_Participant_Screening_and_Enrollment_Bilingual_Draft_v0.3.pdf",
      "CLN-007_Risk-Based_Clinical_Monitoring_Bilingual_Draft_v0.3.pdf",
      "CLN-008_Trial_Master_File_Management_Bilingual_Draft_v0.3.pdf",
      "CLN-009_Investigational_Product_Management_Bilingual_Draft_v0.3.pdf",
      "CLN-010_Site_Closeout_and_Study_Closure_Bilingual_Draft_v0.3.pdf",
    ],
  },
  {
    code: "CSV",
    name: "Computerized System Validation",
    files: [
      "CSV-001_Computerized_System_Validation_Lifecycle_Bilingual_Draft_v0.3.pdf",
      "CSV-002_User_Requirements_Specification_Bilingual_Draft_v0.3.pdf",
      "CSV-003_System_Configuration_Management_Bilingual_Draft_v0.3.pdf",
      "CSV-004_Validation_Testing_and_Evidence_Bilingual_Draft_v0.3.pdf",
      "CSV-005_Production_Release_Management_Bilingual_Draft_v0.3.pdf",
      "CSV-006_User_Access_Administration_Bilingual_Draft_v0.3.pdf",
      "CSV-007_Electronic_Signatures_Bilingual_Draft_v0.3.pdf",
      "CSV-008_Audit_Trail_Review_Bilingual_Draft_v0.3.pdf",
      "CSV-009_GxP_Data_Migration_Bilingual_Draft_v0.3.pdf",
      "CSV-010_Periodic_Review_of_Computerized_Systems_Bilingual_Draft_v0.3.pdf",
      // Not an SOP: this is the platform menu/navigation specification, filed with
      // the CSV series so the system's own documentation sits beside its validation
      // evidence instead of in someone's downloads folder.
      "CSV-011_Platform_Menu_and_Navigation_Specification_v1.2.pdf",
    ],
  },
  {
    code: "OPS",
    name: "Technology Operations",
    files: [
      "OPS-001_Information_Security_Incident_Response_Bilingual_Draft_v0.3.pdf",
      "OPS-002_Backup_Restore_and_Disaster_Recovery_Bilingual_Draft_v0.3.pdf",
      "OPS-003_Vulnerability_and_Patch_Management_Bilingual_Draft_v0.3.pdf",
      "OPS-004_Security_Logging_and_Monitoring_Bilingual_Draft_v0.3.pdf",
      "OPS-005_Encryption_and_Cryptographic_Key_Management_Bilingual_Draft_v0.3.pdf",
      "OPS-006_Privacy_and_Personal_Data_Protection_Bilingual_Draft_v0.3.pdf",
      "OPS-007_Data_Retention_Archiving_and_Secure_Disposal_Bilingual_Draft_v0.3.pdf",
      "OPS-008_Third-Party_Cloud_and_SaaS_Service_Governance_Bilingual_Draft_v0.3.pdf",
      "OPS-009_Business_Continuity_Management_Bilingual_Draft_v0.3.pdf",
      "OPS-010_System_Decommissioning_and_Data_Exit_Bilingual_Draft_v0.3.pdf",
    ],
  },
  {
    code: "PV",
    name: "Pharmacovigilance",
    files: [
      "PV-001_Adverse_Event_Intake_and_Triage_Bilingual_Draft_v0.3.pdf",
      "PV-002_Serious_Adverse_Event_Management_Bilingual_Draft_v0.3.pdf",
      "PV-003_Individual_Case_Safety_Report_Processing_Bilingual_Draft_v0.3.pdf",
      "PV-004_MedDRA_and_Drug_Coding_Bilingual_Draft_v0.3.pdf",
      "PV-005_Causality_and_Expectedness_Assessment_Bilingual_Draft_v0.3.pdf",
      "PV-006_Expedited_Safety_Reporting_Bilingual_Draft_v0.3.pdf",
      "PV-007_Aggregate_Safety_Reporting_Bilingual_Draft_v0.3.pdf",
      "PV-008_Safety_Signal_Management_Bilingual_Draft_v0.3.pdf",
      "PV-009_Safety_Data_Reconciliation_Bilingual_Draft_v0.3.pdf",
      "PV-010_Safety_Literature_Surveillance_Bilingual_Draft_v0.3.pdf",
    ],
  },
  {
    code: "QMS",
    name: "Quality Management",
    files: [
      "QMS-001_Control_of_Documents_and_Records_Bilingual_Draft_v0.3.pdf",
      "QMS-002_Personnel_Training_and_Qualification_Bilingual_Draft_v0.3.pdf",
      "QMS-003_Deviation_and_Nonconformance_Management_Bilingual_Draft_v0.3.pdf",
      "QMS-004_Corrective_and_Preventive_Action_Bilingual_Draft_v0.3.pdf",
      "QMS-005_GxP_Change_Control_Bilingual_Draft_v0.3.pdf",
      "QMS-006_Quality_Risk_Management_Bilingual_Draft_v0.3.pdf",
      "QMS-007_Internal_Quality_Audits_Bilingual_Draft_v0.3.pdf",
      "QMS-008_Management_Review_of_the_Quality_System_Bilingual_Draft_v0.3.pdf",
      "QMS-009_Supplier_Qualification_and_Oversight_Bilingual_Draft_v0.3.pdf",
      "QMS-010_Customer_Complaint_Handling_Bilingual_Draft_v0.3.pdf",
    ],
  },
];

export function sopLabel(filename: string) {
  if (filename === "CTOS_Bilingual_SOP_Library_Draft_v0.3.pdf") {
    return "CTOS Complete Bilingual SOP Library";
  }
  return filename
    .replace("_Bilingual_Draft_v0.3.pdf", "")
    .replace(/\.pdf$/i, "")
    .replaceAll("_", " ")
    .replace("-", " · ");
}
