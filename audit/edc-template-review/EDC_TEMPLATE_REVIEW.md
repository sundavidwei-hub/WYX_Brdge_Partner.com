# WYX EDC Template Review

## Scope

Review of the current WYX EDC navigation and CRF work page against the supplied
DeepSeek structure for study HLX10-010-MSI201. This is an advisory review only;
no production implementation was performed.

## Verdict

The DeepSeek document is a useful study-specific CRF inventory, but it should
not be adopted directly as the universal WYX EDC template. WYX should use a
metadata-driven core template with protocol modules and a Schedule of
Activities engine. The 121 listed forms should become reusable form definitions
and protocol assignments, not hard-coded navigation entries.

## Recommended Navigation

1. Trial
2. Country or region, when authorized
3. Site
4. Subject
5. Subject Overview
6. Screening
7. Treatment
8. End of Treatment
9. Safety Follow-up
10. Survival Follow-up
11. Unscheduled Visits
12. Post-treatment Therapy
13. Study End
14. Subject Logs

Subject Logs should contain Medical History, Baseline Conditions, Adverse
Events, Concomitant Medications, Non-drug Therapies, Protocol Deviations,
Comments, Queries, and Audit Trail. Oncology trials can add Tumor History,
Prior Oncology Treatment, Lesion Tracking, Tumor Assessment, and Efficacy
Assessment.

## Core Template

Every trial should inherit:

- Subject identification and demographics
- Informed consent
- Inclusion and exclusion criteria
- Medical Monitor eligibility workflow
- Medical history and baseline conditions
- Adverse events with SAE/SUSAR conditional fields
- Concomitant medications and non-drug therapies
- Disposition, death, and study-end forms
- Queries, comments, signatures, audit trail, status, and locking
- Scheduled, unscheduled, missed, and additional visit handling

## Protocol Modules

Add only when configured:

- Oncology: tumor history, prior anticancer therapy, RECIST/iRECIST, lesions
- Laboratory: hematology, chemistry, coagulation, urinalysis, serology
- Cardiac: ECG, echocardiogram, cardiac markers, NYHA
- Biosamples: PK, ADA, biomarkers
- Patient-reported outcomes: EORTC QLQ-C30 and EQ-5D-5L
- Treatment: study drug administration, dose modification, dispensing

## Critical Data Rules

- Store stable identifiers for study, site, subject, visit, form, group, item,
  codelist, and record instance.
- Do not reuse an OID for different meanings; correct ambiguous or malformed
  OIDs before build.
- Separate form definition from form instance and protocol schedule.
- Version metadata so an amendment never silently changes previously entered
  data.
- Preserve old values, new values, reason, user, role, timestamp, and signature
  context in the audit trail.
- Use explicit missing-data reasons instead of blanks.
- Store source units and standardized units for laboratory and dose data.
- Use controlled terminology aligned with CDISC where appropriate.
- Make auto-calculations traceable and versioned.
- Block eligibility submission until all required inclusion and exclusion items
  are answered.
- Prevent Medical Monitor approval while eligibility queries remain open.
- Trigger IWRS only after signed eligibility approval.
- Synchronize only SAE and SUSAR cases to PV; retain the cross-system linkage.

## Current UX Findings

- The site → subject → visit hierarchy is a strong starting point.
- The current three-folder subject model is too shallow for full protocols.
- The Demographics page currently shows generic screening-completion fields
  rather than demographic data.
- Form state lacks visible missing, incomplete, query, reviewed, signed, frozen,
  and locked indicators.
- The home page exposes subject-level log creation outside a selected subject,
  which risks incorrect context.
- The navigation needs role-aware actions, visit windows, overdue markers, and
  compact status badges.

## Recommended Delivery Order

1. Metadata model, permissions, audit trail, and versioning.
2. Site/subject navigation and subject overview.
3. New subject, demographics, I/E, Medical Monitor approval, IWRS handoff.
4. Core longitudinal logs.
5. Schedule of Activities visit generator.
6. Oncology and other protocol modules.
7. Edit checks, queries, signatures, freeze/lock, exports, and CRF completion
   guidelines.

## Evidence

- `01-edc-site-overview.png`
- `02-subject-visit-groups.png`
- `03-current-demographics-crf.png`

Screenshot review cannot confirm keyboard behavior, contrast ratios, assistive
technology output, persistence, audit-trail integrity, or regulatory
compliance. Those require implementation and validation testing.
