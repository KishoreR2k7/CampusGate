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
