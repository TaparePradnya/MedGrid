# MedGrid — AI-Powered Medicine Supply Intelligence Platform
### Multi-Facility Real-Time Stock Intelligence, LightGBM Forecasting & Automated Alerting
#### Next.js 16, React 19, Express 5, FastAPI, LightGBM, Supabase Realtime and Gemini

[![Next.js](https://img.shields.io/badge/Frontend-Next.js%2016-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![Node.js](https://img.shields.io/badge/Backend-Node.js%2022%20%2B%20Express-339933?logo=nodedotjs&logoColor=white)](https://expressjs.com/)
[![FastAPI](https://img.shields.io/badge/ML%20Service-FastAPI%200.121-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![LightGBM](https://img.shields.io/badge/Model-LightGBM%204.6.0-02569B)](https://lightgbm.readthedocs.io/)
[![Supabase](https://img.shields.io/badge/Database-Supabase%20PostgreSQL%20%26%20Realtime-3ECF8E?logo=supabase&logoColor=white)](https://supabase.com/)
[![Brevo](https://img.shields.io/badge/Email-Brevo%20API%20%26%20SMTP-0B996E)](https://www.brevo.com/)
[![Docker](https://img.shields.io/badge/Deploy-Docker%20Compose-2496ED?logo=docker&logoColor=white)](https://docs.docker.com/compose/)

---

## 🌐 Application Views & Live Endpoints

> **Live Deployment (Render):** MedGrid is deployed on Render (`medgrid-frontend`, `medgrid-api`, `medgrid-ml`). On Render's free tier, services spin down after 15 minutes of inactivity and may take ~50s on the first wake-up request.

| Portal / Service | Live (Render) | Local (`demo.sh`) | Docker Compose | Description |
| :--- | :--- | :--- | :--- | :--- |
| **Landing Page** | [https://medgrid-frontend.onrender.com](https://medgrid-frontend.onrender.com) | [http://localhost:3000](http://localhost:3000) | [http://localhost:3100](http://localhost:3100) | Network overview (`F001`–`F005`) and workflow introduction |
| **Login & Demo Access** | [https://medgrid-frontend.onrender.com/login](https://medgrid-frontend.onrender.com/login) | [http://localhost:3000/login](http://localhost:3000/login) | [http://localhost:3100/login](http://localhost:3100/login) | One-click **Sign in Demo** (Network Admin or `F001`–`F005`) & Supabase Auth |
| **Operations Dashboard** | [https://medgrid-frontend.onrender.com/app](https://medgrid-frontend.onrender.com/app) | [http://localhost:3000/app](http://localhost:3000/app) | [http://localhost:3100/app](http://localhost:3100/app) | Live KPIs, Bento Grid charts, watchlist, alerts & top transfer proposals |
| **Inventory Control** | [https://medgrid-frontend.onrender.com/app/inventory](https://medgrid-frontend.onrender.com/app/inventory) | [http://localhost:3000/app/inventory](http://localhost:3000/app/inventory) | [http://localhost:3100/app/inventory](http://localhost:3100/app/inventory) | Batch/lot CRUD, `+ Stock` / `- Issue` adjustments, search & filters |
| **ML Forecasting & Planning** | [https://medgrid-frontend.onrender.com/app/forecasting](https://medgrid-frontend.onrender.com/app/forecasting) | [http://localhost:3000/app/forecasting](http://localhost:3000/app/forecasting) | [http://localhost:3100/app/forecasting](http://localhost:3100/app/forecasting) | 7/14/30-day LightGBM forecasts, backtest MAE & lead-time reorder simulator |
| **Smart Redistribution** | [https://medgrid-frontend.onrender.com/app/redistribution](https://medgrid-frontend.onrender.com/app/redistribution) | [http://localhost:3000/app/redistribution](http://localhost:3000/app/redistribution) | [http://localhost:3100/app/redistribution](http://localhost:3100/app/redistribution) | Inter-facility surplus/expiry transfer proposals & AI decision insights |
| **Alerts & Email Console** | [https://medgrid-frontend.onrender.com/app/alerts](https://medgrid-frontend.onrender.com/app/alerts) | [http://localhost:3000/app/alerts](http://localhost:3000/app/alerts) | [http://localhost:3100/app/alerts](http://localhost:3100/app/alerts) | Low-stock, expiry, and ML shortage alerts with one-click **Trigger Live Delivery** & Brevo email modal |
| **Express API Health** | [https://medgrid-api-9uif.onrender.com/health](https://medgrid-api-9uif.onrender.com/health) | [http://localhost:8000/health](http://localhost:8000/health) | [http://localhost:8100/health](http://localhost:8100/health) | Reports API, database mode, ML service, and Brevo status |
| **Python ML Service** | [https://medgrid-ml.onrender.com/health](https://medgrid-ml.onrender.com/health) | [http://localhost:8001/health](http://localhost:8001/health) | [http://localhost:8001/health](http://localhost:8001/health) | FastAPI health check (`model_loaded`, `model_version`, `trained_through`) |

---

## 📖 Executive Summary & Core Mission

### The Critical Challenge in Multi-Facility Medicine Supply
Healthcare networks managing essential medicines across multiple clinics and warehouses face recurring operational blind spots:
- **Preventable Stockouts**: Static minimum thresholds cannot anticipate day-of-week demand spikes or multi-day consumption trends across individual facilities.
- **Expired Batch Waste**: Without lot-level expiry tracking, expired units remain counted in aggregate totals and are not flagged before dispensing.
- **Alert Fatigue**: Naive threshold checks emit duplicate notifications on every polling cycle instead of deduplicating and auto-resolving recovered items.
- **Fragmented Visibility**: Facility staff need isolated views of their own stock, while network administrators require cross-facility aggregation.

### The MedGrid Solution
**MedGrid** delivers a full-stack **Smart Medicine Inventory & Demand Intelligence Platform** spanning 5 facilities (`F001`–`F005`) and 20 medicines (`M001`–`M020`).

The platform combines a **Next.js 16 + React 19** operational workspace, a **Node.js + Express** API with deterministic stock/expiry monitoring, a dedicated **Python FastAPI + LightGBM** forecasting microservice (`ml_service/`), **Supabase PostgreSQL & Realtime** (with a zero-config local JSON fallback), and **Brevo** transactional email alerting.

---

## 🏗️ System Architecture

```mermaid
flowchart TD
    subgraph DataSources["1. Seed Data & Transaction Stream"]
        CSV["Historical Consumption (consumption.csv · 36,500 rows)"]
        PREDS["Baseline Forecast Seed (predictions.csv · 1,400 rows)"]
        MUTATIONS["Live Stock Receipts, Issues & Adjustments"]
    end

    subgraph MLPipeline["2. Python FastAPI + LightGBM Service (:8001)"]
        PREP["Series Preparation (Daily Aggregation, Zero-Fill & 28-Day Padding)"]
        FEATS["12-Feature Engineering (Lags, Rolling Mean/Std, Trend Ratio, Calendar)"]
        LGBM["LGBMRegressor Recursive Inference (7 / 14 / 30 / up to 90 Days)"]
        FALLBACK["Cold-Start Moving Average Fallback (0.6×mean_7 + 0.4×mean_28)"]

        PREP --> FEATS --> LGBM
        FEATS -. "Unseen Pair / No .pkl" .-> FALLBACK
    end

    subgraph Backend["3. Node.js + Express API (:8000 / :8100)"]
        AUTH["Auth Middleware (Strict Bearer JWT / Demo Tokens)"]
        ROUTES["REST API (/api/dashboard, /inventory, /forecasting, /redistribution, /alerts, /email)"]
        REDIST["Redistribution & AI Decision Engine (redistribution.js)"]
        MONITOR["Deterministic Stock & Expiry Monitor (runStockMonitor · 60s loop)"]
        BGF["Background Batch Forecast Loop (runBackgroundForecastCycle · 120s loop)"]
        BREVO["Brevo Email Dispatcher (REST v3 API & Nodemailer SMTP)"]
    end

    subgraph Persistence["4. Dual Storage & Realtime Layer"]
        SUPABASE["Supabase PostgreSQL + RLS + publish_forecasts RPC"]
        REALTIME["Supabase Realtime (postgres_changes)"]
        LOCALDB["Local Seeded Store (server/data/local_db.json)"]
    end

    subgraph Presentation["5. Next.js 16 + React 19 Web Workspace (:3000 / :3100)"]
        LOGIN["Login (/login) · Sign in Demo & Supabase Auth"]
        DASH["Dashboard (/app) · KPIs, Charts & Transfer Previews"]
        INV["Inventory (/app/inventory) · Lot CRUD & Stock Adjustments"]
        FORE["Forecasting (/app/forecasting) · ML Trajectory & Reorder Simulator"]
        RED["Redistribution (/app/redistribution) · Transfer Proposals & AI Insights"]
        ALERTS["Alerts (/app/alerts) · Deduplicated Feed & Email Modal"]
    end

    CSV --> LOCALDB
    PREDS --> LOCALDB
    MUTATIONS --> ROUTES
    ROUTES --> AUTH
    ROUTES <--> SUPABASE
    ROUTES <--> LOCALDB
    BGF -->|"POST /predict-batch"| PREP
    ROUTES -->|"POST /predict"| PREP
    LGBM --> BGF
    LGBM --> ROUTES
    ROUTES --> MONITOR
    BGF --> MONITOR
    MONITOR --> BREVO
    ROUTES --> BREVO
    SUPABASE <--> REALTIME
    REALTIME --> Presentation
    Presentation <-->|"REST JSON + Bearer Token"| ROUTES
```

---

## 🔬 LightGBM Demand Forecasting & Backtesting Pipeline

Demand forecasting is isolated exclusively in `ml_service/` (`lightgbm==4.6.0`), trained on `consumption.csv` (`36,500` daily records across `F001`–`F005` and `M001`–`M020` through `2026-12-06`):

| Stage | Component | Technical Implementation | Purpose & Output |
| :--- | :--- | :--- | :--- |
| **1** | **Series Preparation** | Pure-Python `_prepare_series()` in `ml_service/app.py` | Aggregates same-day `requested_qty`, zero-fills missing calendar days, and left-pads series shorter than 28 days with their mean (no runtime `pandas` DataFrame overhead). |
| **2** | **Feature Engineering** | 12-feature vector (`FEATURES`) | Extracts `facility_id`, `medicine_id` (categorical), `weekday`, `is_weekend`, `month`, `lag_1`, `lag_7`, `lag_14`, `mean_7`, `mean_28`, `std_7`, and `trend_ratio` (`mean_7 / (mean_28 + 1.0)`). |
| **3** | **Model Training** | `LGBMRegressor` in `ml_service/train_model.py` | `n_estimators=150`, `learning_rate=0.04`, `num_leaves=23`, `min_child_samples=25`, `subsample=0.85`, `colsample_bytree=0.85`. Validated on final 28 days, then refit on full history (`demand_model.pkl`). |
| **4** | **Recursive Inference** | `/predict` & vectorized `/predict-batch` | Predicts `demand = max(0, booster.predict(...))` step-by-step up to `horizon` days, appending each prediction to update rolling lags/means and computing `projected_stock`, `projected_unmet_demand`, and `stockout_predicted`. |
| **5** | **Cold-Start Fallback** | `moving-avg-fallback` | Automatically engages `0.6 * mean_7 + 0.4 * mean_28` when `demand_model.pkl` is missing or a `(facility_id, medicine_id)` pair was unseen during training. |

### Evaluation & Backtest Metrics
- **Holdout Validation (`ml_service/metrics.json`):** `MAE = 3.1513` (`model_version: "lightgbm-colab-v2"`, `36,500` rows, trained through `2026-12-06`).
- **4-Origin Recursive Backtest (`ml_service/backtest.py` & `ml_service/backtest.json`):** Evaluated across 4 weekly origins (`2026-10-16` to `2026-11-06`) against a 7-day moving-average baseline (`model_version: "lightgbm-colab-v2"`):

| Horizon | LightGBM MAE | 7-Day Baseline MAE | Observations | Missed Shortages (Actual, No Receipts) |
| :--- | :---: | :---: | :---: | :---: |
| **7 Days** | `3.121` | `3.288` | 2,800 | `0 / 320` |
| **14 Days** | `3.129` | `3.283` | 5,600 | `0 / 320` |
| **30 Days** | `3.181` | `3.288` | 12,000 | `0 / 320` |

---

## 📐 Inclusive Expiry & Deterministic Stock Monitoring

Stock health and alert generation are handled deterministically in `server/src/stock.js` and `server/src/monitor.js`:

1. **Inclusive Expiry Semantics (`usableUnits`)**: A batch is usable on `day` if `expiry_date >= day`. Any batch with `expiry_date < today` contributes `0` units to available stock totals.
2. **Three Alert Categories**:
   - `low_stock`: Triggered when aggregated usable stock for `(facility_id, medicine_id)` drops below `min_stock_limit` (severity `critical` if `<= max(5, floor(min_stock_limit * 0.35))`, otherwise `warning`).
   - `expiring_soon`: Triggered for non-zero batches where `expiry_date <= today + EXPIRY_WARNING_DAYS` (default `30` days; `critical` if already expired, `warning` if upcoming).
   - `predicted_shortage`: Triggered when stored ML forecasts predict `stockout_predicted = true` (`critical`), citing the earliest `forecast_date` and `projected_unmet_demand`.
3. **Deduplication & Auto-Resolution**: Each alert uses a deterministic `dedupe_key` (`<alert_type>:<facility_id>:<medicine_id>[:<lot_number>]`) enforced by a partial unique index (`idx_notifications_open_dedupe` where `status = 'open'`) in PostgreSQL. When stock or forecasts recover, `resolveNotificationsByDedupeKeys()` automatically transitions open/acknowledged alerts to `resolved`.

---

## 🔐 Facility-Scoped Access Control & Atomic Forecast Publication

```text
Authorization: Bearer <token>
 ├── Supabase Mode ──▶ supabase.auth.getUser(token) ──▶ app_metadata.network_admin === true  (All facilities)
 │                                                  └── app_metadata.facility_id = "F001"   (Scoped to F001)
 └── Demo Mode (MEDGRID_DEMO=1) ───────────────────────▶ "demo-network" / "demo-F001".."demo-F005"
```

- **PostgreSQL Row Level Security (`supabase/forecast_access.sql`)**: Enables `SELECT` policies (`MedGrid catalog` and `Assigned facility`) for `authenticated` users based on `auth.jwt()->'app_metadata'`, while backend writes use `service_role`.
- **Atomic Forecast Publication**: `publish_forecasts(payload, facility, medicine)` acquires `pg_advisory_xact_lock(708121)` to delete and insert forecast rows in a single transaction, preventing partial reads during background batch refreshes.
- **Catalog Protection**: Facility-scoped users can manage batches at their own facility, while creating or editing master catalog items in `medicines` requires network administrator privileges.

---

## 📧 Transactional Alerting & Storage Modes

### 1. Brevo Email Gateway (`server/src/brevo.js`)
- **Dual Transport Support**: Automatically uses **Nodemailer SMTP** (`smtp-relay.brevo.com:587`) when `BREVO_API_KEY` starts with `xsmtpsib-`, or **Brevo v3 REST API** (`https://api.brevo.com/v3/smtp/email`) for `xkeysib-` keys.
- **Rate-Limited & Hardened Endpoints**: Email triggers (`/api/alerts/deliver`, `/api/alerts/:id/send-email`, and `/api/email/send`) are rate-limited to `15` requests/min per IP, and Gemini explanation requests (`/api/redistribution/explain`) are rate-limited to `30` requests/min per IP. Express enforces a `256kb` JSON payload limit and security response headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`).
- **HTML & Plain-Text Templates**: Dispatches color-coded severity badges (`CRITICAL`, `WARNING`, `INFO`) with HTML-escaped payload fields.

### 2. Dual Storage & Realtime Modes (`server/src/db.js`)
- **Supabase Cloud Mode**: Activated when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set. The frontend subscribes to `postgres_changes` on `medicines`, `inventory`, `forecasts`, and `notifications`.
- **Local Seeded Mode**: Activated automatically when Supabase credentials are omitted. Auto-seeds `server/data/local_db.json` from `consumption.csv` (last 45 days per pair) and `predictions.csv`, with atomic temp-file writes and 15-second UI alert polling.

---

## 📂 Repository Structure

```text
MedGrid/
├── compose.yaml                     # Multi-container Compose stack (ml_service, api, frontend)
├── render.yaml                      # Render Blueprint (medgrid-ml, medgrid-api, medgrid-frontend)
├── consumption.csv                  # Historical daily consumption dataset (36,500 rows)
├── predictions.csv                  # Pre-computed forecast seed data (1,400 rows)
├── MedGrid_simulation.ipynb         # Simulation & exploration notebook
├── docs/
│   ├── docker.md                    # Docker Compose deployment & workflow guide
│   └── performance-review.md        # Performance review notes
├── scripts/
│   └── demo.sh                      # Launches ML service (:8001), Express API (:8000), Next.js (:3000)
├── supabase/
│   ├── schema.sql                   # Tables, indexes, RLS enablement, Realtime publication
│   └── forecast_access.sql          # Facility RLS policies & publish_forecasts/current_forecasts RPCs
├── frontend/
│   ├── Dockerfile                   # Multi-stage Next.js standalone production image
│   ├── .env.local.example           # Frontend environment variable template
│   ├── next.config.mjs              # Standalone output toggle (MEDGRID_STANDALONE=1)
│   ├── package.json                 # Next.js 16, React 19, Supabase JS client
│   └── app/
│       ├── layout.tsx               # Root HTML layout & metadata
│       ├── page.tsx                 # Landing page (/)
│       ├── login/page.tsx           # Login page (/login) with one-click Sign in Demo
│       ├── style.css                # Application styles
│       ├── client.ts                # API fetch wrapper, demo session helpers & Supabase client
│       ├── charts.tsx               # Keyboard-accessible SVG charts
│       ├── modals.tsx               # Accessible ARIA dialogs (Inventory, Adjust, Confirm, Email)
│       ├── planning.tsx             # Reorder & delivery lead-time simulator component
│       ├── redistribution.tsx       # Smart redistribution proposals & AI decision insights
│       ├── workspace.tsx            # 5-view workspace shell & state management
│       ├── backend/[...path]/route.ts # Runtime Next.js API proxy (used on Render)
│       └── app/[[...feature]]/
│           └── page.tsx             # Dynamic route handler (/app, /inventory, /forecasting, /redistribution, /alerts)
├── server/
│   ├── Dockerfile                   # Node 22 slim API container
│   ├── .env.example                 # Backend environment variable template
│   ├── package.json                 # Express, Supabase JS, Nodemailer, CORS, dotenv
│   ├── data/
│   │   └── local_db.json            # Auto-generated local JSON database (when Supabase is unset)
│   └── src/
│       ├── index.js                 # Express routes, background forecast & monitor loops
│       ├── config.js                # Environment configuration loader
│       ├── db.js                    # Dual Supabase / local JSON data access layer
│       ├── access.js                # Strict JWT / demo-token auth & facility scoping middleware
│       ├── stock.js                 # Inclusive expiry usableUnits & stockTotals helpers
│       ├── redistribution.js        # Inter-facility surplus matching & AI decision intelligence
│       ├── monitor.js               # Deterministic low-stock, expiry & ML shortage monitor
│       ├── brevo.js                 # Brevo v3 REST API & Nodemailer SMTP email dispatcher
│       ├── seed.js                  # Supabase database seeding script
│       ├── access.test.js           # Auth & stockTotals unit tests
│       ├── stock.test.js            # Stock & expiry helper unit tests
│       ├── redistribution.test.js   # Redistribution & expiry-waste unit tests
│       └── api.test.js              # Express API integration tests
└── ml_service/
    ├── Dockerfile                   # Python 3.12 slim container (auto-trains if .pkl missing)
    ├── requirements.txt             # FastAPI, Uvicorn, LightGBM, scikit-learn, pandas, joblib
    ├── app.py                       # FastAPI inference service (/health, /predict, /predict-batch)
    ├── train_model.py               # Feature engineering, 28-day validation, full refit
    ├── backtest.py                  # 4-origin recursive backtest evaluation script
    ├── test_app.py                  # FastAPI TestClient unit tests
    ├── demand_model.pkl             # Trained LightGBM model artifact
    ├── metrics.json                 # Holdout validation MAE & training metadata
    └── backtest.json                # Recursive backtest metrics across 7/14/30-day horizons
```

---

## 🚀 Quickstart & Local Setup

### 1. Prerequisites
- Node.js 22+ and npm
- Python 3.12+

### 2. Clone Repository
```bash
git clone https://github.com/TaparePradnya/MedGrid.git
cd MedGrid
```

### 3. Set Up Python ML Environment & Train Model
```bash
python3 -m venv .venv
.venv/bin/pip install -r ml_service/requirements.txt
.venv/bin/python ml_service/train_model.py
```

*(Optional: Regenerate `ml_service/backtest.json`)*
```bash
.venv/bin/python -m ml_service.backtest
```

### 4. Install Backend & Frontend Dependencies
```bash
npm install --prefix server
npm ci --prefix frontend
```

### 5. Configure Environment Variables (Optional for Local Mode)
Copy `server/.env.example` to `server/.env` and `frontend/.env.local.example` to `frontend/.env.local`. If omitted, MedGrid runs in local seeded mode (`server/data/local_db.json`) with demo personas enabled (`MEDGRID_DEMO=1`).

Create `server/.env`:
```ini
PORT=8000
FRONTEND_ORIGIN=http://localhost:3000
ML_SERVICE_URL=http://127.0.0.1:8001
MEDGRID_DEMO=1

# Supabase (leave blank for local JSON mode)
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key

# Brevo Transactional Email (optional)
BREVO_API_KEY=your-brevo-api-key
BREVO_SMTP_USER=your-smtp-user@smtp-brevo.com
BREVO_SMTP_HOST=smtp-relay.brevo.com
BREVO_SMTP_PORT=587
BREVO_SENDER_EMAIL=verified-sender@yourdomain.com
BREVO_SENDER_NAME=MedGrid Smart Inventory
BREVO_ALERT_RECIPIENT=ops-team@yourdomain.com

# Monitoring & AI Briefing
EXPIRY_WARNING_DAYS=30
MONITOR_INTERVAL_MS=60000
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
```

Create `frontend/.env.local`:
```ini
NEXT_PUBLIC_API_URL=http://localhost:8000
NEXT_PUBLIC_MEDGRID_DEMO=1
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
```

*(If using Supabase)* Run `supabase/schema.sql` then `supabase/forecast_access.sql` in the Supabase SQL Editor, and seed the database:
```bash
npm run seed --prefix server
```

### 6. Launch Application
```bash
./scripts/demo.sh
```
Open [http://localhost:3000/app](http://localhost:3000/app).

---

## 🐳 Docker Deployment

Run the full 3-service stack (`ml_service`, `api`, `frontend`) with Docker Compose v2.20+:

```bash
# Build and start all services with health checks
docker compose up -d --build --wait --wait-timeout 180

# Check running containers
docker compose ps

# Stop and remove containers
docker compose down
```

Optional root `.env` overrides for Compose:
```ini
WEB_PORT=3100
API_PORT=8100
ML_PORT=8001
MEDGRID_DEMO=1
EXPIRY_WARNING_DAYS=30
SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
```

### Render Cloud Deployment (`render.yaml`)

Deploy all three Docker services (`medgrid-ml`, `medgrid-api`, `medgrid-frontend`) using the included [render.yaml](render.yaml) Blueprint:
- **`medgrid-ml`**: Binds `${PORT:-8001}` dynamically and protects `/predict` & `/predict-batch` with an auto-generated `ML_SERVICE_SECRET` (`x-ml-secret` header).
- **`medgrid-api`**: Resolves `ML_SERVICE_URL`, allows `https://medgrid-frontend-*.onrender.com` via CORS when `RENDER` is set, and runs in local seeded mode unless `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` are provided.
- **`medgrid-frontend`**: Proxies `/backend/*` through `frontend/app/backend/[...path]/route.ts` using runtime `API_URL` / `NEXT_PUBLIC_API_URL`, avoiding Docker build-arg coupling.

---

## 📡 REST API Reference

### Express Backend (`:8000` local / `:8100` Docker)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Returns API, database mode (`supabase-postgres` or `local-seeded-store`), ML service status, and Brevo status. |
| `GET` | `/api/me` | Returns `{ facility_id, network_admin }` for the authenticated token. |
| `GET` | `/api/dashboard` | Returns KPIs, `facilities`, `stockByMedicineChart`, `demandVsStockChart`, `recentAlerts`, `planning`, and `quality`. |
| `GET` | `/api/inventory` | Paginated, searchable, and filterable batches (`?search=&facility_id=&status=all\|low_stock\|expiring_soon\|healthy`). |
| `POST` | `/api/inventory` | Creates a new inventory batch (and upserts medicine catalog if network admin), logs `receipt`, runs monitor. |
| `PUT` | `/api/inventory/:id` | Updates batch fields (and catalog metadata if network admin), logs `adjustment`, runs monitor. |
| `POST` | `/api/inventory/:id/adjust` | Adjusts batch stock (`{ "type": "receipt" \| "issue", "quantity": 10, "reason": "..." }`). |
| `DELETE` | `/api/inventory/:id` | Deletes a batch and re-runs the stock monitor. |
| `GET` | `/api/forecasting` | Returns stored forecasts (`?facility_id=F001&medicine_id=M001&horizon=14`), `planning` series, `quality` backtest metrics, and recent transactions. |
| `POST` | `/api/forecasting/run` | Runs live ML inference via `ml_service/predict`, replaces stored forecasts for the pair, and runs monitor. |
| `GET` | `/api/redistribution` | Computes surplus-to-shortage inter-facility transfer proposals (`?transit_days=1`) and AI decision insights. |
| `POST` | `/api/redistribution/explain` | Accepts an insight ID and transit time (`30` req/min per IP). Returns a Gemini explanation of the authorized recommendation, or the planner text when no key is configured. |
| `POST` | `/api/redistribution/execute` | Executes an authorized inter-facility transfer, updating donor/recipient lots and logging `issue`/`receipt` transactions. |
| `GET` | `/api/alerts` | Paginated alerts (`?status=all\|open\|acknowledged\|resolved&alert_type=all\|low_stock\|predicted_shortage\|expiring_soon`). |
| `POST` | `/api/alerts/:id/acknowledge` | Marks an alert as `acknowledged`. |
| `POST` | `/api/alerts/check` | Manually triggers `runStockMonitor()`. |
| `POST` | `/api/alerts/deliver` | Triggers live Brevo email digest delivery for open/pending alerts (`15` req/min per IP) and marks pending open alerts as `sent`. |
| `POST` | `/api/alerts/:id/send-email` | Sends a Brevo email for a specific alert (`15` req/min per IP). |
| `POST` | `/api/email/send` | Sends a custom network summary email via Brevo (network admin only, `15` req/min per IP). |

### Python ML Inference Service (`:8001`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Returns `{ status, model_loaded, model_version, trained_through }`. |
| `POST` | `/predict` | Single-series recursive demand forecast (`horizon`: `1`–`90` days). |
| `POST` | `/predict-batch` | Vectorized NumPy batch forecast across multiple `(facility_id, medicine_id)` items. |

---

## 🧪 Automated Testing Suite

### Backend Unit & API Integration Tests (`node:test`)
```bash
npm test --prefix server
npm run lint --prefix frontend
```

The **26 Node tests** cover access control, inventory arithmetic, redistribution, dashboard/plan caching, live delivery, rate limiting, concurrent dispatch, and Gemini success/failure handling. The suite enforces 100% line coverage across `stock.js`, `redistribution.js`, `access.js`, and `briefing.js`. The latency diagnostic reports p95 over 40 warm local HTTP requests with a facility demo identity.

### Python ML Service Tests (`unittest`)
```bash
.venv/bin/python -m unittest -v ml_service/test_app.py
```
All **3 tests pass**: `/health`, `/predict` & vectorized `/predict-batch` (including `moving-avg-fallback`), and `400` validation on empty history.

### Frontend Production Build & TypeScript Check
```bash
npm run build --prefix frontend
```

---

## ⚠️ Known Limitations & Roadmap

- **Database Query Scaling:** In Supabase mode, `db.getInventory()`, `db.getMedicines()`, and `db.getNotifications()` currently fetch full table rows before in-memory aggregation; SQL views or RPC aggregations would improve scaling for large multi-year deployments.
- **Cold-Start Fallback:** Unseen facility or medicine codes fall back to a weighted moving average until `train_model.py` is re-run.
- **License File:** No `LICENSE` file is currently committed in the repository.

---

## 📄 License

No `LICENSE` file is currently present in this repository (license terms are unspecified).

- **Repository:** [https://github.com/TaparePradnya/MedGrid](https://github.com/TaparePradnya/MedGrid)

### Gemini and deployment

Set `GEMINI_API_KEY` in `server/.env` and optionally override `GEMINI_MODEL` (defaults to `gemini-3.5-flash-lite`). In Redistribution, select **Explain recommendation** to send that facility’s planning insight to Gemini. Quantities and transfer decisions come from the deterministic planner. Warm dashboard and redistribution responses are cached for three seconds and API inventory, alert, and forecast updates invalidate the cache.

Apply `supabase/schema.sql` followed by `supabase/forecast_access.sql` when setting up Supabase. Existing installations need the new `transfer_lot` function and its service-role grant. PostgreSQL commits the donor debit, recipient credit and both ledger entries together. Local demo mode uses single-process in-memory updates with deferred JSON persistence.

GitHub Actions runs lint, coverage-gated API tests, Python ML tests and the production frontend build. Version tags beginning with `v` publish three Docker images to GitHub Container Registry after verification. Configure repository variables `PUBLIC_API_URL`, `SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` for the release frontend. Production API deployments should use Supabase authentication with `MEDGRID_DEMO=0`.
