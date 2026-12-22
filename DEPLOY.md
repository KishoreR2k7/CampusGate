# Deploying Swiggy Campus Gate

## 1. Local / Linux VM Production Stack (`port 80`)

Zero extra tools needed beyond Docker + Compose:

```bash
cp .env.prod.example .env.prod
# Edit .env.prod with strong MYSQL_ROOT_PASSWORD, MYSQL_PASSWORD, JWT_SECRET, and MCP_TOKEN_KEY
docker compose -f docker-compose.prod.yml up --build -d
```

What happens automatically on startup:
- **MySQL 8** boots inside the private `campusgate` Docker network (no DB port exposed externally, no Adminer container).
- **Server (`prod` target)** installs production dependencies only (`npm ci --omit=dev`), runs versioned migrations cleanly from `server/src/db/migrations/` on boot (`schema_migrations`), seeds demo data once when `SEED_ON_EMPTY=true`, and exposes `HEALTHCHECK` on `/api/health`.
- **Client (`prod` target)** serves the compiled Vite bundle from `nginx:alpine` on port `80` with gzip compression, 1-year asset cache headers, SPA `index.html` fallback, and `/api/` + `/socket.io/` WebSocket proxy upgrades to `server:4000`.

Check status & open:
```bash
docker compose -f docker-compose.prod.yml ps
# Visit http://localhost (or http://<vm-ip>)
```

---

## 2. Google Cloud Run + Cloud SQL Deployment (Private Team Access)

### Prerequisites
- `gcloud` CLI authenticated (`gcloud auth login`), billing enabled, and Docker Buildx installed.

### Step A — Create Secrets in Secret Manager (once)
Never bake secrets into Docker images or commit them to git:

```bash
printf '%s' 'strong-random-db-password'   | gcloud secrets create campusgate-db-password --data-file=-
printf '%s' '64-char-random-jwt-secret'   | gcloud secrets create campusgate-jwt-secret --data-file=-
printf '%s' '64-hex-or-32-byte-aes-key'   | gcloud secrets create campusgate-mcp-token-key --data-file=-
printf '%s' 'optional-llm-key-or-blank'   | gcloud secrets create campusgate-llm-api-key --data-file=-
```

### Step B — Run `deploy.sh`

```bash
export PROJECT_ID="your-gcp-project"
export REGION="asia-south1"
export TEAM_MEMBER="group:campusgate-team@your-domain.com" # or user:you@domain.com
chmod +x deploy.sh
./deploy.sh
```

What `deploy.sh` configures:
1. **Artifact Registry (`campusgate`)** with `linux/amd64` production images (`campusgate-server`, `campusgate-client`).
2. **Cloud SQL MySQL 8.0 (`db-f1-micro`)** connected securely via Cloud SQL Unix socket (`DB_SOCKET_PATH=/cloudsql/<connectionName>`).
3. **`campusgate-server`** with `--min-instances=1` (keeps scheduler cron + Socket.IO state active), `--session-affinity`, Secret Manager env bindings, and startup versioned migrations (`runMigrations()`).
4. **Private Access Only (`--no-allow-unauthenticated`)**: Only `TEAM_MEMBER` holds `roles/run.invoker`. For browser access:
   - Quick team proxy: `gcloud run services proxy campusgate-client --region=${REGION} --port=8080`
   - Or attach an **HTTPS Load Balancer + Identity-Aware Proxy (IAP)** in front of `campusgate-client` & `campusgate-server` for SSO team access.

---

## 3. Vercel (Frontend) + Render (Backend) Deployment

Use this split architecture when hosting `/client` on **Vercel** and `/server` (REST API + Socket.IO + Cron) on **Render** backed by a managed **MySQL 8** database.

### Architecture Overview
- **Managed MySQL 8**: Host on **Aiven for MySQL** (Free plan), **TiDB Cloud Serverless**, or **Railway MySQL** (Render hosts PostgreSQL natively, not MySQL 8).
- **Render Web Service (`/server`)**: Defined in [render.yaml](render.yaml). Auto-runs schema migrations (`server/src/db/migrations/`) and seeds demo data on first boot when `SEED_ON_EMPTY=true`.
- **Vercel Static + SPA (`/client`)**: Configured via [vercel.json](vercel.json) (repo root) and [client/vercel.json](client/vercel.json) (if setting Root Directory to `client`). Supports SPA client-side routes via `rewrites` -> `/index.html`.

### Step 1 — Create Managed MySQL 8 Database
Create a MySQL 8 database (for example on **Aiven Free MySQL** or **Railway**) and note:
- `DB_HOST`, `DB_PORT`, `MYSQL_DATABASE` (e.g. `campusgate`), `MYSQL_USER`, `MYSQL_PASSWORD`
- Keep `DB_SSL=true` (required by managed cloud MySQL instances).

### Step 2 — Deploy Backend on Render
1. Push your latest commit to GitHub (`KishoreR2k7/CampusGate`).
2. In **Render Dashboard -> New -> Blueprint** (or **New -> Web Service** using `render.yaml`), connect the GitHub repo:
   - **Build Command**: `npm --prefix server ci`
   - **Start Command**: `npm --prefix server start`
   - **Health Check Path**: `/api/health`
3. Fill the remaining Environment Variables in Render:
   - `DB_HOST`, `DB_PORT`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`
   - `CLIENT_ORIGIN` -> initially `*`, then update to your Vercel URL once deployed (e.g. `https://campus-gate.vercel.app,https://*.vercel.app`)
   - `SWIGGY_MCP_CALLBACK_URL` -> `https://<your-render-service>.onrender.com/api/mcp/callback`
   - Leave `COOKIE_SECURE=true` and `COOKIE_SAME_SITE=none` so cross-origin `httpOnly` refresh cookies work between Vercel (`*.vercel.app`) and Render (`*.onrender.com`).
4. Verify `https://<your-render-service>.onrender.com/api/health` returns `{"status":"ok","db":true}`.

> **Tip:** Render Free services spin down after 15 minutes of inactivity (~30s wake on first request, and scheduled cron stops while asleep). Use the Render **Starter** plan if you need continuous cron windows and instant Socket.IO connections.

### Step 3 — Deploy Frontend on Vercel
1. In **Vercel Dashboard -> Add New -> Project**, import the same GitHub repository:
   - Leave **Root Directory** as `.` (repo root — uses [vercel.json](vercel.json)), **or** set Root Directory to `client` (make sure *"Include source files outside the Root Directory"* stays enabled so `@shared/economics.js` resolves).
2. Add **Environment Variables** in Vercel:
   - `VITE_API_URL` = `https://<your-render-service>.onrender.com/api`
   - *(Optional)* `VITE_SOCKET_URL` = `https://<your-render-service>.onrender.com` (auto-derived from `VITE_API_URL` if omitted).
3. Click **Deploy**, then update `CLIENT_ORIGIN` in Render to your exact Vercel URL (`https://<your-project>.vercel.app,https://<your-project>-*.vercel.app`).
