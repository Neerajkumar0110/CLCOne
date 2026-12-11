# CLC CRM — VPS deployment (Hostinger, Ubuntu 22.04)

Target box: `srv1946469.hstgr.cloud` — **200.141.5.195**, SSH as `root`.
Runs on the **bare IP over HTTP** (no domain / HTTPS yet).

```
Browser ──80──> Nginx ──┬─ /            -> /var/www/clccrm/frontend/dist  (static React)
                        ├─ /api/        -> 127.0.0.1:8888  (Node/Express)
                        ├─ /public/     -> 127.0.0.1:8888  (uploads, OAuth callbacks, lead form)
                        ├─ /download/   -> 127.0.0.1:8888  (PDFs)
                        └─ /socket.io/  -> 127.0.0.1:8888
Node backend  ── MongoDB Atlas (already configured in backend/.env)
```

Backend process is managed by **PM2** (`clccrm-api`), auto-restarts on boot.

---

## One-time setup

### 1. Allow the VPS in MongoDB Atlas
Atlas → your project → **Network Access** → **Add IP Address** → `200.141.5.195`
(or `0.0.0.0/0` for now). Without this the backend cannot connect to the DB.

### 2. Get the setup kit onto the server

SSH in (Hostinger panel → *Web console*, or `ssh root@200.141.5.195`), then:

```bash
# public repo:
git clone -b main https://github.com/Neerajkumar0110/CLCOne.git /var/www/clccrm

# private repo — use a GitHub Personal Access Token (repo:read):
git clone -b main https://<TOKEN>@github.com/Neerajkumar0110/CLCOne.git /var/www/clccrm
```

### 3. Upload the backend env file
`backend/.env` is git-ignored, so copy your working local one up. From your laptop:

```bash
scp backend/.env root@200.141.5.195:/var/www/clccrm/backend/.env
```

`setup.sh` then force-sets these for this box (your secrets are kept):
`NODE_ENV=production`, `PORT=8888`, `OPENSSL_CONF=/dev/null`,
`PUBLIC_SERVER_FILE` / `APP_URL` = `http://200.141.5.195/`.

### 4. Run the setup script
```bash
bash /var/www/clccrm/deploy/vps/setup.sh
```
If you used a token in the clone URL, pass it again so future pulls work:
```bash
REPO_URL="https://<TOKEN>@github.com/Neerajkumar0110/CLCOne.git" \
  bash /var/www/clccrm/deploy/vps/setup.sh
```

It installs Node 22, Nginx, PM2; adds 2 GB swap; builds the frontend; wires
Nginx; starts the backend under PM2; opens ports 22 + 80 in UFW.

### 5. Verify
```bash
pm2 logs clccrm-api --lines 50          # "Express running → On PORT : 8888"
curl -s http://127.0.0.1:8888/api/      # JSON 404 = backend alive
```
Open **http://200.141.5.195/** and log in.

Also check Hostinger's own panel firewall (VPS → *Firewall*) allows inbound
**80/tcp** — it's open by default, but confirm if the page doesn't load.

---

## Updating after a code push

```bash
bash /var/www/clccrm/deploy/vps/deploy.sh
```
Pulls `main`, reinstalls deps, rebuilds the frontend, restarts PM2, reloads Nginx.

---

## Common operations

| Task | Command |
|---|---|
| Backend logs | `pm2 logs clccrm-api` |
| Restart backend | `pm2 restart clccrm-api` |
| Backend status | `pm2 status` |
| Nginx test + reload | `nginx -t && systemctl reload nginx` |
| Nginx error log | `tail -f /var/log/nginx/error.log` |
| Edit env then restart | `nano /var/www/clccrm/backend/.env && pm2 restart clccrm-api --update-env` |

---

## Backups & restore (spec §17/§18)

Nothing backed up this database automatically before — `deploy/vps/backup.sh`
does a daily `mongodump` and prunes anything older than 14 days.

```bash
chmod +x /var/www/clccrm/deploy/vps/backup.sh
crontab -e
# add:
0 2 * * * /var/www/clccrm/deploy/vps/backup.sh >> /var/log/clccrm-backup.log 2>&1
```

**The restore path is tested automatically every week** (a backup nobody has
ever restored is not a real backup) — `deploy/vps/restore-drill.sh` restores the
latest archive of lmsDb + coreDb into `<db>__restore_drill`, compares every
collection's count with live, drops the scratch DBs and reports the result:
```bash
chmod +x /var/www/clccrm/deploy/vps/restore-drill.sh
crontab -e
# add:
30 3 * * 0 /var/www/clccrm/deploy/vps/restore-drill.sh >> /var/log/clccrm-restore-drill.log 2>&1
```

Both scripts (and the load test below) write their outcome to
**LMS → Admin & Ops → Evidence** (OK / Failed / Stale cards), via
`backend/scripts/opsReport.cjs`.

### Load test (spec §20)

Read-only GETs, prints p50/p95/p99 + error rate and records it on Evidence.
Run outside class hours:
```bash
cd /var/www/clccrm/backend
node scripts/loadTest.cjs --base https://clcone.careerlabconsulting.com --concurrency 50 --requests 2000
# with a staff token, real LMS reads:
LOADTEST_TOKEN=... node scripts/loadTest.cjs --base https://clcone.careerlabconsulting.com --paths /api/lms/live-classes,/api/lms/admin/sm/dashboard
# monthly cron:  0 4 1 * * cd /var/www/clccrm/backend && node scripts/loadTest.cjs --base https://clcone.careerlabconsulting.com >> /var/log/clccrm-loadtest.log 2>&1
```

If the database is MongoDB Atlas rather than self-hosted, prefer Atlas's own
built-in continuous backups (Atlas project → **Backup**) where the plan
supports it — `backup.sh` still works as a second, independent copy either way.

## Staging environment

There is currently no separate staging deployment — every push to `main`
that's deployed here goes straight to what this VPS serves. Before a risky
change (a schema migration, a new background job, a payment-flow edit),
either:
- Spin up a second, smaller VPS running the same `setup.sh` against a
  separate MongoDB database (copy `backend/.env`, point `DATABASE` at a
  scratch cluster/db), or
- Run `npm run dev` locally against a scratch MongoDB Atlas database (fastest
  option, no second server needed).

Vercel's per-PR preview deployments (if that path is ever used instead of
this VPS) already give this for free — see the root `vercel.json`.

---

## Code Editor (OpenVSCode Server)

The admin "Code Editor" sidebar tab embeds a real [OpenVSCode Server](https://github.com/gitpod-io/openvscode-server)
instance, gated behind the CRM's own Permission matrix (module `Code Editor`,
off by default for every role including owner) and nginx `auth_request`. See
`backend/src/controllers/appControllers/operation/codeEditorController` for
the ticket/session logic.

**If this box is ever rebuilt from scratch**, reinstall it:
```bash
cd /opt
curl -fL -o ovsc.tar.gz https://github.com/gitpod-io/openvscode-server/releases/download/openvscode-server-v1.109.5/openvscode-server-v1.109.5-linux-x64.tar.gz
tar -xzf ovsc.tar.gz && rm ovsc.tar.gz && mv openvscode-server-v1.109.5-linux-x64 openvscode-server
```
Then recreate `/etc/systemd/system/openvscode-server.service` — `ExecStart` must
include `--host 127.0.0.1 --port 3000 --without-connection-token
--server-base-path /code-editor --disable-telemetry` (the `--server-base-path`
flag is required — without it, the editor's own asset URLs come out rooted
at `/` instead of `/code-editor/` and silently 403 through nginx).
Deliberately **no** `--default-folder` — every session starts with nothing
open; whoever's using it opens a folder themselves via File > Open Folder. `systemctl enable --now openvscode-server`.

Nginx needs the `/code-editor/` + `/internal/code-editor-auth` location
blocks in the HTTPS server block of `/etc/nginx/sites-available/clccrm`.
They are now templated in `deploy/vps/nginx-clccrm.conf` (copy that section
into the live HTTPS block / re-run `setup.sh` on a fresh box). Two gotchas
already hit once:

- `$arg_ticket` only resolves against the *subrequest's own* (empty) query
  string inside the `auth_request` target location — capture it as
  `set $ce_ticket $arg_ticket;` in the `/code-editor/` block *before* the
  `auth_request` directive, then reference `$ce_ticket` (not `$arg_ticket`)
  when forwarding it to the auth endpoint.
- `auth_request` discards the subrequest's `Set-Cookie` header. Without
  `auth_request_set $ce_cookie $upstream_http_set_cookie; add_header
  Set-Cookie $ce_cookie always;` the editor HTML loads but every asset /
  websocket request 403s — the page then shows only its inline badge and
  looks blank. The backend also sets the cookie on the session API response
  as a second line of defence (see `setSessionCookie` in
  `codeEditorController`).

**Re-apply CareerLab branding** (favicon, PWA icons, the "no file open"
watermark, and the titlebar app icon) any time OpenVSCode Server is
freshly installed or upgraded — a plain release extract always resets it
to stock OpenVSCode branding:
```bash
bash /var/www/clccrm/deploy/vps/code-editor-branding/apply-branding.sh
```
The script lets VS Code's own titlebar `.window-appicon` render the
CareerLab C (from `code-icon.svg`) at its native 16px position. It no longer
floats a stretched wordmark over the titlebar/menu — that was the "logo
looks bad at top-left" regression. Safe to re-run any time (idempotent).
Source assets + the script itself are
committed in `deploy/vps/code-editor-branding/` — this is the *only* place
this branding is persisted; the live files it patches on disk under
`/opt/openvscode-server/` are not backed up or version-controlled on their own.

---

## Known limitations on bare IP (revisit when a domain is added)

- **No HTTPS.** Login works (JWT in a header, not a Secure cookie), but traffic
  is unencrypted — fine for testing, not for real admin use.
- **OAuth integrations** (Meta / Google Ads / LinkedIn / GitHub / Vercel) stay
  pointed at the old `crm-official-backend.vercel.app` redirect URIs — those
  providers reject bare-IP callbacks. They stay non-functional here until a
  domain + HTTPS is set up, at which point: update every `*_REDIRECT_URI` in
  `backend/.env`, update the matching redirect URL in each provider console,
  add a `server_name`, and run `certbot --nginx`.
- Uploaded files live on local disk at `backend/src/public/uploads/` — included
  in PM2's cwd, but **not** in git. Back this folder up separately.
