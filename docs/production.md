# Production server

The production server is set up like the test server (see `server-setup.md`), with a few
differences. Everything here was rehearsed on the test server first.
**Never paste passwords, API keys or private keys into chat, issues or code.**

## Addresses

| DNS record (A) | Used for |
| --- | --- |
| `api.wasl.com.ly` | API (the store builds of the apps use it) |
| `admin.wasl.com.ly` | Staff dashboard |
| `wasl.com.ly` | Customer pages: pin link, tracking, privacy policy, terms. Short, for the SMS |

## Server

A VPS with 4 vCPU, 8 GB RAM and 80 GB disk or more (Ubuntu 24.04), separate from the test server.

```bash
WASLY_ENV=production WASLY_SSH_KEY="ssh-ed25519 AAAA...your line..." bash bootstrap.sh
```

The script writes `/opt/wasly/.env` with `WASLY_ENV=production`, long random passwords, and empty
values to fill in: the Resala key and sender name, the super admin's phone, the Google Maps key,
the map tile provider and the off-site backup storage. Then check:

```bash
/opt/wasly/production-check.sh
```

It lists each item as ok, WARN or FAIL. A production deploy stops on any FAIL.

### Decided 9 December 2026: the test server becomes the launch server

There is one server. Before the pilot it is upgraded at Libyan Spider (4 vCPU, 8 GB RAM, 80 GB
disk or more) and switched over, in this order:

1. A last copy of the test database is kept in `backups/` (and off-site), then the test data is
   cleared: the pilot starts with no test orders, users or money.
2. DNS: `api.wasl.com.ly`, `admin.wasl.com.ly` and `wasl.com.ly` point to the server; the
   `-test` names are removed once the new ones answer.
3. `/opt/wasly/.env`: `WASLY_ENV=production`, the production domains and CORS origins, a new
   JWT secret (everyone logs in again), `RESALA_TEST_MODE` off, the rotated Resala key.
4. GitHub: the automatic test deploy on every push is switched off (it would be refused anyway,
   because `deploy.sh` checks `WASLY_ENV`); updates go through *Deploy production* from then on.
   `UPTIME_URLS` gets the production addresses.
5. `production-check.sh` until "Ready.", then the production deploy and the smoke test.
6. The apps' preview builds pointed at the test server; the pilot uses production builds.

### 12 December 2026: step 1 done, the real addresses are live

DNS points `api`, `admin`, `wasl.com.ly` and `www` to the server. The task *Server task → switch*
(`infra/server/server-task.sh switch`) copied `.env` and the database, then set the real
addresses, with the old `-test` names kept as aliases (`API_ALIAS`, `ADMIN_ALIAS`, `TRACK_ALIAS`)
so apps already installed keep working. `www.wasl.com.ly` redirects to `wasl.com.ly`. The server
still says `WASLY_ENV=test`, so the automatic deploy on every push keeps working until step 2.

Step 2, launch mode, follows once these are done: the server upgrade, the login SMS code on
(Settings), the Resala sender name, off-site backups, and SSH root login off. For the last one,
in the Libyan Spider console logged in as root (the console still works afterwards):

```bash
echo 'PermitRootLogin no' > /etc/ssh/sshd_config.d/10-wasly.conf
sed -i 's/^PermitRootLogin yes/PermitRootLogin no/' /etc/ssh/sshd_config && systemctl reload ssh
```

Without a separate test server, every update is checked by CI and the e2e tests first, a database
copy is taken before each deploy, and *rollback* brings back the previous version in one step.

## GitHub

In the repository settings, **Environments → New environment → `production`**:

- *Required reviewers*: yourself, so each production deploy waits for your click.
- *Environment secrets*: `DEPLOY_HOST`, `DEPLOY_KNOWN_HOSTS` and `DEPLOY_SSH_KEY`, as printed by
  `bootstrap.sh`. Being environment secrets, they never reach the test deploy.

## Deploying

**Actions → Deploy production → Run workflow**, with the branch, tag or commit to deploy.

1. It refuses a commit without a green CI run.
2. It waits for your approval (Required reviewers).
3. On the server, `deploy.sh`:
   - refuses if the server's `.env` doesn't say `WASLY_ENV=production`. The test deploy
     likewise refuses a production server;
   - runs `production-check.sh`;
   - copies the database to `backups/predeploy-<commit>.dump` (the last 5 are kept);
   - keeps the running images as `:previous`;
   - starts the new version and waits until `/api/health` reports its commit.
4. `smoke.sh` opens every public page through HTTPS and checks the security headers.

**Rehearsal**: tick *Rehearsal on the test server* to run all of the above on the test server.
The production check then only reports and doesn't stop the deploy.

## Going back

**Run workflow** with *action: rollback*: the images from before the last deploy start again.
Database changes are not undone. They only ever add tables and columns, so the older version
runs on them. To also restore the data from before the deploy, use the matching
`backups/predeploy-<commit>.dump` with the steps in `restore-test.sh`.

## The apps

- Store builds: `eas build --profile production`. `eas.json` points them to `api.wasl.com.ly` and
  `wasl.com.ly`.
- Over-the-air updates: `eas update --channel production --environment production`. The
  production environment on expo.dev holds the same two addresses (`EXPO_PUBLIC_API_URL`,
  `EXPO_PUBLIC_TRACK_URL`).

## Watching it

- **From outside:** the *Uptime* workflow checks the sites every 10 minutes and opens an
  `outage` issue when one stops answering (GitHub emails the owner), then closes it on recovery.
  It watches the test server until the `UPTIME_URLS` repository variable lists other addresses:
  at launch set it to `https://api.wasl.com.ly/api/health https://admin.wasl.com.ly/login https://wasl.com.ly/`.
- **From inside:** the API checks errors, stuck orders, backups, the off-server copy and the
  restore test every two minutes. The super admin gets an SMS when one goes wrong, a reminder
  every few hours while it stays wrong, and one when it clears. The dashboard shows a red line
  on every page, and the Error log page holds the checks and their limits.
- **Each week:** the Pilot targets page holds the plan's nine targets; each Saturday morning the
  finished week is saved and the super admin gets its summary by SMS.

## On launch day

1. In the dashboard, the Setup list shows no open item.
2. `production-check.sh` says "Ready."
3. Deploy, then log in to the dashboard with the super admin's phone.
4. Place one real order from the seller app to yourself, and follow it to delivery.
5. Set `UPTIME_URLS` to the production addresses (see *Watching it*).
