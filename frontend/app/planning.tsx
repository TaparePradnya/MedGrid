'use client'
import { useState } from 'react'

type Series = {
  facility: string
  medicine: string
  limit: number
  lots: { quantity: number; expiry: string }[]
  days: { date: string; demand: number }[]
}

function simulate(s: Series, arrival: number, quantity: number) {
  const lots = s.lots.map((l) => ({ ...l })).sort((a, b) => a.expiry.localeCompare(b.expiry))
  let unmet = 0
  let first = ''
  for (const [i, day] of s.days.entries()) {
    if (i + 1 === arrival) lots.push({ quantity, expiry: '9999-12-31' })
    let remaining = day.demand
    for (const lot of lots) {
      if (lot.expiry < day.date) continue
      const used = Math.min(remaining, lot.quantity)
      lot.quantity -= used
      remaining -= used
    }
    if (remaining > 0.00001) {
      unmet += remaining
      first ||= day.date
    }
  }
  return { first: first || 'None', unmet: unmet.toFixed(1) }
}

export function Planning({
  series,
  preferredFacility,
  preferredMedicine,
}: {
  series: Series[]
  preferredFacility?: string
  preferredMedicine?: string
}) {
  const [key, select] = useState('')
  const [lead, setLead] = useState(3)
  const [delay, setDelay] = useState(2)
  const [override, setOverride] = useState<number | null>(null)

  const preferredKey =
    preferredFacility && preferredMedicine ? `${preferredFacility}/${preferredMedicine}` : ''
  const s =
    series.find((x) => `${x.facility}/${x.medicine}` === (key || preferredKey)) || series[0]

  if (!s?.days.length) {
    return (
      <section className="glass-card" style={{ marginTop: 16 }}>
        <small>PROCUREMENT PLANNING</small>
        <h3>Reorder and delivery planning</h3>
        <p className="kpi-meta" style={{ marginTop: 8 }}>
          Planning requires a published forecast.
        </p>
      </section>
    )
  }

  const arrival = Math.min(lead, s.days.length)
  // Count stock surviving until delivery plus earlier-expiring units actually usable before expiry.
  const lots = s.lots.map((l) => ({ ...l })).sort((a, b) => a.expiry.localeCompare(b.expiry))
  let earlyUse = 0
  for (const day of s.days.slice(0, arrival)) {
    let need = day.demand
    for (const l of lots) {
      if (l.expiry < day.date) continue
      const used = Math.min(l.quantity, need)
      l.quantity -= used
      need -= used
      earlyUse += used
    }
  }
  const arrivalDate = s.days[arrival - 1].date
  const supply = earlyUse + lots.reduce((n, l) => n + (l.expiry >= arrivalDate ? l.quantity : 0), 0)
  const demand = s.days.slice(0, arrival).reduce((n, d) => n + d.demand, 0)
  const order = Math.max(0, Math.ceil(demand + s.limit - supply))
  const receipt = override ?? order
  const onTime = simulate(s, arrival, receipt)
  const late = simulate(s, arrival + delay, receipt)

  return (
    <section className="glass-card" style={{ marginTop: 16 }}>
      <div className="chart-head">
        <div>
          <small>INTELLIGENT PROCUREMENT PLANNING</small>
          <h3>Reorder &amp; Delivery Lead-Time Simulator</h3>
        </div>
        <span className="pill pill-ok">Suggested Order: {order} units</span>
      </div>

      <div className="planning-grid">
        <label>
          Facility &amp; Medicine
          <select
            value={`${s.facility}/${s.medicine}`}
            onChange={(e) => {
              select(e.target.value)
              setOverride(null)
            }}
          >
            {series.map((x) => (
              <option key={`${x.facility}/${x.medicine}`} value={`${x.facility}/${x.medicine}`}>
                {x.facility} / {x.medicine}
              </option>
            ))}
          </select>
        </label>
        <label>
          Lead time (forecast days)
          <input
            type="number"
            min={1}
            max={s.days.length}
            value={arrival}
            onChange={(e) => setLead(Math.max(1, Math.min(s.days.length, Math.trunc(+e.target.value || 1))))}
          />
        </label>
        <label>
          Simulated receipt (units)
          <input
            type="number"
            min={0}
            value={receipt}
            onChange={(e) => setOverride(Math.max(0, Math.trunc(+e.target.value || 0)))}
          />
        </label>
        <label>
          Delivery delay (days)
          <input
            type="number"
            min={0}
            max={90}
            value={delay}
            onChange={(e) => setDelay(Math.min(90, Math.max(0, Math.trunc(+e.target.value || 0))))}
          />
        </label>
      </div>

      <p style={{ margin: '12px 0' }}>
        Recommended purchase order: <strong>{order} units</strong> arriving by <strong>{arrivalDate}</strong>{' '}
        (maintaining a {s.limit}-unit safety buffer).
      </p>

      <div className="table" style={{ marginTop: 8, boxShadow: 'none' }}>
        <table>
          <thead>
            <tr>
              <th>Receipt scenario</th>
              <th>First shortage</th>
              <th>Unmet units</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>On time (day {arrival})</td>
              <td>{onTime.first}</td>
              <td>{onTime.unmet}</td>
            </tr>
            <tr>
              <td>{delay} days late (day {arrival + delay})</td>
              <td>{late.first}</td>
              <td>{late.unmet}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="kpi-meta" style={{ marginTop: 10 }}>
        Projection through {s.days.at(-1)?.date}. Receipts arrive before dispensing. Earliest-expiring lots are used first (FEFO).
      </p>
    </section>
  )
}
