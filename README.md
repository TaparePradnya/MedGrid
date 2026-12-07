# MedGrid

Medicine supply simulation built with Next.js App Router, TypeScript, FastAPI and a separate Python worker. The first start imports the supplied consumption and prediction CSVs. Five facilities share twenty synthetic medicine identifiers. Lot numbers, shelf lives and facility names are demo fixtures.

## Architecture

```mermaid
flowchart LR
    User["Facility staff or network administrator"] --> UI["Browser · Next.js workspace"]
    UI -->|"Bearer token and JSON requests"| API["FastAPI · facility access and business rules"]
    UI -.->|"Optional sign-in"| Auth["Supabase Auth"]
    API -.->|"Fetch JWT verification keys"| Auth
    CSV["consumption.csv and predictions.csv"] --> Seed["First-start initialization"]
    Seed --> DB[("SQLite locally or PostgreSQL")]
    API -->|"Read projections, record commands, enqueue jobs"| DB
    Worker["Python worker"] -->|"Claim jobs, apply imports, save results"| DB
    UI -->|"Poll job status"| API
    Worker -.->|"Configured outbound email"| Brevo["Brevo"]
    Brevo -.->|"Authenticated delivery events"| API
```

The browser calls the API directly. The API resolves the user's permitted facilities and owns stock changes, transfer approvals and audit records. Both Python processes initialize the schema and use the same database. The worker reads persisted jobs for imports, forecast snapshots, redistribution runs and demand scenarios. Optional services appear on dashed connections.

**Example request path.** When a user runs the digital twin, the API checks access and writes a queued job. The worker compares baseline and scaled demand using the same opening balances. The browser polls the job endpoint until it can display the two results. The comparison writes a result and audit record while preserving the inventory balances.

## Run locally

Use Python 3.11+ and Node 22.12+ from this directory.

```sh
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements-dev.txt
npm ci --prefix frontend
./scripts/demo.sh
```

Open [the application](http://localhost:3000), choose **Launch dashboard**, and enter the simulation as the network administrator. The launcher enables local persona selection and binds services to loopback. Ctrl+C stops all three processes. Data persists in medgrid.sqlite3. Set MEDGRID_DB to a different file for a fresh scenario.

### Workspace pages

| Page | Route | What you can do |
| --- | --- | --- |
| Command center | `/app` | See available units, upcoming shortages and batches at risk of expiry. |
| Inventory | `/app/inventory` | Filter batch balances, record issues or receipts and import a receipt CSV. |
| Forecasts | `/app/forecasts` | Select a facility, medicine and horizon. Compare demand and projected stock, inspect recent consumption or save a forecast run. |
| Expiry watch | `/app/expiry` | Review lots with projected waste, expected expired units and expiry dates. |
| Transfers | `/app/transfers` | Review proposals, record each facility's approval and track stock through receipt. |
| Procurement | `/app/procurement` | Review recommended quantities and approve or reject a simulated purchase recommendation. |
| Facility network | `/app/network` | View the facility names and identifiers available to your account. |
| Digital twin | `/app/simulation` | Change the demand multiplier and compare baseline and scenario shortages. |
| Alerts | `/app/alerts` | Review shortage alerts, acknowledge them and inspect notification status. |
| Audit log | `/app/admin` | Inspect recorded actions, actors and affected facilities. |
| Email | `/app/email` | Compose a facility message and refresh its outgoing delivery status. |
| Chatbot | `/app/chatbot` | Ask a supported stock, shortage, expiry or transfer question within the selected scope. |

### Walk through a transfer

1. Enter as **Network administrator**, open **Transfers** and note the donor and recipient IDs on a proposed transfer.
2. Use **Switch user** to enter as the donor facility administrator. Approve the proposal. It moves to `PENDING_APPROVAL`.
3. Switch to the recipient facility administrator and approve the current revision. The API checks demand, donor reserve and batch eligibility, then reserves the proposed quantity.
4. Switch back to the donor and dispatch. This reduces donor physical and reserved stock together.
5. As the recipient, record the quantity received. A partial receipt leaves the transfer open. After full receipt, complete the transfer and check the **Audit log**.

### Import stock receipts

Select a single facility on **Inventory** to display the upload control. Use the batch's internal `batch_id` from the inventory API response. The visible lot label is a separate field. Use this exact column order, replacing the example identifier with an existing batch ID at the selected facility.

```csv
batch_id,quantity,reason
YOUR_BATCH_ID,12,Receipt from simulated shipment
```

The worker accepts positive integer quantities up to 1,000,000 per row and requires a reason. If a row fails validation, it rolls back the entire file. A successful import creates a ledger entry for each receipt.

## API and deployment settings

See the [interactive API reference](http://localhost:8000/docs). Authenticated reads require a bearer token. Stock, workflow, email and job-creation commands also require an `Idempotency-Key`. The read-only chat endpoint accepts a bearer token, and the Brevo webhook uses its own configured secret. The worker consumes persisted jobs. A failed import rolls back all its rows. Simulation jobs calculate both alternatives from one transaction. Forecast-run jobs return immutable output through their job result. Inventory projections on the forecast page reflect the current simulated ledger.

For separate processes, start uvicorn backend.api:app and python -m backend.worker from the project root using the virtual environment. Start npm run dev from frontend. Set NEXT_PUBLIC_API_URL and FRONTEND_ORIGIN for different origins.

* SQLite is the zero-configuration local store. Set DATABASE_URL on both Python services to use the PostgreSQL adapter. The service role needs permission to create/use the private medgrid schema. Keep this schema outside PostgREST's exposed schemas. Each database represents one facility network.
* For Supabase Auth, disable MEDGRID_DEMO and NEXT_PUBLIC_MEDGRID_DEMO, configure SUPABASE_URL on the API and NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY on the frontend before building. Seed the membership table with the authenticated user's subject, facility ID and role. Roles are network_admin, facility_admin, pharmacist, logistics, procurement and auditor. Grant a network role per permitted facility. The API verifies asymmetric JWTs against the issuer's JWKS.
* Email is disabled by default. To send synthetic alerts, configure BREVO_API_KEY, BREVO_TEMPLATE_ID, BREVO_RECIPIENT_F001 (and other desired facilities) before initial planning. Configure the template sender in Brevo. The worker retries failed sends and stores the provider ID. Configure a bearer-authenticated webhook at /v1/webhooks/brevo using BREVO_WEBHOOK_SECRET. Delivery and acknowledgement are tracked independently. An interruption between provider acceptance and local commit can produce a duplicate send.
* Local CSV import accepts batch_id,quantity,reason and adds positive receipts to existing facility batches. The worker validates and applies a file atomically.

### Try the local API

With the demo running, use the seeded F001 persona to read a seven-day forecast. The local persona token is accepted only when the API has demo mode enabled.

```sh
curl -fsS http://localhost:8000/health
curl -fsS -H 'Authorization: Bearer demo-F001' \
  'http://localhost:8000/v1/forecasts?facility_id=F001&medicine_id=M001&horizon=7'
```

| Operation | Request | Result |
| --- | --- | --- |
| Check identity | `GET /v1/me` | User identifier and facility-role memberships |
| Read batch balances | `GET /v1/inventory?facility_id=F001` | Batch IDs, lot labels, expiry dates and available quantities |
| Start a scenario | `POST /v1/simulations` | Job ID to poll at `GET /v1/jobs/{id}` |
| Approve a transfer | `POST /v1/transfers/{id}/approve` | Updated state and revision after a successful approval |
| Compose a message | `POST /v1/emails` | Message ID and initial simulated or queued status |
| Ask a question | `POST /v1/assistant/chat` | Answer and source page for supported requests |

Retry a write with its original key and body to retrieve its recorded response. Reusing the key with a different body produces a conflict. Transfer actions also require the proposal's current `expected_revision`; reload the transfer if another reviewer has changed it.

## Model and planning assumptions

The supplied LightGBM point forecast drives daily demand. For horizons longer than the supplied predictions, the app extends each series with its final seven-day mean. Projection consumes eligible lots in first-expiry-first-out order, excludes lots on the expiry date, and reports unmet demand separately. Model uncertainty is unavailable. The bundled ML starter archive contains the original offline training pipeline.

Planning uses a deterministic allocation heuristic, a 14-day donor protection horizon and a 20% residual stock buffer. The demo assumes compatible transport routes, ambient storage, same-day arrival and no confirmed inbound orders. Residual unmet demand rounds up to ten-unit procurement packs. The scenario slider scales synthetic demand. Real supplier budgets, cold-chain routing, CP-SAT optimization, private-storage imports, timed reservation release, model retraining and Supabase Realtime are outside this local implementation. Alert and recommendation generation runs at initial seed and on optimization jobs; current dashboard risk is computed from current balances.

## Source map

| Location | Responsibility |
| --- | --- |
| [Frontend routes](frontend/app) | Landing page, login and workspace routes |
| [Workspace](frontend/app/workspace.tsx) | Facility selection, dashboard requests, tables and workflow actions |
| [Communication pages](frontend/app/communications.tsx) | Email composer, outgoing messages and chat conversation |
| [API](backend/api.py) | Authentication, authorization, reads and transactional commands |
| [Simulation store](backend/store.py) | Schema, CSV seeding, batch projections and redistribution planning |
| [PostgreSQL adapter](backend/postgres.py) | Private schema and transaction locking for PostgreSQL |
| [Worker](backend/worker.py) | Persisted job execution, result storage and polling loop |
| [Communication service](backend/communication.py) | Message validation and facility-scoped chatbot answers |
| [Notifications](backend/notifications.py) | Brevo submission, retry handling and delivery reconciliation |
| [Demo launcher](scripts/demo.sh) | Start and stop the frontend, API and worker together |

## Verify

```sh
.venv/bin/python -m unittest backend.test_workflow backend.test_communication.Communication.test_chat_and_email
cd frontend
NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_MEDGRID_DEMO=1 npm run build -- --webpack
```

The API tests use isolated temporary SQLite databases. They cover authorization, forecast horizons, isolated jobs, CSV rollback, transfer revisions, idempotency, reservation and stock conservation. Hosted integrations require their own configured test environments.

## Communication pages

Open **Email** to compose a facility-scoped message and review your outgoing mail. Local demo sessions always simulate delivery. For live email, configure BREVO_API_KEY and a verified BREVO_SENDER on both API and worker, with demo mode disabled. Refresh the outgoing list to see provider status. The existing Brevo webhook also reconciles composed messages.

Open **Chatbot** for read-only inventory, shortage, expiry and transfer lookups. The built-in assistant matches supported question topics and queries authorized simulation records directly. Each answer links to the relevant workspace page. Selecting another facility starts a fresh conversation.


## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Dashboard opens but cannot load data | Open `http://localhost:8000/health`. Check that the frontend API URL points to this process and that `FRONTEND_ORIGIN` matches the browser origin. |
| A job stays queued | Confirm the worker is running and both Python processes use the same `MEDGRID_DB` or `DATABASE_URL`. |
| A transfer returns a conflict | Reload the proposal and check its revision, available donor stock, recipient demand and current workflow state. |
| A facility or action is unavailable | Check the signed-in persona and selected facility. With Supabase, inspect the user's rows in the private membership table. |
| Email shows simulated | The demo launcher forces simulation for composed mail. Use separate processes with demo flags disabled and configure Brevo to test live submission. |
| Email shows accepted | Brevo has accepted the message. Delivery status changes when the authenticated provider event reaches the webhook. |
| Forecast dates look old | Forecasts use the supplied dataset's cutoff. Restarting the application reuses persisted history and balances. |
