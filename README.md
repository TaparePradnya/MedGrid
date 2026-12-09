# 🏥 MedGrid: Smart Medicine Inventory & ML Demand Forecasting Platform
### Multi-Facility Real-Time Stock Intelligence, LightGBM Forecasting & Automated Alerting
#### Powered by Next.js 16, Node.js + Express, Python FastAPI (LightGBM), Supabase Realtime & Brevo

[![Next.js](https://img.shields.io/badge/Frontend-Next.js%2016-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![Node.js](https://img.shields.io/badge/Backend-Node.js%2022%20%2B%20Express-339933?logo=nodedotjs&logoColor=white)](https://expressjs.com/)
[![FastAPI](https://img.shields.io/badge/ML%20Service-FastAPI%200.121-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![LightGBM](https://img.shields.io/badge/Model-LightGBM%204.6.0-02569B)](https://lightgbm.readthedocs.io/)
[![Supabase](https://img.shields.io/badge/Database-Supabase%20PostgreSQL%20%26%20Realtime-3ECF8E?logo=supabase&logoColor=white)](https://supabase.com/)
[![Brevo](https://img.shields.io/badge/Email-Brevo%20API%20%26%20SMTP-0B996E)](https://www.brevo.com/)
[![Docker](https://img.shields.io/badge/Deploy-Docker%20Compose-2496ED?logo=docker&logoColor=white)](https://docs.docker.com/compose/)

---

## 🌐 Application Views & Local Endpoints

> **Deployment Note:** No public hosted deployment URL is currently configured in this repository. Screenshots are not yet included. Below are the local development and Docker Compose endpoints.

| Portal / Service | Local (`demo.sh`) | Docker Compose | Description |
| :--- | :--- | :--- | :--- |
| **Landing Page** | [http://localhost:3000](http://localhost:3000) | [http://localhost:3100](http://localhost:3100) | Network overview (`F001`–`F005`) and workflow introduction |
| **Operations Dashboard** | [http://localhost:3000/app](http://localhost:3000/app) | [http://localhost:3100/app](http://localhost:3100/app) | Live KPIs, Bento Grid charts, medicine watchlist, and recent alerts |
| **Inventory Control** | [http://localhost:3000/app/inventory](http://localhost:3000/app/inventory) | [http://localhost:3100/app/inventory](http://localhost:3100/app/inventory) | Batch/lot CRUD, `+ Stock` / `- Issue` adjustments, search & filters |
| **ML Demand Forecasting** | [http://localhost:3000/app/forecasting](http://localhost:3000/app/forecasting) | [http://localhost:3100/app/forecasting](http://localhost:3100/app/forecasting) | 7/14/30-day LightGBM demand forecasts and shortage risk dates |
| **Alerts & Email Console** | [http://localhost:3000/app/alerts](http://localhost:3000/app/alerts) | [http://localhost:3100/app/alerts](http://localhost:3100/app/alerts) | Low-stock, expiry, and ML shortage alerts with Brevo email modal |
| **Express API Health** | [http://localhost:8000/health](http://localhost:8000/health) | [http://localhost:8100/health](http://localhost:8100/health) | Reports API, database mode, ML service, and Brevo status |
| **Python ML Service** | [http://localhost:8001/health](http://localhost:8001/health) | [http://localhost:8001/health](http://localhost:8001/health) | FastAPI health check (`model_loaded`, `model_version`, `trained_through`) |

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
        AUTH["Auth Middleware (Supabase JWT / Demo Tokens)"]
        ROUTES["REST API (/api/dashboard, /inventory, /forecasting, /alerts, /email)"]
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
        DASH["Dashboard (/app) · KPIs & Bento Grid Charts"]
        INV["Inventory (/app/inventory) · Lot CRUD & Stock Adjustments"]
        FORE["Forecasting (/app/forecasting) · Demand Trajectory & Coverage"]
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
| **1** | **Series Preparation** | `_prepare_series()` in `ml_service/app.py` | Aggregates same-day `requested_qty`, zero-fills missing calendar days, and left-pads series shorter than 28 days with their mean. |
| **2** | **Feature Engineering** | 12-feature vector (`FEATURES`) | Extracts `facility_id`, `medicine_id` (categorical), `weekday`, `is_weekend`, `month`, `lag_1`, `lag_7`, `lag_14`, `mean_7`, `mean_28`, `std_7`, and `trend_ratio` (`mean_7 / (mean_28 + 1.0)`). |
| **3** | **Model Training** | `LGBMRegressor` in `ml_service/train_model.py` | `n_estimators=150`, `learning_rate=0.04`, `num_leaves=23`, `min_child_samples=25`, `subsample=0.85`, `colsample_bytree=0.85`. Validated on final 28 days, then refit on full history (`demand_model.pkl`). |
| **4** | **Recursive Inference** | `/predict` & vectorized `/predict-batch` | Predicts `demand = max(0, booster.predict(...))` step-by-step up to `horizon` days, appending each prediction to update rolling lags/means and computing `projected_stock`, `projected_unmet_demand`, and `stockout_predicted`. |
| **5** | **Cold-Start Fallback** | `moving-avg-fallback` | Automatically engages `0.6 * mean_7 + 0.4 * mean_28` when `demand_model.pkl` is missing or a `(facility_id, medicine_id)` pair was unseen during training. |

### Evaluation & Backtest Metrics
- **Holdout Validation (`ml_service/metrics.json`):** `MAE = 3.1513` (`model_version: "lightgbm-colab-v2"`, `36,500` rows, trained through `2026-12-06`).
- **4-Origin Recursive Backtest (`ml_service/backtest.py` & `ml_service/backtest.json`):** Evaluated across 4 weekly origins (`2026-10-16` to `2026-11-06`) against a 7-day moving-average baseline:

| Horizon | LightGBM MAE | 7-Day Baseline MAE | Observations | Missed Shortages (Actual, No Receipts) |
| :--- | :---: | :---: | :---: | :---: |
| **7 Days** | `3.124` | `3.288` | 2,800 | `0 / 320` |
| **14 Days** | `3.125` | `3.283` | 5,600 | `0 / 320` |
| **30 Days** | `3.168` | `3.288` | 12,000 | `0 / 320` |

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
- **Rate-Limited Endpoints**: Manual email triggers (`/api/alerts/:id/send-email` and `/api/email/send`) are rate-limited to `15` requests per minute per IP.
- **HTML & Plain-Text Templates**: Dispatches color-coded severity badges (`CRITICAL`, `WARNING`, `INFO`) with HTML-escaped payload fields.

### 2. Dual Storage & Realtime Modes (`server/src/db.js`)
- **Supabase Cloud Mode**: Activated when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set. The frontend subscribes to `postgres_changes` on `medicines`, `inventory`, `forecasts`, and `notifications`.
- **Local Seeded Mode**: Activated automatically when Supabase credentials are omitted. Auto-seeds `server/data/local_db.json` from `consumption.csv` (last 45 days per pair) and `predictions.csv`, with atomic temp-file writes and 15-second UI alert polling.

---

## 📂 Repository Structure

```text
MedGrid/
├── compose.yaml                     # Multi-container Compose stack (ml_service, api, frontend)
├── consumption.csv                  # Historical daily consumption dataset (36,500 rows)
├── predictions.csv                  # Pre-computed forecast seed data (1,400 rows)
├── MedGrid_simulation.ipynb         # Simulation & exploration notebook
├── docs/
│   ├── docker.md                    # Docker notes (note: references an earlier stack)
│   └── performance-review.md        # Performance review notes
├── scripts/
│   └── demo.sh                      # Launches ML service (:8001), Express API (:8000), Next.js (:3000)
├── supabase/
│   ├── schema.sql                   # Tables, indexes, RLS enablement, Realtime publication
│   └── forecast_access.sql          # Facility RLS policies & publish_forecasts/current_forecasts RPCs
├── frontend/
│   ├── Dockerfile                   # Multi-stage Next.js standalone production image
│   ├── next.config.mjs              # Standalone output toggle (MEDGRID_STANDALONE=1)
│   ├── package.json                 # Next.js 16, React 19, Supabase JS client
│   └── app/
│       ├── layout.tsx               # Root HTML layout & metadata
│       ├── page.tsx                 # Landing page (/)
│       ├── style.css                # Application styles
│       ├── client.ts                # API fetch wrapper & Supabase browser client
│       ├── charts.tsx               # StockBarChart, DemandLineChart, ForecastDonutChart
│       ├── planning.tsx             # Reorder & delivery simulation component
│       ├── workspace.tsx            # 4-view workspace shell & state management
│       └── app/[[...feature]]/
│           └── page.tsx             # Dynamic route handler (/app, /inventory, /forecasting, /alerts)
├── server/
│   ├── Dockerfile                   # Node 22 slim API container
│   ├── package.json                 # Express, Supabase JS, Nodemailer, CORS, dotenv
│   ├── data/
│   │   └── local_db.json            # Auto-generated local JSON database (when Supabase is unset)
│   └── src/
│       ├── index.js                 # Express routes, background forecast & monitor loops
│       ├── config.js                # Environment configuration loader
│       ├── db.js                    # Dual Supabase / local JSON data access layer
│       ├── access.js                # JWT / demo-token auth & facility scoping middleware
│       ├── stock.js                 # Inclusive expiry usableUnits & stockTotals helpers
│       ├── monitor.js               # Deterministic low-stock, expiry & ML shortage monitor
│       ├── brevo.js                 # Brevo v3 REST API & Nodemailer SMTP email dispatcher
│       ├── seed.js                  # Supabase database seeding script
│       ├── access.test.js           # Auth & stockTotals unit tests
│       └── stock.test.js            # Stock & expiry helper unit tests
└── ml_service/
    ├── Dockerfile                   # Python 3.12 slim container (auto-trains if .pkl missing)
    ├── requirements.txt             # FastAPI, Uvicorn, LightGBM, scikit-learn, pandas, joblib
    ├── app.py                       # FastAPI inference service (/health, /predict, /predict-batch)
    ├── train_model.py               # Feature engineering, 28-day validation, full refit
    ├── backtest.py                  # 4-origin recursive backtest evaluation script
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
> **Note:** No `.env.example` file is currently committed in the repository. If you omit these files, MedGrid runs in local seeded mode (`server/data/local_db.json`) with demo personas enabled.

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

# Monitoring
EXPIRY_WARNING_DAYS=30
MONITOR_INTERVAL_MS=60000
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
| `GET` | `/api/forecasting` | Returns stored forecasts (`?facility_id=F001&medicine_id=M001&horizon=14`), usable stock, and recent transactions. |
| `POST` | `/api/forecasting/run` | Runs live ML inference via `ml_service/predict`, replaces stored forecasts for the pair, and runs monitor. |
| `GET` | `/api/alerts` | Paginated alerts (`?status=all\|open\|acknowledged\|resolved&alert_type=all\|low_stock\|predicted_shortage\|expiring_soon`). |
| `POST` | `/api/alerts/:id/acknowledge` | Marks an alert as `acknowledged`. |
| `POST` | `/api/alerts/check` | Manually triggers `runStockMonitor()`. |
| `POST` | `/api/alerts/:id/send-email` | Sends a Brevo email for a specific alert (rate-limited to 15 req/min per IP). |
| `POST` | `/api/email/send` | Sends a custom network summary email via Brevo (network admin only, rate-limited to 15 req/min per IP). |

### Python ML Inference Service (`:8001`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Returns `{ status, model_loaded, model_version, trained_through }`. |
| `POST` | `/predict` | Single-series recursive demand forecast (`horizon`: `1`–`90` days). |
| `POST` | `/predict-batch` | Vectorized NumPy batch forecast across multiple `(facility_id, medicine_id)` items. |

---

## 🧪 Automated Testing Suite

Backend unit tests use Node's built-in test runner (`node:test`):

```bash
node --test server/src/access.test.js server/src/stock.test.js
```

Latest observed output (`5` tests across `server/src/access.test.js` and `server/src/stock.test.js`):
- **4 passing:** `hosted verification uses protected claims`, `combine lots and exclude stock after its expiry day`, `excludes expired lots from usableUnits`, `aggregates usable units per facility and medicine`.
- **1 failing:** `anonymous, disabled demo and foreign facilities are denied` (`server/src/access.test.js:13` expects HTTP `401` for anonymous requests, whereas `server/src/access.js` currently calls `next()` with `req.facility = null` when no `Authorization` header is present).

---

## ⚠️ Known Limitations & Roadmap

- **Unwired Planning Component:** `frontend/app/planning.tsx` implements a client-side reorder and delivery-delay simulator (`Planning`), and `/api/dashboard` returns `planning` and `quality` payloads, but `Planning` is not yet rendered in `frontend/app/workspace.tsx`.
- **Stale Docker Doc:** `docs/docker.md` describes an earlier Python-only backend/worker architecture rather than the current Node.js + Express + FastAPI Compose setup in `compose.yaml`.
- **Anonymous API Access:** `server/src/access.js` allows unauthenticated `/api/*` requests when no `Authorization` header is sent (causing the failing assertion in `access.test.js`).
- **Missing Templates & License:** No `.env.example` or `LICENSE` files are currently committed in the repository.

---

## 📄 License

No `LICENSE` file is currently present in this repository (license terms are unspecified).

- **Repository:** [https://github.com/TaparePradnya/MedGrid](https://github.com/TaparePradnya/MedGrid)
