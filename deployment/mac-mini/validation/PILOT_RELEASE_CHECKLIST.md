# WYX Controlled Pilot Release Checklist

No real participant data may be entered until QA marks every critical item complete.

## Governance

- [ ] Intended use and pilot scope approved
- [ ] Sponsor, investigator, WYX, vendor, and service-provider responsibilities documented
- [ ] Trial region is exactly one of CN or US
- [ ] Data-flow and data-residency assessment approved
- [ ] Privacy impact assessment and informed-consent data use reviewed

## Validation

- [ ] URS approved
- [ ] Functional and configuration specifications approved
- [ ] Risk assessment approved
- [ ] RTM complete
- [ ] IQ executed and approved
- [ ] OQ executed and approved
- [ ] PQ/UAT executed by representative roles
- [ ] Deviations resolved or formally accepted
- [ ] Validation summary and QA release approved

## Security and access

- [ ] Individual accounts; no shared accounts
- [ ] MFA verified
- [ ] Trial/site/role permissions tested
- [ ] Administrator cannot edit clinical data
- [ ] Assigned CRC scope tested
- [ ] Account suspension and termination tested
- [ ] Session timeout and failed-login controls tested
- [ ] Private VPN/zero-trust access verified
- [ ] External penetration and vulnerability review completed

## Data integrity

- [ ] Authoritative records are server-side, not browser localStorage
- [ ] Audit history is append-only and exportable
- [ ] Original/new values and change reasons verified
- [ ] Query lifecycle verified
- [ ] Electronic-signature meaning and record binding verified
- [ ] Freeze, unfreeze, lock, and controlled unlock verified
- [ ] Human-readable and electronic copies verified

## Operations

- [ ] UPS shutdown test passed
- [ ] Network outage contingency tested
- [ ] SAE and IWRS downtime procedures approved
- [ ] Monitoring and alert routing tested
- [ ] Backup schedule active
- [ ] Encrypted off-site backup verified
- [ ] Full isolated restoration test passed
- [ ] RPO and RTO accepted
- [ ] Cold-spare restoration tested

## Trial readiness

- [ ] CRF completion guideline approved
- [ ] Pre-launch cross-functional CRF review complete
- [ ] CDASH/SDTM/terminology version register approved
- [ ] Protocol-to-CRF-to-dataset traceability complete
- [ ] Edit checks and visit windows tested
- [ ] EDC–PV and EDC–IWRS reconciliation tested
- [ ] SOPs effective and all training current
- [ ] Principal Investigator and Sponsor release approvals recorded

