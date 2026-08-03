# WYX Mac Mini Pilot Deployment

This package prepares a controlled local WYX pilot environment. It does not by itself constitute regulatory approval or completed CSV validation.

## Project and data locations

- Application source: the `wyx-company-website` project folder.
- Deployment package: `deployment/mac-mini`.
- Active database and document data: `/Users/Shared/WYX-Clinical-Data`.
- Local encrypted backups: `/Users/Shared/WYX-Clinical-Backups`.
- iCloud: source copies, validation documents, and encrypted backup archives only.

Never place the active PostgreSQL or object-storage directories in iCloud Drive, Dropbox, OneDrive, a NAS synchronization folder, or Time Machine working storage.

## Mac Mini prerequisites

1. Dedicated Apple Silicon Mac Mini, FileVault enabled.
2. A UPS with safe-shutdown support.
3. Docker Desktop installed and started.
4. A private VPN or zero-trust access service.
5. No public port forwarding for SSH, PostgreSQL, MinIO, or the WYX application.
6. Separate named administrator and service accounts.
7. macOS firewall enabled and remote administration restricted.

## Initial setup

1. Copy `.env.example` to `.env`.
2. Set the region to either `CN` or `US`; never combine identifiable regional data.
3. Replace every placeholder password and secret.
4. Create the backup passphrase file outside the project and protect it with file mode 600.
5. Store a sealed offline copy of that passphrase separately.
6. Run `scripts/bootstrap.sh`.
7. Install the internal Caddy certificate on authorized devices only.
8. Complete IQ, OQ, PQ, UAT, RTM, security review, backup restoration, training, and QA release before real participant data.

## Backup workflow

- `scripts/backup.sh` creates a database dump and document archive, encrypts the package, and generates a SHA-256 checksum.
- `scripts/restore-test.sh` verifies the checksum, decrypts the package, and verifies both the database and document payloads.
- `scripts/copy-backup-to-icloud.sh` copies only the encrypted archive and checksum to an explicitly supplied iCloud folder.
- A successful archive check is not a full operational restore. Perform scheduled restoration into an isolated test environment and document the result.

## iCloud workflow

Use `scripts/copy-project-to-icloud.sh` to copy the application source, deployment package, SOPs, and validation documentation. The script excludes secrets, build products, and local runtime data.

Use iCloud as a transport and secondary encrypted-copy location—not as the live clinical database, sole backup, or validated high-availability service.

## Pilot release gate

Real participant data are prohibited until every critical item in `validation/PILOT_RELEASE_CHECKLIST.md` is approved. Browser `localStorage` remains demonstration-only until the application data service is connected to PostgreSQL and server-side identity and permissions are verified.

