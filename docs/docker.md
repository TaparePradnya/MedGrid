# Run MedGrid with Docker Compose

The Compose stack runs the production Next.js build, FastAPI, a Python background worker and PostgreSQL 16. It starts with the supplied synthetic datasets and demo personas. You need Docker Desktop or Docker Engine with Compose v2.20+ and access to the package registries on the first build. Run commands from the project root.

## Start and open the app

```sh
docker compose up --build --wait --wait-timeout 180
docker compose ps
```

Open [MedGrid](http://localhost:3100), select **Launch dashboard** and choose the network administrator. The [API reference](http://localhost:8100/docs) and [health endpoint](http://localhost:8100/health) are also available. These host ports allow the existing local demo launcher to run alongside Compose.

| Service | Role | Address |
| --- | --- | --- |
| frontend | Serves the compiled pages and browser assets | localhost:3100 |
| api | Authenticates requests, seeds fixtures and applies commands | localhost:8100 |
| worker | Executes queued imports, forecasts, scenarios and email tasks using the API image | Internal process |
| forecaster | Checks consumption history every minute and publishes trained LightGBM forecasts | Internal process |
| db | Stores facility data, inventory, workflow state and job results | db:5432 inside Compose |

The browser calls the published API port directly. The API waits for PostgreSQL readiness before creating the private schema and seeding it. The worker and frontend wait for the API health check. The named database volume persists between container restarts. This stack starts a separate simulation from the SQLite file used by the native launcher.

## Check the full workflow

```sh
curl -fsS http://localhost:8100/health
curl -fsS -H 'Authorization: Bearer demo-F001' \
  'http://localhost:8100/v1/forecasts?facility_id=F001&medicine_id=M001&horizon=7'
```

In **Digital twin**, choose F001 and run a comparison. Seeing baseline and scenario results exercises browser requests, facility authorization, the persistent queue and the worker together. Use **Email** for locally simulated messages and **Chatbot** for facility-scoped answers.

## Configure ports and integrations

Compose reads an optional untracked `.env` file at the project root. Defaults work without this file. For example, to choose different host ports before starting the stack:

```dotenv
WEB_PORT=3200
API_PORT=8200
```

Run the startup command again after changing ports. The build embeds the API URL and sign-in settings in the browser bundle.

| Setting | Effect |
| --- | --- |
| WEB_PORT / API_PORT | Set the two loopback ports and the matching frontend origin and API URL. Use localhost in the browser. |
| MEDGRID_DB_PASSWORD | Initial PostgreSQL password. Use a URL-safe value on first startup. Changing this variable alone cannot rotate an existing database role's password. |
| MEDGRID_DEMO | Defaults to 1. Setting 0 selects Supabase sign-in when the required settings and memberships are present. |
| SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY | Supply the project URL and public key for Supabase login. Seed membership rows in the Compose database for authorized users. |
| BREVO_API_KEY / BREVO_SENDER | Enable composed email submission with demo mode off and a verified sender. |
| BREVO_TEMPLATE_ID / BREVO_RECIPIENT_F001 through F005 | Configure automatic shortage notifications for selected facilities. Leave these unset in an offline simulation. |
| BREVO_WEBHOOK_SECRET | Authenticates delivery events. A hosted provider needs a reachable HTTPS endpoint for the webhook. |

Only the API and frontend publish host ports, both on loopback. The default database password and demo authentication are intended for local simulation. The database password and Brevo credentials belong only in the backend environment.

## Logs, restarts and storage

```sh
docker compose logs --tail=100 api worker
docker compose logs -f frontend
docker compose restart worker
docker compose down
```

Use Ctrl+C to stop following logs. The down command removes the containers and network while retaining the database volume. Run the startup command to resume. Volume removal also removes stock changes, audit records, messages and job history. To export a SQL backup from a running stack:

```sh
docker compose exec -T db pg_dump -U medgrid -d medgrid > medgrid-backup.sql
```

Keep backups outside source control. For a port conflict, choose unused host ports and rebuild. If a job stays queued, inspect the worker logs. If the API fails its first readiness check, inspect the db and api logs for database credentials, disk space or schema initialization errors.

## Build inputs

The [backend Dockerfile](../backend/Dockerfile) installs pinned Python dependencies and copies the application plus the two canonical seed CSVs. The [frontend Dockerfile](../frontend/Dockerfile) installs from the npm lockfile, compiles Next.js and copies the standalone server and static assets into a separate runtime image. Both application images run as non-root users. Build-context allowlists exclude host dependencies, local databases, credentials and duplicate downloads. The [Compose file](../compose.yaml) defines the service network, health checks, loopback ports and persistent volume.
