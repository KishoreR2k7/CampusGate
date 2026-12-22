# Deploying Swiggy Campus Gate

## 1. Local / Linux VM Production Stack (`port 80`)

Zero extra tools needed beyond Docker + Compose:

```bash
cp .env.prod.example .env.prod
# Edit .env.prod with strong POSTGRES_PASSWORD, JWT_SECRET, and MCP_TOKEN_KEY
docker compose -f docker-compose.prod.yml up --build -d
```

What happens automatically on startup:
- **PostgreSQL 16** boots inside the private `campusgate` Docker network (no DB port exposed externally, no Adminer container).
- **Server (`prod` target)** installs production dependencies only (`npm ci --omit=dev`), runs versioned migrations cleanly from `server/src/db/migrations/` on boot (`schema_migrations`), seeds demo data once when `SEED_ON_EMPTY=true`, and exposes `HEALTHCHECK` on `/api/health`.
- **Client (`prod` target)** serves the compiled Vite bundle from `nginx:alpine` on port `80` with gzip compression, 1-year asset cache headers, SPA `index.html` fallback, and `/api/` + `/socket.io/` WebSocket proxy upgrades to `server:4000`.

Check status & open:
```bash
docker compose -f docker-compose.prod.yml ps
# Visit http://localhost (or http://<vm-ip>)
```

---

## 2. Vercel (Frontend) + Render (Backend) + Supabase (PostgreSQL)

Use this architecture when hosting `/client` on **Vercel**, `/server` (REST API + Socket.IO + Cron) on **Render**, and PostgreSQL on **Supabase**.

### Architecture Overview
- **Supabase PostgreSQL**: Stores all `campusgate` tables with **Row Level Security (`ENABLE ROW LEVEL SECURITY`)** enabled across every `public` table so the Supabase Data API cannot expose private student/food data.
- **Render Web Service (`/server`)**: Defined in [render.yaml](render.yaml). Auto-runs schema migrations (`server/src/db/migrations/`) and seeds demo data on first boot when `SEED_ON_EMPTY=true`.
- **Vercel Static + SPA (`/client`)**: Configured via [vercel.json](vercel.json) (repo root) and [client/vercel.json](client/vercel.json) (if setting Root Directory to `client`). Supports SPA client-side routes via `rewrites` -> `/index.html`.

### Step 1 — Create Supabase Project & Copy Session Pooler URI
1. In **Supabase -> New Project**, set a strong database password (avoid special URL characters like `@`, `#`, `?`, `/` or URL-encode them).
2. Under **Data access** (recommended for direct backend connection):
   - Uncheck **Enable Data API** (our Express backend queries Postgres directly), and keep RLS enabled on every table (our schema enforces `ENABLE ROW LEVEL SECURITY` as defense-in-depth).
3. Click **Connect** at the top of your project -> **Direct / Connection string** -> choose **Session pooler** (`port 5432`) because Render runs on IPv4 and Supabase's direct hostname is IPv6-only:
   `postgresql://postgres.<project-ref>:[YOUR-DATABASE-PASSWORD]@aws-1-<region>.pooler.supabase.com:5432/postgres`
4. Replace `[YOUR-DATABASE-PASSWORD]` with your database password.

### Step 2 — Deploy Backend on Render
1. Push your latest commit to GitHub (`KishoreR2k7/CampusGate`).
2. In **Render Dashboard -> New -> Blueprint** (or **New -> Web Service** using `render.yaml`), connect the GitHub repo:
   - **Build Command**: `npm --prefix server ci`
   - **Start Command**: `npm --prefix server start`
   - **Health Check Path**: `/api/health`
3. Fill the Environment Variables in Render:
   - `DATABASE_URL` = your Supabase **Session pooler** URI (`...:5432/postgres`) with your real password
   - `DB_SSL` = `true`
   - `CLIENT_ORIGIN` -> initially `*`, then update to your Vercel URL once deployed (e.g. `https://campus-gate.vercel.app,https://*.vercel.app`)
   - `SWIGGY_MCP_CALLBACK_URL` -> `https://<your-render-service>.onrender.com/api/mcp/callback`
   - Leave `COOKIE_SECURE=true` and `COOKIE_SAME_SITE=none` so cross-origin `httpOnly` refresh cookies work between Vercel (`*.vercel.app`) and Render (`*.onrender.com`).
4. On boot, `runMigrations()` creates all 19 tables + triggers + RLS in Supabase, seeds BIT Sathy demo data (`SEED_ON_EMPTY=true`), and `https://<your-render-service>.onrender.com/api/health` returns `{"status":"ok","db":true}`.

> **Tip:** Render Free services spin down after 15 minutes of inactivity (~30s wake on first request, and scheduled cron stops while asleep). Use the Render **Starter** plan if you need continuous cron windows and instant Socket.IO connections.

### Step 3 — Deploy Frontend on Vercel
1. In **Vercel Dashboard -> Add New -> Project**, import the same GitHub repository:
   - Leave **Root Directory** as `.` (repo root — uses [vercel.json](vercel.json)), **or** set Root Directory to `client` (make sure *"Include source files outside the Root Directory"* stays enabled so `@shared/economics.js` resolves).
2. Add **Environment Variables** in Vercel:
   - `VITE_API_URL` = `https://<your-render-service>.onrender.com/api`
   - *(Optional)* `VITE_SOCKET_URL` = `https://<your-render-service>.onrender.com` (auto-derived from `VITE_API_URL` if omitted).
3. Click **Deploy**, then update `CLIENT_ORIGIN` in Render to your exact Vercel URL (`https://<your-project>.vercel.app,https://<your-project>-*.vercel.app`).
