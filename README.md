# MedGrid

**Smart Medicine Inventory Intelligence, Demand Forecasting & Automated Alerting Platform**

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-4.21-000000?logo=express&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.121-009688?logo=fastapi&logoColor=white)
![LightGBM](https://img.shields.io/badge/LightGBM-4.6.0-02569B)
![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL%20%26%20Realtime-3ECF8E?logo=supabase&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

MedGrid is a full-stack medical supply-chain platform for multi-facility medicine inventory management, recursive LightGBM demand forecasting, batch expiry monitoring, and deduplicated transactional email alerting.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Key Features](#2-key-features)
3. [Tech Stack](#3-tech-stack)
4. [System Architecture](#4-system-architecture)
5. [Project Workflow](#5-project-workflow)
6. [Installation & Setup](#6-installation--setup)
7. [Environment Variables](#7-environment-variables)
8. [Usage Guide](#8-usage-guide)
9. [Project Structure](#9-project-structure)
10. [Screenshots / Demo](#10-screenshots--demo)
11. [API Documentation](#11-api-documentation)
12. [Model Details](#12-model-details)
13. [Limitations & Future Enhancements](#13-limitations--future-enhancements)
14. [Contributing Guidelines](#14-contributing-guidelines)
15. [License & Contact](#15-license--contact)

---

## 1. Project Overview

### Problem Statement
Healthcare facilities and regional medical networks frequently experience preventable stockouts of essential medicines alongside financial and clinical waste from expired inventory batches. Static reorder thresholds alone fail to capture day-of-week demand shifts, facility-specific consumption trends, and upcoming lot expirations across distributed locations.

### Proposed Solution
MedGrid unifies **batch-level inventory control**, **deterministic stock and expiry monitoring**, and **machine-learning demand forecasting** into a single operational workspace:
- Tracks usable (non-expired) stock per lot across multiple facilities (`F001`–`F005`) and medicines (`M001`–`M020`).
- Runs a dedicated **Python FastAPI + LightGBM** microservice (`ml_service/`) to project 7-, 14-, and 30-day demand and detect future stockout dates.
- Automatically generates deduplicated alerts and dispatches formatted **Brevo** email notifications when stock falls below minimum limits, batches approach expiry, or ML forecasts predict unmet demand.
- Operates seamlessly with **Supabase PostgreSQL & Realtime** in production or a zero-configuration **local seeded JSON store** (`server/data/local_db.json`) for offline demos.

### Project Objectives
- **Prevent Stockouts:** Identify projected shortages up to 90 days ahead using recursive LightGBM forecasting.
- **Reduce Expiry Waste:** Track lot-level expiry dates inclusively and flag batches within a configurable warning window (`EXPIRY_WARNING_DAYS`, default `30` days).
- **Eliminate Alert Fatigue:** Deduplicate open alerts using deterministic `dedupe_key` identifiers and auto-resolve alerts once stock or forecast health recovers.
- **Enforce Facility Isolation:** Scope data access to individual facilities or network-wide administrators via Supabase JWT `app_metadata` claims and PostgreSQL Row Level Security (RLS).

---

## 2. Key Features

- **Real-Time Operations Dashboard (`/app`):** Live KPIs (total medicines, available usable stock, low-stock count, predicted 14-day shortages), interactive SVG charts (14-day Demand vs. Projected Stock line chart, Stock vs. Minimum Limit bar chart), medicine watchlist, and recent active alerts.
- **Batch & Lot Inventory Control (`/app/inventory`):** Full CRUD for medicine batches, quick `+ Stock` (receipt) and `- Issue` (dispense) adjustments, automatic transaction audit logging, search by code/name/lot/category, status filtering (`low_stock`, `expiring_soon`, `healthy`), and pagination.
- **ML Demand Forecasting (`/app/forecasting`):** On-demand and background 7-, 14-, and 30-day demand forecasts per facility and medicine, projected stock depletion trajectory, demand coverage donut chart, and first predicted shortage date.
- **Automated Alerting & Brevo Email Dispatch (`/app/alerts`):** Monitors `low_stock`, `expiring_soon`, and `predicted_shortage` conditions; provides toast notifications, alert acknowledgement, manual monitor triggers, and a custom/alert **Send Email** modal backed by Brevo REST API v3 or SMTP relay.
- **Dual Storage & Realtime Mode:** Connects to Supabase PostgreSQL with `postgres_changes` live subscriptions, or automatically seeds `server/data/local_db.json` from `consumption.csv` and `predictions.csv` when Supabase credentials are omitted.
- **Role-Based Facility Access:** Supports Supabase Auth JWT `app_metadata` (`facility_id` or `network_admin: true`) with PostgreSQL RLS policies (`supabase/forecast_access.sql`), plus local demo tokens (`demo-network`, `demo-F001`–`demo-F005`) when `MEDGRID_DEMO=1`.

---

## 3. Tech Stack

| Layer | Technologies & Versions |
| :--- | :--- |
| **Frontend** | Next.js `^16.0.0`, React `^19.2.0`, TypeScript `^5.8.0`, Custom SVG Charts, CSS |
| **Backend API** | Node.js 22 (ESM), Express `^4.21.2`, `cors` `^2.8.5`, `dotenv` `^16.4.7` |
| **ML Inference Service** | Python 3.12, FastAPI `0.121.3`, Uvicorn `0.38.0`, LightGBM `4.6.0`, scikit-learn `>=1.5,<2`, pandas `>=2.2,<3`, numpy `>=1.26`, joblib `>=1.4`, Pydantic `>=2.0` |
| **Database & Realtime** | Supabase PostgreSQL (`@supabase/supabase-js` `^2.49.0`), Supabase Realtime (`postgres_changes`), PostgreSQL RLS & PL/pgSQL RPCs; Local JSON fallback store |
| **Email & Notifications** | Brevo Transactional Email API v3 (`https://api.brevo.com/v3/smtp/email`), Nodemailer `^10.6.4` (Brevo SMTP relay) |
| **DevOps & Containerization** | Docker, Docker Compose (`compose.yaml`), Bash (`scripts/demo.sh`) |

---

## 4. System Architecture

```mermaid
flowchart LR
    UI["Next.js Frontend<br/>(:3000 local / :3100 Docker)<br/>Dashboard · Inventory · Forecasting · Alerts"]
    API["Node.js + Express API<br/>(:8000 local / :8100 Docker)<br/>Auth · CRUD · Stock Monitor · Scheduler"]
    ML["Python FastAPI + LightGBM<br/>(:8001)<br/>/predict · /predict-batch"]
    DB[("Supabase PostgreSQL<br/>(or local_db.json)")]
    RT["Supabase Realtime<br/>(postgres_changes)"]
    Brevo["Brevo Email Service<br/>(REST v3 API / SMTP)"]

    UI -->|"REST JSON + Bearer Token"| API
    RT <-->|"Live Table Subscriptions"| UI
    API -->|"Read / Write & RPCs"| DB
    API -->|"Single & Batch Inference"| ML
    API -->|"Deduplicated Alert & Summary Emails"| Brevo
```

### Architectural Highlights
- **ML Exclusivity:** The Python FastAPI service (`ml_service/app.py`) is used exclusively for demand forecasting. Threshold checks (`low_stock`, `expiring_soon`, `predicted_shortage`) are evaluated deterministically in `server/src/monitor.js`.
- **Atomic Forecast Publication:** In Supabase mode, `server/src/db.js` calls the `publish_forecasts` PL/pgSQL function (`supabase/forecast_access.sql`), which acquires a transaction-level advisory lock (`pg_advisory_xact_lock(708121)`) to replace forecast rows atomically.
- **Usable Stock Semantics:** `server/src/stock.js` treats expiry dates as inclusive (`expiry_date < today` is expired and excluded from `usableUnits`).
- **Backend Secret Isolation:** `SUPABASE_SERVICE_ROLE_KEY` and `BREVO_API_KEY` remain strictly on the Express backend and are never exposed to the browser bundle.

---

## 5. Project Workflow

1. **Startup & Seeding:**
   - On launch, `server/src/index.js` checks whether `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are configured. If not, `server/src/db.js` auto-seeds `server/data/local_db.json` from `consumption.csv` (last 45 days of history per facility/medicine) and `predictions.csv`.
   - `runStockMonitor()` runs immediately on startup and every `MONITOR_INTERVAL_MS` (default `60000` ms).
   - `runBackgroundForecastCycle()` runs 4 seconds after startup and every `120000` ms whenever `forecastsDirty` is flagged by inventory mutations.
2. **Inventory Mutation:**
   - Creating, editing, adjusting (`receipt`/`issue`), or deleting a batch via `/api/inventory` updates the batch, writes an audit record to `transactions`, sets `forecastsDirty = true`, and runs `runStockMonitor()`.
3. **ML Demand Forecasting:**
   - Triggered manually via `POST /api/forecasting/run` or automatically in batch via `runBackgroundForecastCycle()`.
   - Express aggregates up to 45 days of recent `transactions` and current usable stock, then calls `POST /predict` or `POST /predict-batch` on `ml_service`.
   - Forecast results are persisted via `replaceForecasts` / `replaceAllForecasts`, followed by a stock monitor pass.
4. **Alert Deduplication & Email Dispatch:**
   - `runStockMonitor()` generates `dedupe_key` strings (`low_stock:<facility>:<medicine>`, `expiring_soon:<facility>:<medicine>:<lot>`, `predicted_shortage:<facility>:<medicine>`).
   - Existing open/acknowledged alerts with the same `dedupe_key` are not duplicated; healthy pairs are automatically marked `resolved`.
   - New alerts asynchronously trigger `sendAlertEmail()` via Brevo and record delivery metadata (`email_sent`, `email_status`, `email_provider_id`).

---

## 6. Installation & Setup

### Option A: Docker Compose (Recommended)

**Prerequisites:** Docker Desktop or Docker Engine with Compose v2.20+.

From the project root:

```sh
docker compose up -d --build --wait --wait-timeout 180
```

Verify running services:
- **Frontend:** [http://localhost:3100](http://localhost:3100) (Workspace at [http://localhost:3100/app](http://localhost:3100/app))
- **Express API Health:** [http://localhost:8100/health](http://localhost:8100/health)
- **Python ML Service Health:** [http://localhost:8001/health](http://localhost:8001/health)

To stop the stack:

```sh
docker compose down
```

---

### Option B: Local Development (Without Docker)

**Prerequisites:** Node.js 22+, Python 3.12+, npm.

1. **Set up Python ML environment & train the model:**
   ```sh
   python3 -m venv .venv
   .venv/bin/pip install -r ml_service/requirements.txt
   .venv/bin/python ml_service/train_model.py
   ```
   *(Optional: Regenerate recursive backtest metrics in `ml_service/backtest.json`)*
   ```sh
   .venv/bin/python -m ml_service.backtest
   ```

2. **Install Backend & Frontend dependencies:**
   ```sh
   npm install --prefix server
   npm ci --prefix frontend
   ```

3. **Configure Supabase & Brevo (Optional — skip for local seeded mode):**
   - Create `server/.env` and `frontend/.env.local` using the templates in [Environment Variables](#7-environment-variables).
   - In the Supabase SQL Editor, execute `supabase/schema.sql` followed by `supabase/forecast_access.sql`.
   - Seed Supabase with initial data:
     ```sh
     npm run seed --prefix server
     ```
   - For Supabase Auth users, assign `app_metadata` via an administrator:
     - Facility user: `{"facility_id": "F001"}`
     - Network administrator: `{"network_admin": true}`

4. **Start all 3 services:**
   ```sh
   ./scripts/demo.sh
   ```
   Open [http://localhost:3000/app](http://localhost:3000/app).

5. **Run Backend Unit Tests:**
   ```sh
   node --test server/src/access.test.js server/src/stock.test.js
   ```

---

## 7. Environment Variables

> **Note:** No `.env.example` file is currently committed in the repository. Create `server/.env` and `frontend/.env.local` (for local runs) or a root `.env` (for Docker Compose) using the templates below. Never commit real credentials or API keys.

### Backend (`server/.env`)

```dotenv
# Server & Service URLs
PORT=8000
FRONTEND_ORIGIN=http://localhost:3000
ML_SERVICE_URL=http://127.0.0.1:8001

# Demo Persona Auth (set to 1 to allow demo-network / demo-F001..F005 tokens when Supabase is unconfigured)
MEDGRID_DEMO=1

# Supabase (leave blank to use local_db.json)
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key

# Brevo Email Notifications (optional)
# Supports Brevo v3 API key (xkeysib-...) or SMTP key (xsmtpsib-...)
BREVO_API_KEY=your-brevo-api-key
BREVO_SMTP_USER=your-smtp-user@smtp-brevo.com
BREVO_SMTP_HOST=smtp-relay.brevo.com
BREVO_SMTP_PORT=587
BREVO_SENDER_EMAIL=verified-sender@yourdomain.com
BREVO_SENDER_NAME=MedGrid Smart Inventory
BREVO_ALERT_RECIPIENT=ops-team@yourdomain.com

# Monitoring Intervals
EXPIRY_WARNING_DAYS=30
MONITOR_INTERVAL_MS=60000
```

### Frontend (`frontend/.env.local`)

```dotenv
NEXT_PUBLIC_API_URL=http://localhost:8000
NEXT_PUBLIC_MEDGRID_DEMO=1
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
```

### Docker Compose (optional root `.env`)

```dotenv
WEB_PORT=3100
API_PORT=8100
ML_PORT=8001
MEDGRID_DEMO=1
EXPIRY_WARNING_DAYS=30
SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
```

---

## 8. Usage Guide

1. **Landing Page (`/`):** Overview of the five-facility network (`F001`–`F005`) and core workflow with a **Launch dashboard** link to `/app`.
2. **Dashboard (`/app`):**
   - Filter metrics by a specific facility or view network-wide totals (`All facilities`).
   - Inspect KPIs, the 14-day Demand vs. Projected Stock chart, Medicine Watchlist, Stock vs. Minimum Limit bar chart, and Active Notifications.
3. **Inventory (`/app/inventory`):**
   - Search by medicine code, name, lot number, or category; filter by facility and stock status.
   - Click **+ Add Medicine / Batch** to create a new lot (creating new catalog medicines requires network admin privileges).
   - Use `+ Stock` / `- Issue` on any row to record receipts or dispensations, or edit/delete batches.
4. **Forecasting (`/app/forecasting`):**
   - Select a facility, medicine, and horizon (`7`, `14`, or `30` days).
   - Click **Refresh ML Forecast** to run live inference via `ml_service` and view daily predicted demand, projected stock, unmet demand, and shortage risk.
5. **Alerts (`/app/alerts`):**
   - Filter alerts by type (`low_stock`, `predicted_shortage`, `expiring_soon`) and status (`open`, `acknowledged`, `resolved`).
   - Acknowledge open alerts, trigger an immediate stock/expiry check, or click **Email** (on an alert row or in the top bar) to send formatted notifications via Brevo.

---

## 9. Project Structure

```text
MedGrid/
├── compose.yaml                     # Multi-container setup (ml_service, api, frontend)
├── consumption.csv                  # Historical daily consumption dataset (36,500 rows)
├── predictions.csv                  # Pre-computed forecast seed data (1,400 rows)
├── MedGrid_simulation.ipynb         # Exploration / simulation notebook
├── docs/
│   ├── docker.md                    # Docker notes (note: references an earlier stack)
│   └── performance-review.md        # Performance review notes
├── scripts/
│   └── demo.sh                      # Starts ML service, Express API, and Next.js dev server
├── supabase/
│   ├── schema.sql                   # Tables, indexes, RLS enablement, Realtime publication
│   └── forecast_access.sql          # Facility RLS policies & publish_forecasts/current_forecasts RPCs
├── frontend/
│   ├── Dockerfile                   # Multi-stage Next.js standalone production image
│   ├── next.config.mjs              # Standalone output toggle (MEDGRID_STANDALONE=1)
│   ├── package.json                 # Next.js 16, React 19, Supabase JS client
│   └── app/
│       ├── layout.tsx               # Root HTML layout & metadata
│       ├── page.tsx                 # Marketing / network overview landing page (/)
│       ├── style.css                # Application styles
│       ├── client.ts                # API fetch wrapper & Supabase browser client
│       ├── charts.tsx               # StockBarChart, DemandLineChart, ForecastDonutChart
│       ├── planning.tsx             # Reorder & delivery simulation component
│       ├── workspace.tsx            # Main 4-view workspace shell & state management
│       └── app/[[...feature]]/
│           └── page.tsx             # Dynamic route handler for /app, /app/inventory, /app/forecasting, /app/alerts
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

## 10. Screenshots / Demo

> **Status:** No application screenshots or hosted live demo URLs are currently included in this repository.

| View | Route | Preview |
| :--- | :--- | :--- |
| **Landing Page** | `/` | *[Placeholder: Add screenshot of Landing Page]* |
| **Dashboard** | `/app` | *[Placeholder: Add screenshot of Bento Grid Dashboard]* |
| **Inventory Control** | `/app/inventory` | *[Placeholder: Add screenshot of Inventory Table & Batch Modal]* |
| **ML Forecasting** | `/app/forecasting` | *[Placeholder: Add screenshot of Forecast Charts & Shortage Table]* |
| **Alerts & Email** | `/app/alerts` | *[Placeholder: Add screenshot of Alerts Feed & Brevo Email Modal]* |

---

## 11. API Documentation

### Express Backend API (`:8000` local / `:8100` Docker)

Authentication uses `Authorization: Bearer <token>` on `/api/*` routes (Supabase JWT in production, or `demo-network` / `demo-F001`–`demo-F005` when `MEDGRID_DEMO=1`). Requests without an `Authorization` header default to network-wide scope (`req.facility = null`) in the current middleware.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Returns API, database mode (`supabase-postgres` or `local-seeded-store`), ML service status, and Brevo configuration status. |
| `GET` | `/api/me` | Returns `{ facility_id, network_admin }` for the current token. |
| `GET` | `/api/dashboard` | Returns KPIs, `facilities`, `stockByMedicineChart`, `demandVsStockChart`, `recentAlerts`, `planning` series, and `quality` metadata. Optional `?facility_id=F001`. |
| `GET` | `/api/inventory` | Paginated, searchable, and filterable batch inventory (`?search=&facility_id=&status=all\|low_stock\|expiring_soon\|healthy&limit=50&offset=0`). |
| `POST` | `/api/inventory` | Creates a new inventory batch (and upserts medicine catalog if network admin), logs a `receipt` transaction, and runs the stock monitor. |
| `PUT` | `/api/inventory/:id` | Updates batch quantity/expiry/lot (and medicine metadata if network admin), logs an `adjustment` transaction if quantity changed. |
| `POST` | `/api/inventory/:id/adjust` | Adjusts batch stock (`{ "type": "receipt" \| "issue", "quantity": 10, "reason": "..." }`). |
| `DELETE` | `/api/inventory/:id` | Deletes an inventory batch and re-runs the stock monitor. |
| `GET` | `/api/forecasting` | Returns stored forecasts (`?facility_id=F001&medicine_id=M001&horizon=14`), current usable stock, shortage date, and recent transactions. |
| `POST` | `/api/forecasting/run` | Runs live ML inference via `ml_service/predict`, replaces stored forecasts for the `(facility_id, medicine_id)` pair, and runs the stock monitor. |
| `GET` | `/api/alerts` | Paginated alerts (`?status=all\|open\|acknowledged\|resolved&alert_type=all\|low_stock\|predicted_shortage\|expiring_soon&limit=50&offset=0`). |
| `POST` | `/api/alerts/:id/acknowledge` | Marks an alert as `acknowledged` with timestamp. |
| `POST` | `/api/alerts/check` | Manually triggers `runStockMonitor()`. |
| `POST` | `/api/alerts/:id/send-email` | Sends a Brevo email for a specific alert (rate-limited to 15 requests/minute per IP). |
| `POST` | `/api/email/send` | Sends a custom network summary email via Brevo (network admin only, rate-limited to 15 requests/minute per IP). |

#### Example: Run Live ML Forecast
```http
POST /api/forecasting/run
Content-Type: application/json
Authorization: Bearer demo-F001

{
  "facility_id": "F001",
  "medicine_id": "M001",
  "horizon": 14
}
```

### Python ML Inference Service (`:8001`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Returns `{ status, model_loaded, model_version, trained_through }`. |
| `POST` | `/predict` | Single-series recursive demand forecast (`horizon` 1–90 days). |
| `POST` | `/predict-batch` | Vectorized batch recursive forecast across multiple `(facility_id, medicine_id)` items. |

#### Example: `/predict` Request & Response
```json
// Request
{
  "facility_id": "F001",
  "medicine_id": "M001",
  "horizon": 7,
  "current_stock": 120,
  "history": [
    { "date": "2026-12-05", "requested_qty": 18, "closing_stock": 138 },
    { "date": "2026-12-06", "requested_qty": 20, "closing_stock": 120 }
  ]
}
```
```json
// Response (abbreviated)
{
  "facility_id": "F001",
  "medicine_id": "M001",
  "as_of_date": "2026-12-06",
  "model_version": "lightgbm-colab-v2",
  "first_shortage_on": null,
  "total_predicted_demand": 134.5,
  "predictions": [
    {
      "forecast_date": "2026-12-07",
      "predicted_demand": 19.2,
      "projected_stock": 100.8,
      "projected_unmet_demand": 0.0,
      "stockout_predicted": false
    }
  ]
}
```

---

## 12. Model Details

### Model & Artifact
- **Algorithm:** LightGBM Regressor (`lightgbm.LGBMRegressor`, `lightgbm==4.6.0`).
- **Saved Artifact:** `ml_service/demand_model.pkl` (`model_version: "lightgbm-colab-v2"`).
- **Hyperparameters (`ml_service/train_model.py`):** `n_estimators=150`, `learning_rate=0.04`, `num_leaves=23`, `min_child_samples=25`, `reg_alpha=0.1`, `reg_lambda=1.0`, `subsample=0.85`, `subsample_freq=1`, `colsample_bytree=0.85`, `random_state=42`.

### Dataset & Features
- **Dataset:** `consumption.csv` (`36,500` records across `5` facilities `F001`–`F005` and `20` medicines `M001`–`M020`, spanning through `2026-12-06`).
- **Features (12):**
  - Categorical: `facility_id`, `medicine_id`
  - Calendar: `weekday`, `is_weekend`, `month`
  - Lag & Rolling Statistics (computed over `requested_qty`): `lag_1`, `lag_7`, `lag_14`, `mean_7`, `mean_28`, `std_7`, `trend_ratio` (`mean_7 / (mean_28 + 1.0)`)

### Training & Evaluation Metrics
- **Holdout Validation (`ml_service/metrics.json`):** Trained on data up to `max(date) - 28 days` and evaluated on the final 28 days, then refit on all 36,500 rows:
  - **Holdout MAE:** `3.1513` (`lightgbm-colab-v2`, trained through `2026-12-06`).
- **Recursive Multi-Horizon Backtest (`ml_service/backtest.py` & `ml_service/backtest.json`):** Evaluated at 4 weekly origins (`2026-10-16`, `2026-10-23`, `2026-10-30`, `2026-11-06`) against a 7-day moving-average baseline:

| Horizon | LightGBM MAE | 7-Day Baseline MAE | Observations | Missed Shortages (Actual, No Receipts) |
| :--- | :---: | :---: | :---: | :---: |
| **7 days** | `3.124` | `3.288` | 2,800 | `0 / 320` |
| **14 days** | `3.125` | `3.283` | 5,600 | `0 / 320` |
| **30 days** | `3.168` | `3.288` | 12,000 | `0 / 320` |

### Prediction Workflow
1. `_prepare_series()` aggregates same-day transactions, zero-fills missing calendar days, and left-pads series shorter than 28 days with their mean.
2. For each forecast step `h = 1..horizon`, features are computed from the growing series, `demand = max(0, booster.predict(...))` is appended recursively, and `projected_stock` / `projected_unmet_demand` / `stockout_predicted` are updated.
3. For unseen `(facility_id, medicine_id)` pairs or if `demand_model.pkl` is absent, inference falls back to `moving-avg-fallback`: `0.6 * mean_7 + 0.4 * mean_28`.

---

## 13. Limitations & Future Enhancements

### Current Limitations
- **Unwired Planning Widget:** `frontend/app/planning.tsx` implements a client-side reorder and delivery-delay simulator (`Planning`), and `/api/dashboard` returns `planning` and `quality` payloads, but `Planning` is not yet rendered in `frontend/app/workspace.tsx`.
- **Stale Documentation:** `docs/docker.md` describes an earlier Python-only backend/worker architecture rather than the current Node.js + Express + FastAPI Compose setup in `compose.yaml`.
- **Missing Templates & License:** No `LICENSE` file or `.env.example` files are currently present in the repository.
- **Cold-Start Fallback:** New facilities or medicine codes outside the trained `categories` dictionary fall back to a weighted moving average until `train_model.py` is re-run.
- **Local Mode Polling:** When Supabase is not configured, the frontend polls `/api/alerts` every 15 seconds instead of receiving WebSocket push updates.

### Future Enhancements
- Wire the `Planning` reorder/delivery scenario component and `backtest.json` quality indicators into the `/app/forecasting` or `/app` UI.
- Add `.env.example` templates and a `LICENSE` file, and update `docs/docker.md` to match `compose.yaml`.
- Add automated CI/CD checks covering backend tests (`node --test`), ML backtesting, and Next.js production builds.
- Support automated periodic model retraining as new `transactions` accumulate in Supabase.

---

## 14. Contributing Guidelines

Contributions are welcome. To contribute:

1. Fork the repository and create a feature branch (`git checkout -b feature/your-feature`).
2. Keep changes focused and verify them locally:
   - **Backend tests:** `node --test server/src/access.test.js server/src/stock.test.js`
   - **Frontend build:** `npm run build --prefix frontend`
   - **ML backtest (if modifying `ml_service/`):** `.venv/bin/python -m ml_service.backtest`
3. Open a pull request describing the motivation, changes, and verification steps.

---

## 15. License & Contact

- **License:** No `LICENSE` file is currently present in this repository (license terms are unspecified).
- **Repository:** [https://github.com/TaparePradnya/MedGrid](https://github.com/TaparePradnya/MedGrid)
