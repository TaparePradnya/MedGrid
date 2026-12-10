'use client'

import { useState } from 'react'
import { api } from './client'

function PlanExplanation({ id, days }: { id: string; days: number }) {
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  async function explain() {
    setLoading(true)
    try {
      const result = await api('redistribution/explain', { body: { id, transit_days: days } })
      setMessage(result.explanation)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Explanation unavailable.')
    } finally {
      setLoading(false)
    }
  }
  return <><button type="button" disabled={loading} onClick={explain}>{loading ? 'Preparing explanation…' : 'Explain recommendation'}</button><p role="status">{message}</p></>
}

type Row = Record<string, any>

export function RedistributionView({
  data,
  transitDays,
  onTransitChange,
  onRefresh,
  onProposeExecute,
  busy,
}: {
  data: Row
  transitDays: number
  onTransitChange: (days: number) => void
  onRefresh: () => void
  onProposeExecute: (proposal: Row) => void
  busy: boolean
}) {
  const summary = data.summary || {}
  const proposals: Row[] = data.proposals || []
  const insights: Row[] = data.insights || []

  return (
    <>
      {data.transitDemo && <section className="glass-card">
        <h2>Facility A and B · Medicine X simulation</h2>
        <p>A has 5 units and first misses demand on day 4. B has 100 units. Deliveries arrive before daily consumption.</p>
        {data.transitDemo.map((run: Row) => <p key={run.transitDays}><strong>Day {run.transitDays} arrival</strong> · Transfer {run.proposal.recommended_qty} units from B.
          {' '}{run.insight.uncovered_days} uncovered days and {run.insight.bridge_qty} units needed before arrival. B retains {run.proposal.donor_stock_after} units.</p>)}
      </section>}
      {data.forecastTiming && <p>Forecast uncertainty · Across matched shortages in the 14-day simulation backtest, the predicted stockout date differed by {data.forecastTiming.stockout_date_mae_days} days on average. Individual facilities can differ more.</p>}
      <div className="kpi-grid">
        <div className="kpi-tile">
          <small>Transfer Proposals</small>
          <h2>{Number(summary.totalProposals || 0).toLocaleString()}</h2>
          <span className="kpi-meta">Safe inter-facility matches</span>
        </div>
        <div className="kpi-tile">
          <small>Units to Redistribute</small>
          <h2 style={{ color: '#1E50A0' }}>{Number(summary.totalUnitsToTransfer || 0).toLocaleString()}</h2>
          <span className="kpi-meta">Across {Number(summary.shortagesMitigated || 0)} shortage pairs</span>
        </div>
        <div className="kpi-tile">
          <small>Expiry Waste Avoided</small>
          <h2 style={{ color: '#16A34A' }}>{Number(summary.expiryWasteAvoided || 0).toLocaleString()}</h2>
          <span className="kpi-meta">Near-expiry units reallocated FEFO</span>
        </div>
        <div className="kpi-tile">
          <small>Procurement Required</small>
          <h2 style={{ color: summary.procurementOnlyCount > 0 ? '#D97706' : '#16A34A' }}>
            {Number(summary.procurementOnlyCount || 0).toLocaleString()}
          </h2>
          <span className="kpi-meta">Items without network surplus</span>
        </div>
      </div>

      <div className="toolbar">
        <div className="filters" style={{ margin: 0 }}>
          <label>
            Simulated Transit Lead Time (Days)
            <input
              type="number"
              min={0}
              max={14}
              value={transitDays}
              onChange={(e) => onTransitChange(Math.min(14, Math.max(0, Math.trunc(Number(e.target.value) || 0))))}
            />
          </label>
        </div>
        <button type="button" className="btn-secondary" disabled={busy} onClick={onRefresh}>
          Recompute Network Plan
        </button>
      </div>

      <section className="glass-card" style={{ marginBottom: 16 }}>
        <div className="chart-head">
          <div>
            <small>SMART RESOURCE REDISTRIBUTION</small>
            <h3>Recommended Inter-Facility Stock Transfers</h3>
          </div>
          <span className="pill pill-ok">{proposals.length} actionable proposals</span>
        </div>
        {proposals.length > 0 ? (
          <div className="proposal-list">
            {proposals.map((p) => (
              <article key={p.id} className="proposal-card">
                <div className="proposal-top">
                  <div>
                    <div className="proposal-route">
                      <strong>{p.medicine_name}</strong>
                      <span className="kpi-meta">({p.medicine_id})</span>
                      <span className="route-badge">
                        {p.from_facility} → {p.to_facility}
                      </span>
                    </div>
                    <div className="kpi-meta" style={{ marginTop: 4 }}>
                      Lot {p.lot_number} · Expires {p.expiry_date} · Transit {p.transit_days}d
                      {p.recipient_shortage_date ? ` · Shortage on ${p.recipient_shortage_date}` : ''}
                    </div>
                  </div>
                  <div className="proposal-actions">
                    <span
                      className={`pill ${
                        p.priority === 'critical' ? 'pill-crit' : p.priority === 'high' ? 'pill-warn' : 'pill-ok'
                      }`}
                    >
                      {p.priority}
                    </span>
                    <button type="button" disabled={busy} onClick={() => onProposeExecute(p)}>
                      Approve &amp; Transfer {p.recommended_qty} {p.unit}
                    </button>
                  </div>
                </div>
                <p className="proposal-rationale">{p.rationale}</p>
                <div className="proposal-metrics">
                  <span>
                    Donor ({p.from_facility}): <strong>{p.donor_stock_before}</strong> →{' '}
                    <strong>{p.donor_stock_after}</strong> units
                  </span>
                  <span>
                    Recipient ({p.to_facility}): <strong>{p.recipient_stock_before}</strong> →{' '}
                    <strong>{p.recipient_stock_after}</strong> units
                  </span>
                  <span>
                    Unmet Demand: <strong>{p.unmet_before}</strong> → <strong>{p.unmet_after}</strong>
                  </span>
                  {p.expiry_waste_avoided > 0 && (
                    <span style={{ color: '#15803D', fontWeight: 700 }}>
                      Saves {p.expiry_waste_avoided} units from expiry
                    </span>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="kpi-meta">
            No safe inter-facility transfer proposals are currently needed or available with current surplus constraints.
          </p>
        )}
      </section>

      <section className="glass-card">
        <div className="chart-head">
          <div>
            <small>AI DECISION INTELLIGENCE</small>
            <h3>Shortage Root Causes &amp; Supply-Chain Actions</h3>
          </div>
        </div>
        {insights.length > 0 ? (
          <div className="table" style={{ marginTop: 8, boxShadow: 'none' }}>
            <table>
              <thead>
                <tr>
                  <th>Facility / Medicine</th>
                  <th>Stock vs Limit</th>
                  <th>14d Demand</th>
                  <th>Shortage Date</th>
                  <th>Root Cause Drivers</th>
                  <th>Recommended Action</th>
                </tr>
              </thead>
              <tbody>
                {insights.map((ins) => (
                  <tr key={ins.id}>
                    <td>
                      <strong>{ins.facility_id}</strong> · {ins.medicine_name}
                      <div className="kpi-meta">{ins.medicine_id}</div>
                    </td>
                    <td>
                      {ins.current_stock} / {ins.min_stock_limit}
                      <div>
                        <span className={`pill ${ins.severity === 'critical' ? 'pill-crit' : 'pill-warn'}`}>
                          Deficit: {ins.deficit_qty}
                        </span>
                      </div>
                    </td>
                    <td>{ins.predicted_demand_14d} units</td>
                    <td>{ins.first_shortage_on || 'Threshold breach'}</td>
                    <td className="cell-wrap">
                      <ul className="driver-list">
                        {(ins.drivers || []).map((d: string) => (
                          <li key={d}>{d}</li>
                        ))}
                      </ul>
                    </td>
                    <td className="cell-wrap">
                      <span
                        className={`pill ${
                          ins.action_type === 'redistribution'
                            ? 'pill-ok'
                            : ins.action_type === 'hybrid'
                            ? 'pill-warn'
                            : 'pill-crit'
                        }`}
                        style={{ marginBottom: 4 }}
                      >
                        {ins.action_type}
                      </span>
                      <div>{ins.recommended_action}</div>
                      <PlanExplanation key={JSON.stringify([transitDays, ins])} id={ins.id} days={transitDays} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="kpi-meta">All monitored facility-medicine pairs currently meet demand and safety stock targets.</p>
        )}
      </section>
    </>
  )
}
