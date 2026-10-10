# AJ Power ERP — Development Environment

## Stack

| Layer | Technology | Version |
|-------|-----------|---------|
| Database | MySQL 8.4 | installed locally |
| Backend | Node.js | 20+ |
| Backend framework | Express | 4.x |
| Backend validation | Zod | 3.x |
| DB driver | mysql2 | 3.x |
| Frontend | React | 18.x |
| Bundler | Vite | 5.x |
| Router | react-router-dom | 6.x |

No ORM. Raw SQL via `mysql2` pool with helper functions. No TypeScript.

---

## Starting Everything

From the project root (`ajpowertestcode/`) in PowerShell:

```powershell
.\start.ps1
```

Starts MySQL, backend (port 4000), and frontend (port 5173) — each in their own window.

| Service | URL |
|---------|-----|
| Frontend | http://localhost:5173 |
| Backend | http://localhost:4000 |
| MySQL | localhost:3306 |

Alternatively, run each manually in separate terminals:

**Terminal 1 — Backend**
```powershell
cd backend
npm install
npm run dev
```

**Terminal 2 — Frontend**
```powershell
cd frontend
npm install
npm run dev
```

---

## MySQL Setup (Windows, No Docker)

MySQL 8.4 is installed at `C:\Program Files\MySQL\MySQL Server 8.4\`.
Data directory: `C:\Users\JakkaAbhilashReddy\mysql-data`

MySQL runs as a detached process started by `start.ps1`. After a reboot, either run `.\start.ps1` or register it as a permanent Windows service (run once as Administrator):

```powershell
& "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysqld.exe" --install MySQL84 --datadir="C:\Users\JakkaAbhilashReddy\mysql-data"
Start-Service MySQL84
```

### Docker alternative

If MySQL is not installed locally:
```powershell
docker compose up -d db
```
Uses `docker-compose.yml` in the project root.

---

## Environment Variables

File: `backend/.env` (copy from `backend/.env.example`)

```env
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=
DB_NAME=ajp_erp
PORT=4000

# Auth settings (defaults shown — only override if needed)
# AUTH=on                # set to 'off' only in test environment
# SESSION_DAYS=7
# TRIAL_PASSWORD=ajpower@123
```

Root has no password (installed with `--initialize-insecure`). For other setups, create `backend/.env` with your credentials — everything else has a working default.

### Cloud MySQL (Aiven)

```env
DB_HOST=<aiven-host>
DB_PORT=<port>
DB_USER=avnadmin
DB_PASSWORD=<password>
DB_NAME=defaultdb
DB_SSL=true
DB_SSL_CA=/path/to/ca.pem   # optional but recommended
```

---

## NPM Scripts

### Backend (`cd backend`)

| Command | What it does |
|---------|-------------|
| `npm run dev` | Runs migrations → seeds → starts with `--watch` (auto-restarts on file change) |
| `npm start` | Same without `--watch` (used by Render in prod) |
| `npm run db:reset` | **Destructive** — drops DB, reruns all 29 migrations + 2 seeds |
| `npm test` | Runs all backend tests against `ajp_erp_test` DB |

### Frontend (`cd frontend`)

| Command | What it does |
|---------|-------------|
| `npm run dev` | Vite dev server with HMR at port 5173 |
| `npm run build` | Production build to `dist/` |
| `npm run preview` | Serve the production build locally |

---

## Vite Proxy

`frontend/vite.config.js` proxies `/api` → `http://localhost:4000`.
`api.js` uses `BASE = '/api'` — no CORS issues in dev.

In production (Vercel), set the environment variable `VITE_API_URL` to the Render API URL.

---

## Database Reset & Seeds

```powershell
cd backend
npm run db:reset
```

Drops and recreates the database, applies all 29 migrations in order, then loads 2 seed files:

| Seed | Contents |
|------|----------|
| `001_reference.sql` | 3 branches (HYD, BLR, Pune), base users, clients |
| `002_items.sql` | 2,607 electrical items |

Trial users and additional demo users come from migrations 027 (Deepak Shetty) and 029 (Meera Iyer — Project Manager), which are idempotent INSERTs that run as part of the migration pass.

`setup.js` also runs on every `npm run dev`/`npm start`:
- Applies any unapplied migrations.
- Seeds only if the items table is empty (safe to re-run).
- Gives every active user without a password the trial password `ajpower@123`.

**After reset the database has:**
- 3 branches (Hyderabad, Bengaluru, Pune), ~9 users across all roles
- 2,607 electrical items in the master
- Everyone signed in with `ajpower@123` (changeable via top bar)

---

## Signing In (Trial)

All emails are `@ajpower.test`. Default trial password: **`ajpower@123`**.

| Role | Email |
|------|-------|
| Management | management1@ajpower.test, management2@ajpower.test |
| General Manager | generalmanager@ajpower.test |
| Planning | planning@ajpower.test |
| Project Manager | projectmanager@ajpower.test |
| Site | site1@ajpower.test, site2@ajpower.test |
| Store | store@ajpower.test |
| Procurement | procurement1@ajpower.test, procurement2@ajpower.test |
| Billing | billing1@ajpower.test, billing2@ajpower.test |

Management can change passwords and assign site access from **Logins → Users & access**.

---

## Auth Mode for Tests

The test suite sets `AUTH=off` (in `tests/helpers.js` or the test environment). In this mode the backend falls back to the `X-User-Id` header to identify the acting user — no token needed. This is **never** set off in real use.

---

## Direct MySQL Access

```powershell
& "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe" -uroot ajp_erp
```

---

## API Health Check

```powershell
Invoke-RestMethod http://localhost:4000/health
# → ok: True, at: "2026-09-28T..."
```

---

## Deployment (Render + Vercel + Aiven)

**API on Render:** `render.yaml` in repo root — free plan, backend root dir, `npm start`. Set `DB_PASSWORD` and optionally `TRIAL_PASSWORD` as environment variables in the Render dashboard.

**Frontend on Vercel:** New project → root directory `frontend` (Vite detected). Add `VITE_API_URL` = your Render API URL. `frontend/vercel.json` ensures deep-link refreshes work.

**Keep Render awake:** The free plan sleeps after 15 idle minutes. Point a free uptime monitor (e.g. UptimeRobot) at `https://<your-api>.onrender.com/health` every 10 minutes.
