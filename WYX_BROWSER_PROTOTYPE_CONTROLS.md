# WYX Browser-Storage Compliance Controls

## Current implementation

The WYX demonstration implements trial-scoped browser persistence for:

- CSV and release-readiness tracking
- role training and access status
- append-only control-action history
- controlled query lifecycle
- cross-system reconciliation status
- database review, clean, freeze, signature, lock, and archive states
- electronic-signature workflow simulation
- CRF and configuration change control
- risk-signal monitoring
- manual backup and restoration-drill records
- CRF completion guidelines and pre-launch cross-functional review lists
- recoverable AE/SAE soft deletion and restoration

## Mandatory production replacement

Browser `localStorage` is temporary prototype storage and is not an authoritative clinical record. Before production use, replace it with:

1. Separate validated US and China transactional databases.
2. Individual identity, MFA, account lifecycle, and server-enforced authorization.
3. Append-only, immutable server audit storage.
4. Validated electronic signatures bound to record versions.
5. Server-side query, correction, freeze, lock, and archival enforcement.
6. Encrypted regional backups with tested restoration.
7. Pseudonymized, approved global aggregation with no automatic identifiable-data transfer.
8. CSV documentation, traceability, IQ/OQ/PQ evidence, SOPs, and training records.

## Migration rule

Every browser key is trial-scoped. Production APIs should retain the same business identifiers—trial, region, site, subject, visit, form, field, record, role, action, reason, timestamp, and version—so prototype records can be mapped without weakening access or audit controls.
