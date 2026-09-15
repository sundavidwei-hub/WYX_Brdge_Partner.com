# WYX Mac mini Backup Server — Start Here

## Where the project appears on the Mac mini

Sign the Mac mini into the same Apple ID and enable **iCloud Drive**. After synchronization, the project should appear in Finder under:

`iCloud Drive/WYX Systems/wyx-company-website`

The deployment package is:

`iCloud Drive/WYX Systems/wyx-company-website/deployment/mac-mini`

Wait until Finder shows that the entire `wyx-company-website` folder is downloaded. Choose **Download Now** if macOS displays a cloud icon.

## Important operating rule

iCloud contains the application source and encrypted backup copies. Do not run PostgreSQL, document storage, or other live clinical data directly inside iCloud Drive. The supplied deployment creates active data under `/Users/Shared/WYX-Clinical-Data` and backups under `/Users/Shared/WYX-Clinical-Backups`.

## Starting the backup server

1. Install and start Docker Desktop on the Mac mini.
2. Copy `deployment/mac-mini/.env.example` to `deployment/mac-mini/.env`.
3. Replace every `REPLACE_WITH` value with a strong unique secret.
4. Create `/Users/Shared/WYX-Secrets/backup-passphrase`, place a strong backup passphrase in it, and restrict access to the server administrator.
5. Run `deployment/mac-mini/scripts/bootstrap.sh` from the downloaded project copy.
6. Run `deployment/mac-mini/scripts/healthcheck.sh` and confirm that all checks pass.

Do not use real participant data until server-side authentication, database persistence, validation, UAT, security review, backup restoration testing, training, and QA approval are complete.

## Using ChatGPT on the Mac mini

ChatGPT in a normal web browser can explain the setup, but it cannot automatically operate files or start services on the Mac mini. For direct local project access, use the Codex desktop application on the Mac mini and open the synchronized `wyx-company-website` folder as its workspace. Alternatively, upload a specific non-sensitive file to ChatGPT when requesting review. Never upload passwords, `.env` files, participant information, or unencrypted clinical backups.

## Backup-server role

Keep the MacBook Air as the current primary demo server until a controlled failover test is completed. The Mac mini should initially be a warm backup:

- project source synchronized through iCloud;
- active runtime data stored locally outside iCloud;
- encrypted backup archives copied to the approved destination;
- service health checked regularly;
- DNS switched only during an authorized and tested failover.
