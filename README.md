# Swiggy Campus Gate

Campus Gate is a scheduled hostel gate delivery and grouped-rider batching prototype built for **Swiggy Food for Thought 2.0**.

- **Gate Windows**: Hostel orders join scheduled delivery windows (e.g. Daily `7:00–8:15 PM`, Sunday `12:30–1:30 PM`). Cut-off closes 30 minutes before window start.
- **Grouped Batching & Combo Runs**: Orders within a window batch into 1–3 restaurant clusters (all stops <= `1.5 km`), `4–8` parcels per rider run (`Rs 0` delivery in window; `base × (1 + 0.5 × (n - 1))` outside window).
- **Privacy First**: Gate Desk (`G1`) and Warden (`W1`) see parcel status, block/room, run #, and shelf rack only — **never food items**.
- **AI Window Captain (`S3`) & Squads (`S6`)**: Bilingual Tamil/English combo assistant within student budget + room/floor Squad ordering with live Socket.IO sync and simulated UPI.

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["Frontend (React 18 + Vite + Tailwind + Socket.IO Client)"]
    Student["Student App 390px<br/>S1 Verify · S2 Home · S3 Captain<br/>S4 Menu · S5 Cart · S6 Squad<br/>S7 Checkout · S8 Track"]
    Staff["Staff Console 1280px<br/>G1 Gate · W1/W2 Warden<br/>O1/O2 Ops · A1-A4 Admin<br/>Demo Controls (super_admin)"]
  end

  subgraph Server["Backend (Node 20 + Express + Zod + JWT + Socket.IO + Cron)"]
    API["REST API + RBAC Middleware"]
    Services["Domain Services<br/>pricing · batching · economics<br/>window · gate · captain · demo"]
    MCP["MCP Client + Resilience<br/>MockMcp / LiveMcp (8s timeout, 1 retry)<br/>AES-256-GCM OAuth 2.1 Token Store"]
    Realtime["Socket.IO Rooms + Cron<br/>squad:* · campus:*:* · user:*"]
  end

  DB[("PostgreSQL 16 / Supabase<br/>campusgate schema + RLS + mcp_tokens")]
  SwiggyMCP["Swiggy Food MCP<br/>https://mcp.swiggy.com/food<br/>OAuth 2.1 + PKCE"]

  Student <-->|HTTP / WebSocket| API
  Staff <-->|HTTP / WebSocket| API
  API --> Services
  Services --> DB
  Services --> Realtime
  Services --> MCP
  MCP <-->|Streamable HTTP (read/prep only)| SwiggyMCP
```

---

## 3-Command Setup (Clean Clone)

> Prerequisite: **Docker Desktop** running (no local Node or database installs required).

```bash
cp .env.example .env
docker compose up --build -d
make seed
```

- **App UI**: http://localhost:5173
- **API Health**: http://localhost:4000/api/health
- **Adminer DB UI**: http://localhost:8080 (`system: PostgreSQL`, `server: postgres`, user/pass/db from `.env`)

---

## Demo Accounts (`DEMO_MODE=true`)

| Role | Identifier / Login | Password / OTP | Landing Route | Scope |
| :--- | :--- | :--- | :--- | :--- |
| `student` (Hero: Karthik) | `+919840100001` (`karthik@demo.com`) | OTP `123456` | `/app/home` | Own orders & Campus 1 |
| `gate_staff` | `gate@demo.com` | `demo1234` | `/gate` | Campus 1 gate handover |
| `warden` | `warden@demo.com` | `demo1234` | `/warden` | Campus 1 privacy-safe log & settings |
| `ops` | `ops@demo.com` | `demo1234` | `/ops` | Campus 1 runs, alerts & simulator |
| `super_admin` | `admin@demo.com` | `demo1234` | `/admin/campuses` | All campuses, users, audit & Demo Controls |

A floating **Switch role** button logs into any seeded role in one click when `DEMO_MODE=true`. Signed-in `super_admin` users also see **Demo Controls** (floating bottom-left button) backed by `POST /api/demo/*`.

---

## Under-3-Minute Demo Script

1. **Setup & Problem (`0:00 – 0:25`)**: Open Admin (`admin@demo.com`) -> click **Demo Controls** -> **Reset tonight's data** + **Set clock: 38 min before window**. Switch to **Warden W2 Settings** (`/warden/settings`) to show approved restaurants within `1.5 km` and gate timings.
2. **Student Discovery & AI Captain (`0:25 – 1:10`)**: Switch to **Karthik (Student)**. Show `S2 Home` (`38 min` countdown, `150 of 150 orders` fill bar). Open `S3 AI Captain`, tap `"Rs 180, biryani + juice"` (or `"Rs 150 la nalla saapadu"`), add combo to cart.
3. **Cart, Squad & Checkout (`1:10 – 1:45`)**: On `S5 Combo Cart`, show `Rs 0 delivery` vs separate orders savings and drop Budget Meter below total to trigger the amber warning + Captain swap link. Check out with simulated UPI (`S7`) -> note OTP & open `S8 Track`. Briefly show `S6 Squad` room share + WhatsApp link.
4. **Ops Batching & Simulator (`1:45 – 2:15`)**: Switch to **Ops** -> `O1 Window Board` (`/ops`) -> show `4–8` parcel run bar chart (`4` break-even dashed line), `Build runs`, `Simulate` at `10x`, and `O2 Economics Simulator` (`/ops/simulator`) break-even at `4` parcels (`n=8 -> Rs 12.40`).
5. **Gate Handover & Warden Privacy (`2:15 – 2:45`)**: Open **G1 Gate Desk** (`/gate`), enter Karthik's 6-digit OTP on keypad -> huge Shelf Rack card -> **Mark handed over**. Open **W1 Warden Tonight** (`/warden`) -> parcel flashes green (`Collected`) with **"Food items are private and never shown here"**.
6. **Edge Case Flash (`2:45 – 3:00`)**: Show Combo Run fee formula outside window (`1.5×`) or click **Trigger uncollected alert (15m+)** in Demo Controls to display Gate Locker notice + Warden red alert.

---

## Testing & Verification

```bash
# Server unit + integration tests (14 suites)
docker compose exec -T server npm test

# Playwright end-to-end hero flow in isolated Docker service
docker compose run --rm e2e

# Swiggy Food MCP live tool discovery & snapshot recording (requires OAuth connect)
docker compose exec -T server npm run mcp:tools
docker compose exec -T server npm run mcp:record
```

---

## Production Stack & Deployment

Run the hardened production Compose stack locally on port `80` (no Adminer, only Nginx `:80` exposed, auto-migrating server on boot, `SEED_ON_EMPTY=true` demo dataset):

```bash
cp .env.prod.example .env.prod
docker compose -f docker-compose.prod.yml up --build -d
# Visit http://localhost
```

For Vercel (Frontend) + Render (Backend) + Supabase (PostgreSQL) cloud deployment, see [DEPLOY.md](DEPLOY.md).

---

## Environment Variables

| Variable | Default (`.env.example`) | Purpose |
| :--- | :--- | :--- |
| `POSTGRES_DB` | `campusgate` | PostgreSQL schema/database name |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` | `campusgate` / `campusgate_pass` | Local Postgres credentials |
| `DB_HOST` / `DB_PORT` | `postgres` / `5432` | Postgres hostname & port (`5433:5432` exposed to host) |
| `DATABASE_URL` | `""` | Optional full Postgres/Supabase Session Pooler URI (overrides discrete `DB_*` vars) |
| `DB_SSL` | `auto` | TLS mode (`auto`, `true`, or `false`) |
| `JWT_SECRET` | `campusgate-dev-jwt-secret-...` | Signs 15m access, 7d refresh & QR JWTs |
| `MOCK_MCP` | `true` | `true` serves `/mocks/mcp/*.json`; `false` tries Live MCP with resilient fallback |
| `SWIGGY_MCP_URL` | `https://mcp.swiggy.com/food` | Streamable HTTP MCP server endpoint |
| `SWIGGY_MCP_CALLBACK_URL` | `http://localhost:4000/api/mcp/callback` | OAuth 2.1 PKCE redirect callback URL |
| `MCP_TOKEN_KEY` | `campusgate-dev-mcp-token-aes256-...` | 32-byte key/passphrase for AES-256-GCM token encryption |
| `LLM_PROVIDER` / `LLM_API_KEY` | `none` / `""` | `anthropic`, `openai`, `gemini`, or `none` (deterministic tool-calling fallback) |
| `DEMO_MODE` | `true` | Enables demo OTP `123456`, Switch Role UI, and `/api/demo/*` |

---

## Known Limitations

- **Simulated Payments & Safety Lock**: Payments are simulated UPI flows only; order-placement/payment MCP tools (`place_order`, `checkout`, `pay`, etc.) are blocked in [safety.js](server/src/mcp/safety.js) so a live Swiggy order is never placed.
- **Live Swiggy MCP OAuth Consent**: `https://mcp.swiggy.com/food` requires interactive Swiggy OAuth 2.1 + PKCE sign-in via `GET /api/mcp/connect` by a `super_admin` or `ops` user before live restaurant/menu tools execute (`MOCK_MCP=false` automatically falls back to MockMcp with a `Demo data` UI badge when offline or unauthorized).
- **Demo Clock State**: The `POST /api/demo/clock` override is held in server process memory (active only when `DEMO_MODE=true`) and resets on container restart or `POST /api/demo/reset`.
- **Single-Host Socket.IO**: Socket rooms use the default in-memory Socket.IO adapter; horizontal multi-replica server scaling would require adding a Redis adapter.
