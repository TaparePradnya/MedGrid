'use client'
import { useState } from 'react'

type Row = Record<string, any>

export function StockBarChart({ data }: { data: Row[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  if (!data.length) return <p>No stock data available.</p>
  const maxVal = Math.max(10, ...data.flatMap((d) => [Number(d.stock || 0), Number(d.min_stock_limit || 0)]))
  const w = 540
  const h = 175
  const pad = 26
  const barW = Math.max(14, (w - pad * 2) / data.length - 8)

  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} aria-label="Available stock by medicine">
        {[0.25, 0.5, 0.75, 1].map((frac) => (
          <line
            key={frac}
            x1={pad}
            x2={w - 10}
            y1={h - pad - frac * (h - pad * 2)}
            y2={h - pad - frac * (h - pad * 2)}
            stroke="rgba(30,80,160,0.08)"
            strokeDasharray="3 3"
          />
        ))}
        {data.map((d, i) => {
          const x = pad + i * ((w - pad * 2) / data.length)
          const barH = (Number(d.stock || 0) / maxVal) * (h - pad * 2)
          const limitY = h - pad - (Number(d.min_stock_limit || 0) / maxVal) * (h - pad * 2)
          const isLow = Number(d.stock) < Number(d.min_stock_limit)
          return (
            // biome-ignore lint/a11y/useSemanticElements: SVG chart marks cannot contain native HTML buttons.
            <g
              key={d.code}
              tabIndex={0}
              role="button"
              onClick={() => setHoverIdx(i)}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  setHoverIdx(i)
                }
              }}
              aria-label={`${d.name} (${d.code}): ${d.stock} units available, minimum limit ${d.min_stock_limit}`}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              onFocus={() => setHoverIdx(i)}
              onBlur={() => setHoverIdx(null)}
            >
              <rect
                x={x}
                y={h - pad - barH}
                width={barW}
                height={Math.max(2, barH)}
                rx={6}
                fill={isLow ? '#E5484D' : hoverIdx === i ? '#3B82F6' : '#1E50A0'}
              />
              <line x1={x - 2} x2={x + barW + 2} y1={limitY} y2={limitY} stroke="#F59E0B" strokeWidth="2" />
              <text x={x + barW / 2} y={h - 8} textAnchor="middle" fontSize="10" fill="#64748B">
                {d.code}
              </text>
            </g>
          )
        })}
      </svg>
      <div className="chart-legend">
        <span><i className="dot" style={{ background: '#1E50A0' }} /> Healthy stock</span>
        <span><i className="dot" style={{ background: '#E5484D' }} /> Below min limit</span>
        <span><i className="dot" style={{ background: '#F59E0B' }} /> Min stock limit</span>
      </div>
      {hoverIdx !== null && data[hoverIdx] && (
        <div className="chart-tooltip" aria-live="polite">
          <strong>{data[hoverIdx].name} ({data[hoverIdx].code})</strong>: {data[hoverIdx].stock} units available (min limit: {data[hoverIdx].min_stock_limit})
        </div>
      )}
    </div>
  )
}

export function DemandLineChart({
  data,
  demandKey = 'predicted_demand',
  stockKey = 'projected_stock',
}: {
  data: Row[]
  demandKey?: string
  stockKey?: string
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  if (!data.length) return <p>No forecast points available.</p>
  const maxVal = Math.max(1, ...data.flatMap((r) => [Number(r[demandKey] || 0), Number(r[stockKey] || 0)]))
  const w = 560
  const h = 175
  const pad = 22
  const toX = (i: number) => pad + (i * (w - pad * 2)) / Math.max(1, data.length - 1)
  const toY = (v: number) => h - pad - (v * (h - pad * 2)) / maxVal

  const demandPts = data.map((r, i) => `${toX(i)},${toY(Number(r[demandKey] || 0))}`).join(' ')
  const stockPts = data.map((r, i) => `${toX(i)},${toY(Number(r[stockKey] || 0))}`).join(' ')
  const areaPts = `${pad},${h - pad} ${stockPts} ${toX(data.length - 1)},${h - pad}`

  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} aria-label="Demand vs projected stock">
        <defs>
          <linearGradient id="stockFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line
            key={f}
            x1={pad}
            x2={w - pad}
            y1={h - pad - f * (h - pad * 2)}
            y2={h - pad - f * (h - pad * 2)}
            stroke="rgba(30,80,160,0.08)"
            strokeDasharray="3 3"
          />
        ))}
        <polygon points={areaPts} fill="url(#stockFill)" />
        <polyline fill="none" stroke="#3B82F6" strokeWidth="2.8" points={stockPts} />
        <polyline fill="none" stroke="#1E50A0" strokeWidth="2.8" strokeDasharray="6 4" points={demandPts} />
        {data.map((r, i) => {
          const dt = r.forecast_date || r.date
          return (
            // biome-ignore lint/a11y/useSemanticElements: SVG chart marks cannot contain native HTML buttons.
            <g
              key={dt || i}
              tabIndex={0}
              role="button"
              onClick={() => setHoverIdx(i)}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  setHoverIdx(i)
                }
              }}
              aria-label={`${dt}: demand ${Number(r[demandKey]).toFixed(1)}, projected stock ${Number(r[stockKey]).toFixed(1)}`}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              onFocus={() => setHoverIdx(i)}
              onBlur={() => setHoverIdx(null)}
            >
              <circle
                cx={toX(i)}
                cy={toY(Number(r[demandKey] || 0))}
                r={hoverIdx === i ? 5 : 3}
                fill="#1E50A0"
              />
              <circle
                cx={toX(i)}
                cy={toY(Number(r[stockKey] || 0))}
                r={hoverIdx === i ? 5 : 3}
                fill="#3B82F6"
              />
            </g>
          )
        })}
      </svg>
      <div className="chart-legend">
        <span><i className="dot" style={{ background: '#3B82F6' }} /> Projected Stock</span>
        <span><i className="dot" style={{ background: '#1E50A0' }} /> Predicted Demand</span>
      </div>
      {hoverIdx !== null && data[hoverIdx] && (
        <div className="chart-tooltip" aria-live="polite">
          <strong>{data[hoverIdx].forecast_date || data[hoverIdx].date}</strong> · Demand:{' '}
          {Number(data[hoverIdx][demandKey]).toFixed(1)} units · Projected Stock:{' '}
          {Number(data[hoverIdx][stockKey]).toFixed(1)} units
          {data[hoverIdx].stockout_predicted ? ' · ⚠ Stockout predicted' : ''}
        </div>
      )}
    </div>
  )
}

export function ForecastDonutChart({ data }: { data: Row[] }) {
  if (!data.length) return <p>No forecast points available.</p>
  const totalDemand = data.reduce((sum, r) => sum + Number(r.predicted_demand || 0), 0)
  const totalUnmet = data.reduce((sum, r) => sum + Number(r.projected_unmet_demand || 0), 0)
  const coveredDemand = Math.max(0, totalDemand - totalUnmet)
  const remainingStock = Math.max(0, Number(data[data.length - 1]?.projected_stock || 0))
  const shortageDays = data.filter((r) => Boolean(r.stockout_predicted)).length
  const coveragePct = totalDemand > 0 ? Math.round((coveredDemand / totalDemand) * 100) : 100

  const segments = [
    { label: 'Covered Demand', value: coveredDemand, color: '#3B82F6' },
    ...(totalUnmet > 0 ? [{ label: 'Unmet Shortage', value: totalUnmet, color: '#E5484D' }] : []),
    ...(remainingStock > 0 ? [{ label: 'Ending Stock', value: remainingStock, color: '#16A34A' }] : []),
  ]
  const total = Math.max(1, segments.reduce((s, seg) => s + seg.value, 0))
  const r = 56
  const circ = 2 * Math.PI * r
  let offset = 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
      <svg viewBox="0 0 160 160" style={{ width: 168, height: 168 }} role="img" aria-label={`Forecast demand coverage: ${coveragePct}% covered`}>
        <circle cx="80" cy="80" r={r} fill="none" stroke="rgba(148,163,184,0.2)" strokeWidth="18" />
        {segments.map((seg) => {
          const len = (seg.value / total) * circ
          const dashOffset = -offset
          offset += len
          return (
            <circle
              key={seg.label}
              cx="80"
              cy="80"
              r={r}
              fill="none"
              stroke={seg.color}
              strokeWidth="18"
              strokeDasharray={`${len} ${circ}`}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 80 80)"
            />
          )
        })}
        <text x="80" y="76" textAnchor="middle" fontSize="22" fontWeight="700" fill="#0F172A">
          {coveragePct}%
        </text>
        <text x="80" y="95" textAnchor="middle" fontSize="11" fill="#64748B">
          Demand Covered
        </text>
      </svg>
      <div className="chart-legend" style={{ justifyContent: 'center', marginTop: 0 }}>
        {segments.map((seg) => (
          <span key={seg.label}>
            <i className="dot" style={{ background: seg.color }} />
            {seg.label}: {Math.round(seg.value).toLocaleString()}
          </span>
        ))}
      </div>
      <div className="kpi-meta" style={{ textAlign: 'center' }}>
        Total Demand: {Math.round(totalDemand).toLocaleString()} units · {shortageDays} / {data.length} shortage days
      </div>
    </div>
  )
}
