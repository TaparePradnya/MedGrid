# Run MedGrid with Docker Compose

The Compose stack defined in [compose.yaml](../compose.yaml) runs three services: the compiled **Next.js** frontend, the **Node.js + Express** API server, and the **Python FastAPI + LightGBM** ML inference service. It starts with the supplied `consumption.csv` and `predictions.csv` datasets and demo personas enabled (`MEDGRID_DEMO=1`). You need Docker Desktop or Docker Engine with Compose v2.20+. Run commands from the project root.

## Start and open the app

```sh
docker compose up -d --build --wait --wait-timeout 180
docker compose ps
```

Open [MedGrid](http://localhost:3100), click **Sign in Demo** on `/login` (or select a specific facility persona), and explore `/app`.

| Service | Role | Host Address |
| :--- | :--- | :--- |
| `frontend` | Serves the Next.js 16 standalone build (`Dashboard`, `Inventory`, `Forecasting`, `Redistribution`, `Alerts`, `Login`) | [http://localhost:3100](http://localhost:3100) |
| `api` | Node.js + Express API: auth, inventory CRUD, redistribution planner, stock/expiry monitor, Brevo email | [http://localhost:8100/health](http://localhost:8100/health) |
| `ml_service` | Python FastAPI + LightGBM demand forecasting (`/predict`, `/predict-batch`) | [http://localhost:8001/health](http://localhost:8001/health) |

The browser calls the published API port (`http://localhost:8100`) directly. `api` waits for `ml_service` to pass its health check, and `frontend` waits for `api`. Local seeded data persists in `./server/data/local_db.json` via the bind mount on `api`.

## Check the full workflow

```sh
curl -fsS http://localhost:8001/health
curl -fsS http://localhost:8100/health
curl -fsS -H 'Authorization: Bearer demo-F001' \
  'http://localhost:8100/api/forecasting?facility_id=F001&medicine_id=M001&horizon=7'
curl -fsS -H 'Authorization: Bearer demo-network' \
  'http://localhost:8100/api/redistribution?transit_days=1'
```

## Configure ports and integrations

Compose reads an optional `./server/.env` file for backend integrations (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BREVO_API_KEY`, etc.) and optional root environment variables before building:

```dotenv
WEB_PORT=3200
API_PORT=8200
ML_PORT=8002
```

Rebuild the stack after changing `WEB_PORT`, `API_PORT`, `SUPABASE_URL`, or `NEXT_PUBLIC_SUPABASE_ANON_KEY`, as `NEXT_PUBLIC_*` variables are baked into the Next.js production bundle at build time.

| Setting | Effect |
| :--- | :--- |
| `WEB_PORT` / `API_PORT` / `ML_PORT` | Host loopback ports for `frontend`, `api`, and `ml_service` |
| `MEDGRID_DEMO` | Defaults to `1`. Set to `0` to disable demo tokens (`demo-network`, `demo-F001`–`demo-F005`) |
| `EXPIRY_WARNING_DAYS` | Days ahead to flag `expiring_soon` batches (defaults to `30`) |
| `SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Enables Supabase PostgreSQL, Realtime, and JWT login |

## Logs and teardown

```sh
docker compose logs --tail=100 api ml_service
docker compose logs -f frontend
docker compose down
```
