# MedGrid performance and reliability review

8 December 2026 · Express API, Python LightGBM inference, Next.js dashboard, local JSON and Supabase storage.

## Findings and changes

The local snapshot contained 100 facility–medicine positions, 4,600 transactions, 1,400 forecasts and 118 notifications. Of the 100 positions, 96 met their stock limit. None of those 96 had an open low-stock alert to resolve.

| Area | Change | Evidence |
| --- | --- | --- |
| Stock monitoring | Resolve healthy keys together. The local store scans open notifications once and skips persistence when nothing changed. Supabase groups up to 100 keys per update. | For this snapshot, 96 separate resolution attempts became one reconciliation call. The local no-change check left the data file untouched. A simulated recovery persisted the resolved alert. |
| Forecast inputs | Both manual and background inference preserve explicit zero requested quantities. | Previously a receipt with 0 requested and 100 received became 100 units of demand. The corrected expression preserves 0. |
| Supabase reads | Page background transaction history and forecast reads in a stable date and ID order. | Both paths returned 1,400 unique records in a mocked provider test limiting responses to 350 rows. |
| Reliability | Write local snapshots to a sibling temporary file and rename after completion. Surface background prediction failures in logs. | The recovery check reread the resolved alert from disk. Local writes still have a debounce window and assume one writer process. |

### Benchmark

Using Node 26 on the local snapshot, the previous nested lookup took 23.76 ms per 1,000 scans versus 2.03 ms for the set-based lookup (median of 11 runs). This isolates the matching loop. It excludes database I/O, email, HTTP and model inference. Hosted Supabase latency, concurrent user capacity and browser rendering were not measured.

## Next engineering priorities

1. **Enforce identity and facility scope before sharing the API.** The Express inventory mutations have no visible authentication middleware, and the database client can use a service-role key. Add server-side token verification and facility permissions. Require automated denial tests for anonymous and cross-facility mutations.
2. **Publish one complete, current forecast per series.** Bulk Supabase writes retain previous forecast origins while dashboard reads aggregate returned rows by forecast date. Overlapping runs can double-count demand. Stage each run, switch the active run atomically and have dashboards and monitors read only published runs. Test that a failed refresh leaves the prior complete run visible.
3. **Make stock availability consistent across screens.** The monitor sums lot quantities including expired stock, while inventory flags low stock per lot and the dashboard counts low facility–medicine totals. Define usable stock and the expiry-day rule once. Test a medicine split across lots and one whose only lot has expired.
4. **Measure forecast quality at each displayed horizon.** The saved MAE is 3.1678 on a 36,500-row dataset. Validation uses actual prior-day consumption as inputs, while multi-day production forecasts recursively use predictions. Backtest 7-, 14- and 30-day forecasts at rolling historical origins against a trailing-average baseline. Report error by facility and missed stockouts. The current metric cannot establish 30-day accuracy.
5. **Benchmark the full service before further optimization.** Record dashboard p50/p95 latency, inference duration, forecast age, rows read and alert lag under concurrent reads and stock updates. Run with an isolated test database and disabled email delivery. Use the results to decide whether SQL aggregation, incremental inference or frontend changes offer the largest gain.

## Features worth adding

- **Forecast freshness and quality panel.** Show the last successful run, latest consumption date, fallback status and measured horizon-specific errors. This helps staff decide whether to act on a forecast.
- **Reorder suggestions with delivery lead times.** Combine usable stock, expected demand during delivery and a configurable buffer. Show the suggested quantity, due date and assumptions, with staff approval.
- **Delivery-delay simulations.** Compare a scheduled receipt arriving on time versus late. Report the first shortage date and unmet units for each scenario. Use the same stock and forecast snapshot for both.
- **Alert lifecycle history.** Record detection, acknowledgement, recovery and subsequent recurrence, with facility filters. Track time to recovery and repeat alerts to assess whether notifications help operations.

## Verification scope

JavaScript syntax checks, diff whitespace checks, isolated local-store recovery and no-op checks, and mocked Supabase paging passed. The review used local fixtures. No production records, hosted schema or running deployment were changed.

## Implementation and verification, 8 December 2026

The revised API verifies Supabase identities, checks protected facility claims, and scopes inventory, forecast and alert access. The SQL migration scopes direct client reads. Forecast publication replaces the active snapshot transactionally and a single database read returns the published forecasts. A PostgreSQL 16 integration check confirmed that an invalid replacement rolled back, the prior forecast remained visible, and only the assigned facility could read it. Hosted deployment requires the migration and user assignments described in the README.

The inventory list, dashboard, alert monitor and inference inputs now aggregate usable stock across lots. Lots remain usable through their printed expiry date. The dashboard includes publication and input dates, fallback status, model errors, reorder estimates and a configurable receipt-delay comparison. A six-day fixture with an expiring lot produced a 13-unit suggested receipt and 8 versus 13 unmet units for on-time versus delayed delivery. Newly resolved low-stock alerts retain separate acknowledgement and recovery timestamps.

Four weekly rolling origins were evaluated on the supplied synthetic history. Each fit used data available at the origin. Each prediction used recursive demand inputs. Shortage comparisons assume no replenishment. Per-facility results, observation counts and misses are in [backtest.json](../ml_service/backtest.json).

| Horizon | LightGBM MAE | Seven-day mean MAE |
|---|---:|---:|
| 7 days | 3.124 | 3.288 |
| 14 days | 3.125 | 3.283 |
| 30 days | 3.168 | 3.288 |

An isolated Docker demo served 160 network dashboard requests from eight concurrent clients while a facility received and issued one unit. All reads succeeded. Median latency was 14.2 ms and p95 was 35.4 ms. A separate 30-day single-series forecast including persistence took 61.8 ms. These short localhost measurements use the local JSON store. Hosted network latency, database throughput and sustained-load capacity remain unmeasured. The existing Supabase-connected deployment was left in place pending its migration.
