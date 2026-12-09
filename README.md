# lbh-aux robot

Reads the Diabolocom agent reports (pauses and connected time) for each lbh-aux activity and sends them to the lbh-aux web app (`https://aux.nrjcallcenter.com`). One run = one extraction; Windows Task Scheduler decides how often it runs.

The robot only extracts and sends. Everything else happens in the web app: storing the data, alerts, live updates of the screens and **all emails** (SMTP and email settings live on the web server, not here).

```
Windows server (this robot)                         Web server (aux.nrjcallcenter.com)
  Task Scheduler ─► robot ─► Diabolocom reports
                     └──── POST /api/ingest ──────►  API ─► database, alerts, emails, live screens
```

## What the server needs

- Windows Server with **Node.js 20 LTS** (64-bit) and outbound HTTPS.
- Its **public IP must be on the web app's allow-list** (`/etc/apache2/lbh-aux-allowed-ips.conf` on the web server), otherwise every send is refused with 403.
- The Diabolocom account the robot uses.
- The robot key: `ROBOT_API_KEY` from `/var/www/lbh-aux/api/.env` on the web server.

## Install

In PowerShell, in the folder where the robot should live:

```powershell
git clone https://github.com/MedAmineED/lbh-aux.git lbh-aux-robot
cd lbh-aux-robot
npm ci
npm run build
Copy-Item .env.example .env
notepad .env
```

Fill in `.env`:

| Variable | Value |
|---|---|
| `API_BASE_URL` | `https://aux.nrjcallcenter.com/api` |
| `ROBOT_API_KEY` | the same value as on the web server |
| `DIABOLOCOM_USERNAME` / `DIABOLOCOM_PASSWORD` | the robot's Diabolocom account |
| `HEADLESS` | `true` (no window) |
| `CHROME_PATH` | empty (bundled Chromium) or the path of an installed Chrome / Edge |

Which activities and Diabolocom groups to extract is not set here: the robot asks the web app (Administration → Activités & groupes).

## First sign-in

Diabolocom's login page can show a CAPTCHA. The robot never solves it: sign in once by hand, the session is then kept in `.browser-profile` for the next runs.

```powershell
npm run login
```

A browser window opens on Diabolocom and the robot types the `.env` login. If a CAPTCHA appears, complete it yourself in the window; the robot waits up to 10 minutes, saves the session and closes. Run it again whenever the logs say the session has expired.

## Test

```powershell
npm run dry-run   # extracts and prints what would be sent, sends nothing
npm start         # one real run: extracts and sends to the web app
```

The run is visible right away in the web app (Administration → Extractions), and open screens refresh on their own.

## Schedule

From an elevated PowerShell:

```powershell
# every hour from 08:00 for 14 hours, Monday to Saturday
.\scripts\register-task.ps1 -IntervalMinutes 60 -StartTime 08:00 -DurationHours 14

# to run even when nobody is signed in to the server
.\scripts\register-task.ps1 -IntervalMinutes 60 -User "DOMAIN\account" -Password "..."
```

Allowed intervals: 30, 60, 120 or 180 minutes. Re-run the script to change the schedule.

```powershell
Start-ScheduledTask   -TaskName lbh-aux-robot   # run now
Disable-ScheduledTask -TaskName lbh-aux-robot   # pause
```

## Update

```powershell
git pull
npm ci
npm run build
```

`.env`, the Diabolocom session, logs and page dumps are never in Git and are kept.

## When something goes wrong

| Where | What |
|---|---|
| `logs/` | one line per step of each run |
| `debug/` | page captures taken when an activity fails |
| Web app → Extractions | each run received, with errors per activity |

- **`fetch failed (…)`**: the request never reached the web app; the code in brackets says why. `ECONNREFUSED` on `localhost`: `API_BASE_URL` in `.env` is not the production address. `ENOTFOUND`: the server cannot resolve the name (DNS). `ETIMEDOUT` / `UND_ERR_CONNECT_TIMEOUT`: outgoing HTTPS is blocked (firewall or proxy). Certificate codes such as `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`: a proxy inspects HTTPS.
- **403 when sending**: the server's IP is not on the web app's allow-list.
- **401 when sending**: `ROBOT_API_KEY` differs from the web server's.
- **Not signed in / CAPTCHA**: run `npm run login` again.

## Other commands

| Command | Use |
|---|---|
| `npm start -- --only=ACT-10001,ACT-10002` | run some activities only |
| `npm run inspect` | open Diabolocom with a window and save the pages to `debug/` (to update the selectors) |
| `config/robot.config.json` | Diabolocom addresses and page selectors; edit if Diabolocom changes, no rebuild needed |
