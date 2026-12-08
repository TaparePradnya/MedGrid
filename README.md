# MedGrid — Smart Medicine Inventory Management System

MedGrid is a real-time medicine inventory management, ML demand forecasting, and automated alerting platform built with **Next.js**, **Node.js + Express**, a **Python LightGBM ML inference service**, **Supabase PostgreSQL & Realtime**, and **Brevo** email notifications.

## Architecture

```mermaid
flowchart LR
    UI["Next.js Frontend · 4 Pages (Dashboard, Inventory, Forecasting, Alerts)"] -->|"REST JSON"| API["Node.js + Express API (:8000 / :8100)"]
    UI <-->|"Live updates (postgres_changes)"| RT["Supabase Realtime"]
    API -->|"Read / Write"| DB[("Supabase PostgreSQL (or local seeded store)")]
    API -->|"Vectorized /predict & /predict-batch"| ML["Python FastAPI + LightGBM (:8001)"]
    API -->|"Deduplicated alert & custom emails"| Brevo["Brevo Transactional Email API"]
```

- **ML Exclusivity:** The Python ML service (`ml_service/`) is used exclusively for medicine demand forecasting (`lightgbm-colab-v1`). Stock threshold and expiry monitoring are handled deterministically in `server/src/monitor.js`.
- **Deduplication & Security:** Alerts use `dedupe_key` and partial unique indexes to prevent duplicate alerts and duplicate Brevo emails. All API keys (`SUPABASE_SERVICE_ROLE_KEY`, `BREVO_API_KEY`) stay strictly on the backend.

## Core Pages

| Page | Route | Capabilities |
| :--- | :--- | :--- |
| **Dashboard** | `/app` | Live KPIs (total medicines, available stock, low-stock count, predicted shortages), interactive Bento Grid charts, medicine watchlist, and recent alerts. |
| **Inventory** | `/app/inventory` | Add, edit, delete, search, and filter medicines/batches; adjust stock (`+ Stock` / `- Issue`) and manage minimum limits & expiry dates. |
| **Forecasting** | `/app/forecasting` | Run and view 7/14/30-day LightGBM demand forecasts, projected stock levels, and shortage risk dates. |
| **Alerts** | `/app/alerts` | Automatic low-stock, expiry, and ML-shortage detection; instant on-screen alert cards; notification badges; alert history; and **Send Email** modal. |

## Run with Docker Compose

From the project root:

```sh
docker compose up -d --build --wait --wait-timeout 180
```

- **Frontend:** [http://localhost:3100](http://localhost:3100) (Dashboard at `/app`)
- **Express API:** [http://localhost:8100/health](http://localhost:8100/health)
- **Python ML Service:** [http://localhost:8001/health](http://localhost:8001/health)

## Run Locally (Without Docker)

1. **Python ML environment & model:**
   ```sh
   python3 -m venv .venv
   .venv/bin/pip install -r ml_service/requirements.txt
   .venv/bin/python ml_service/train_model.py
   ```
2. **Backend & Frontend dependencies:**
   ```sh
   npm install --prefix server
   npm ci --prefix frontend
   ```
3. **Environment variables (optional for local mode, required for live Supabase & Brevo):**
   - Copy `server/.env.example` to `server/.env` and fill in `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and `BREVO_ALERT_RECIPIENT`.
   - For Supabase Realtime in the browser, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `frontend/.env.local`.
   - Run `supabase/schema.sql` in the Supabase SQL Editor, then seed with `npm run seed --prefix server`.
4. **Start all 3 services:**
   ```sh
   ./scripts/demo.sh
   ```
   Open [http://localhost:3000/app](http://localhost:3000/app).

### Facility access and forecast publication

For existing Supabase databases apply [forecast_access.sql](supabase/forecast_access.sql) using a database administrator before starting the updated API. For a new installation, apply it immediately after schema.sql. Assign trusted Supabase Auth app_metadata using an administrator: facility users need a facility_id string and network administrators need network_admin set to the boolean true. Refresh sign-in after changing assignments. The API uses verified sessions and the browser's direct database reads follow the facility policies. The local Docker demo supports the login personas while no Supabase client is configured. Disable local personas with MEDGRID_DEMO=0.

Forecast writes publish a complete replacement in one transaction. Local inventory treats expiry dates as inclusive. The dashboard displays recursive backtest errors, forecast freshness, and facility-specific reorder and delivery scenarios. To regenerate the evaluation after changing training data or model settings, run `python -m ml_service.backtest` with the ML dependencies installed, then rebuild the API.
