# MacBook Air standby server (automatic watchdog failover)

The Mac mini remains the primary origin. The Air keeps a current build and a
watchdog that takes over the shared Cloudflare tunnel only when the mini is
confirmed down, then returns it when the mini is back.

## Topology

- One Cloudflare tunnel: `eeee4991-379e-45f5-aa1d-fab8e6643d60`.
- Its config routes `wyxbionexus.com` and `www` to `:3000`, `training.` to `:3001`.
- **Only one connector should be active at a time.** Two active connectors with
  different content caused the earlier stale-origin incident. The Air uses the
  separate label `com.wyx.tunnel-standby`, owned solely by the watchdog. Do not
  enable the primary label `com.wyx.tunnel` on the Air.

## Failover logic

`backup-watchdog.sh` runs every 30 s:

1. Probe `http://$MINI_HOST:3000/api/offline-sync` on the mini.
2. After 3 consecutive failures (~90 s), start the Air's web + training services,
   then start `com.wyx.tunnel-standby`. Role becomes `active`.
3. After 2 consecutive successful probes, stop the standby connector. Role returns
   to `standby`; the mini serves the tunnel again.

State and logs are under `/Users/Shared/WYX-Backup/` (`role`, `fails`, `ups`,
`watchdog.log`). `X-WYX-Origin` is a static header and is not used for detection.

## Setup on the Air (one time)

1. Ensure the current source is on GitHub (push from the mini), then on the Air:

   ```sh
   deployment/mac-air-backup/sync-source.sh
   ```

2. Install the agents:

   ```sh
   deployment/mac-air-backup/install-backup.sh
   ```

3. Verify these exist on the Air before relying on failover:
   - `/Users/Shared/WYX-Tunnel/bin/cloudflared`
   - `/Users/Shared/WYX-Tunnel/config.yml` (tunnel ID above, same ingress)
   - `/Users/davidsun/.cloudflared/eeee4991-...json` (credentials)
   - `/Users/davidsun/Documents/WYX Systems/vtraining-clone` + its seeded DB
   - `/Users/Shared/WYX-Backup/backup.env` with the mini's current LAN IP

## Keeping the Air current

Source changes must be pushed from the mini, then the Air refreshed. While the
mini is up, run `sync-source.sh` after each push (or add it to a scheduled job).
Runtime state not in Git (`platform-access.json`, `site-content.json`, CTMS
SQLite data) is not copied by this toolkit — for a real failover of working data,
add a state-replication step; for the demo/synthetic system the static build is
sufficient.

## Test procedure

1. With the mini up: `launchctl print gui/$(id -u)/com.wyx.backup-watchdog`,
   confirm role is `standby` and the public site still returns mini content.
2. Shut down the mini (or stop `com.wyx.web` and `com.wyx.tunnel`).
3. Wait ~90 s. Confirm `role` becomes `active`, the standby connector is loaded,
   and the public site still returns 200.
4. Start the mini. Wait ~60 s. Confirm `role` returns to `standby` and only the
   mini's connector is running.
