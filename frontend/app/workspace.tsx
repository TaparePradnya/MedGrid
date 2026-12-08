'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import {Planning} from './planning'
import { api, supabaseClient } from './client'

type Row = Record<string, any>

const PAGES = [
  { key: 'dashboard', label: 'Dashboard', href: '/app' },
  { key: 'inventory', label: 'Inventory', href: '/app/inventory' },
  { key: 'forecasting', label: 'Forecasting', href: '/app/forecasting' },
  { key: 'alerts', label: 'Alerts', href: '/app/alerts' },
]

function NavIcon({ k }: { k: string }) {
  const p = {
    width: 16,
    height: 16,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  }
  if (k === 'dashboard')
    return (
      <svg {...p}>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    )
  if (k === 'inventory')
    return (
      <svg {...p}>
        <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
        <path d="m3.3 7 8.7 5 8.7-5M12 22V12" />
      </svg>
    )
  if (k === 'forecasting')
    return (
      <svg {...p}>
        <path d="M3 17l6-6 4 4 8-8" />
        <path d="M17 7h4v4" />
      </svg>
    )
  return (
    <svg {...p}>
      <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a2 2 0 0 0 3.4 0" />
    </svg>
  )
}

function StockBarChart({ data }: { data: Row[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  if (!data.length) return <p>No stock data available.</p>
  const maxVal = Math.max(10, ...data.flatMap((d) => [Number(d.stock || 0), Number(d.min_stock_limit || 0)]))
  const w = 540
  const h = 175
  const pad = 26
  const barW = Math.max(14, (w - pad * 2) / data.length - 8)

  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Available stock by medicine">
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
            <g
              key={d.code}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              style={{ cursor: 'pointer' }}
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
        <div className="chart-tooltip">
          <strong>{data[hoverIdx].name} ({data[hoverIdx].code})</strong>: {data[hoverIdx].stock} units available (min limit: {data[hoverIdx].min_stock_limit})
        </div>
      )}
    </div>
  )
}

function DemandLineChart({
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
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Demand vs projected stock">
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
        {data.map((r, i) => (
          <g key={r.forecast_date || r.date || i}>
            <circle
              cx={toX(i)}
              cy={toY(Number(r[demandKey] || 0))}
              r={hoverIdx === i ? 5 : 3}
              fill="#1E50A0"
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              style={{ cursor: 'pointer' }}
            />
            <circle
              cx={toX(i)}
              cy={toY(Number(r[stockKey] || 0))}
              r={hoverIdx === i ? 5 : 3}
              fill="#3B82F6"
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              style={{ cursor: 'pointer' }}
            />
          </g>
        ))}
      </svg>
      <div className="chart-legend">
        <span><i className="dot" style={{ background: '#3B82F6' }} /> Projected Stock</span>
        <span><i className="dot" style={{ background: '#1E50A0' }} /> Predicted Demand</span>
      </div>
      {hoverIdx !== null && data[hoverIdx] && (
        <div className="chart-tooltip">
          <strong>{data[hoverIdx].forecast_date || data[hoverIdx].date}</strong> · Demand:{' '}
          {Number(data[hoverIdx][demandKey]).toFixed(1)} units · Projected Stock:{' '}
          {Number(data[hoverIdx][stockKey]).toFixed(1)} units
          {data[hoverIdx].stockout_predicted ? ' · ⚠ Stockout predicted' : ''}
        </div>
      )}
    </div>
  )
}

function ForecastDonutChart({ data }: { data: Row[] }) {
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
      <svg viewBox="0 0 160 160" style={{ width: 168, height: 168 }} role="img" aria-label="Forecast demand coverage circular chart">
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

export default function Workspace({ feature }: { feature: string }) {
  const [navOpen, setNavOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [statusNotice, setStatusNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [openAlertCount, setOpenAlertCount] = useState(0)
  const [toasts, setToasts] = useState<Row[]>([])
  const seenAlertIds = useRef<Set<string>>(new Set())

  const [facility, setFacility] = useState('')
  const [dashboardData, setDashboardData] = useState<Row | null>(null)

  const [invData, setInvData] = useState<{ items: Row[]; totalCount?: number; medicines: Row[]; facilities: string[] } | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [invOffset, setInvOffset] = useState(0)
  const [modalMode, setModalMode] = useState<'add' | 'edit' | null>(null)
  const [editingItem, setEditingItem] = useState<Row | null>(null)
  const [formState, setFormState] = useState({
    facility_id: 'F001',
    medicine_code: '',
    medicine_name: '',
    category: 'General',
    min_stock_limit: 20,
    lot_number: '',
    quantity: 50,
    expiry_date: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
  })

  const [forecastFacility, setForecastFacility] = useState('')
  const [forecastMedicine, setForecastMedicine] = useState('M001')
  const [horizon, setHorizon] = useState(14)
  const [forecastData, setForecastData] = useState<Row | null>(null)

  const [alertsData, setAlertsData] = useState<{ items: Row[]; openCount: number; totalCount?: number } | null>(null)
  const [alertStatusFilter, setAlertStatusFilter] = useState('all')
  const [alertTypeFilter, setAlertTypeFilter] = useState('all')
  const [alertOffset, setAlertOffset] = useState(0)
  const [emailModalOpen, setEmailModalOpen] = useState(false)
  const [emailTargetAlert, setEmailTargetAlert] = useState<Row | null>(null)
  const [emailForm, setEmailForm] = useState({ recipient: '', subject: '', message: '' })

  const pushToasts = useCallback((alerts: Row[]) => {
    if (!alerts?.length) return
    const fresh = alerts.filter((a) => !seenAlertIds.current.has(a.id))
    if (!fresh.length) return
    fresh.forEach((a) => seenAlertIds.current.add(a.id))
    setToasts((prev) => [...fresh, ...prev].slice(0, 3))
  }, [])

  const loadAlertsBadge = useCallback(async () => {
    try {
      const res = await api<{ items: Row[]; openCount: number }>('alerts?status=open')
      setOpenAlertCount(res.openCount || 0)
      if (seenAlertIds.current.size === 0) {
        // Show the top open critical/warning alert once on initial entry if any exist
        res.items.forEach((a) => seenAlertIds.current.add(a.id))
        if (res.items.length > 0) {
          setToasts([res.items[0]])
        }
      } else {
        pushToasts(res.items)
      }
    } catch {
      // Ignore poll error
    }
  }, [pushToasts])

  const loadPage = useCallback(async () => {
    setError('')
    try {
      if (feature === 'dashboard') {
        const res = await api(`dashboard?facility_id=${encodeURIComponent(facility)}`)
        setDashboardData(res)
        setOpenAlertCount(res.kpis?.openAlertsCount || 0)
      } else if (feature === 'inventory') {
        const q = new URLSearchParams({
          facility_id: facility,
          search,
          status: statusFilter,
          limit: '50',
          offset: String(invOffset),
        })
        const res = await api(`inventory?${q}`)
        setInvData(res)
      } else if (feature === 'forecasting') {
        const q = new URLSearchParams({
          facility_id: forecastFacility,
          medicine_id: forecastMedicine,
          horizon: String(horizon),
        })
        const res = await api(`forecasting?${q}`)
        setForecastFacility(res.facility_id)
        setForecastData(res)
      } else if (feature === 'alerts') {
        const q = new URLSearchParams({
          status: alertStatusFilter,
          alert_type: alertTypeFilter,
          limit: '50',
          offset: String(alertOffset),
        })
        const res = await api(`alerts?${q}`)
        setAlertsData(res)
        setOpenAlertCount(res.openCount || 0)
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load data')
    } finally {
      setLoading(false)
    }
  }, [feature, facility, search, statusFilter, invOffset, forecastFacility, forecastMedicine, horizon, alertStatusFilter, alertTypeFilter, alertOffset])

  useEffect(() => {
    setLoading(true)
    void loadPage()
    void loadAlertsBadge()
  }, [loadPage, loadAlertsBadge])

  // Continuous background refresh + Supabase Realtime
  useEffect(() => {
    if (supabaseClient) {
      let refreshTimer: ReturnType<typeof setTimeout> | undefined
      const refresh = () => {
        if (refreshTimer) return
        refreshTimer=setTimeout(()=>{refreshTimer=undefined;void loadPage()},500)
      }
      const channel = supabaseClient
        .channel('medgrid-realtime')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory' }, refresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'medicines' }, refresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'forecasts' }, refresh)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, (payload) => {
          if (payload.new) pushToasts([payload.new as Row])
          void loadPage()
          void loadAlertsBadge()
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications' }, () => {
          void loadPage()
          void loadAlertsBadge()
        })
        .subscribe()
      return () => {
        clearTimeout(refreshTimer)
        void supabaseClient?.removeChannel(channel)
      }
    }
    const timer = setInterval(() => {
      void loadAlertsBadge()
    }, 15000)
    return () => clearInterval(timer)
  }, [loadPage, loadAlertsBadge, pushToasts])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNavOpen(false)
        setModalMode(null)
        setEmailModalOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function openAddModal() {
    setEditingItem(null)
    setFormState({
      facility_id: facility || invData?.facilities?.[0] || 'F001',
      medicine_code: '',
      medicine_name: '',
      category: 'General',
      min_stock_limit: 20,
      lot_number: `LOT-${Math.floor(1000 + Math.random() * 9000)}`,
      quantity: 50,
      expiry_date: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
    })
    setModalMode('add')
  }

  function openEditModal(item: Row) {
    setEditingItem(item)
    setFormState({
      facility_id: item.facility_id,
      medicine_code: item.medicine_id,
      medicine_name: item.medicine_name,
      category: item.category || 'General',
      min_stock_limit: Number(item.min_stock_limit ?? 20),
      lot_number: item.lot_number,
      quantity: Number(item.quantity ?? 0),
      expiry_date: item.expiry_date,
    })
    setModalMode('edit')
  }

  async function handleSaveMedicine(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      let res: Row
      if (modalMode === 'add') {
        res = await api('inventory', { method: 'POST', body: formState })
      } else if (editingItem) {
        res = await api(`inventory/${editingItem.id}`, { method: 'PUT', body: formState })
      } else {
        return
      }
      if (res.newAlerts?.length) pushToasts(res.newAlerts)
      setModalMode(null)
      await Promise.all([loadPage(), loadAlertsBadge()])
    } catch (err: any) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleAdjustStock(item: Row, type: 'receipt' | 'issue') {
    const qtyStr = prompt(
      `${type === 'receipt' ? 'Add stock' : 'Issue/dispense stock'} for ${item.medicine_name} (${item.lot_number}):`,
      '10'
    )
    if (!qtyStr) return
    const qty = Number(qtyStr)
    if (!Number.isFinite(qty) || qty <= 0) return
    setBusy(true)
    try {
      const res = await api(`inventory/${item.id}/adjust`, {
        method: 'POST',
        body: { type, quantity: qty, reason: `Manual ${type}` },
      })
      if (res.newAlerts?.length) pushToasts(res.newAlerts)
      await Promise.all([loadPage(), loadAlertsBadge()])
    } catch (err: any) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteItem(item: Row) {
    if (!confirm(`Delete ${item.medicine_name} (${item.lot_number}) at ${item.facility_id}?`)) return
    setBusy(true)
    try {
      await api(`inventory/${item.id}`, { method: 'DELETE' })
      await Promise.all([loadPage(), loadAlertsBadge()])
    } catch (err: any) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleRunForecast() {
    setBusy(true)
    setError('')
    try {
      const res = await api('forecasting/run', {
        method: 'POST',
        body: { facility_id: forecastFacility, medicine_id: forecastMedicine, horizon },
      })
      if (res.newAlerts?.length) pushToasts(res.newAlerts)
      await Promise.all([loadPage(), loadAlertsBadge()])
    } catch (err: any) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleAcknowledge(id: string) {
    setBusy(true)
    try {
      await api(`alerts/${id}/acknowledge`, { method: 'POST', body: {} })
      await Promise.all([loadPage(), loadAlertsBadge()])
    } catch (err: any) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  function openEmailModal(alert?: Row) {
    setEmailTargetAlert(alert || null)
    const severity = String(alert?.severity || 'info').toUpperCase()
    setEmailForm({
      recipient: emailForm.recipient || '',
      subject: alert
        ? `[MedGrid · ${severity}] ${alert.title || alert.medicine_id} (${alert.facility_id})`
        : `[MedGrid · SUMMARY] Inventory & Shortage Alert Summary (${openAlertCount} Open)`,
      message: alert
        ? `Hello Team,\n\nAn automated MedGrid inventory alert requires your attention:\n\n• Alert: ${alert.title || alert.alert_type}\n• Facility: ${alert.facility_id}\n• Medicine: ${alert.medicine_id}\n• Severity: ${severity}\n\nDetails:\n${alert.message}\n\nRecommended Action:\nPlease review this item in the MedGrid workspace and initiate replenishment, redistribution, or FEFO dispatch as needed.\n\nRegards,\nMedGrid Inventory Operations`
        : `Hello Team,\n\nHere is the current MedGrid network inventory alert summary:\n\n• Active Open Alerts: ${openAlertCount}\n\nRecommended Action:\nPlease review open low-stock, expiry, and ML shortage predictions in the MedGrid workspace to coordinate replenishment or inter-facility transfers.\n\nRegards,\nMedGrid Inventory Operations`,
    })
    setEmailModalOpen(true)
  }

  async function handleSendEmailSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!emailForm.recipient.trim()) return
    setBusy(true)
    setStatusNotice('')
    setError('')
    try {
      const endpoint = emailTargetAlert ? `alerts/${emailTargetAlert.id}/send-email` : 'email/send'
      const res = await api(endpoint, {
        method: 'POST',
        body: {
          recipient: emailForm.recipient.trim(),
          subject: emailForm.subject.trim(),
          message: emailForm.message.trim(),
        },
      })
      setEmailModalOpen(false)
      if (res.mailResult?.sent) {
        setStatusNotice(`Email sent to ${emailForm.recipient.trim()} (Status: ${res.mailResult.status}).`)
      } else {
        setStatusNotice(`Email ${res.mailResult?.status || 'skipped'}: ${res.mailResult?.reason || 'Configure BREVO_API_KEY on server to deliver live emails.'}`)
      }
      await loadPage()
    } catch (err: any) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleRunMonitor() {
    setBusy(true)
    try {
      const res = await api('alerts/check', { method: 'POST', body: {} })
      if (res.created?.length) pushToasts(res.created)
      await Promise.all([loadPage(), loadAlertsBadge()])
    } catch (err: any) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const pageTitle = PAGES.find((p) => p.key === feature)?.label || 'Dashboard'

  return (
    <div className="shell">
      <div className="topbar-wrap">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="menu-btn"
              aria-label="Open navigation"
              aria-expanded={navOpen}
              onClick={() => setNavOpen((o) => !o)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>
            <Link className="brand" href="/">
              <span className="brand-mark">✚</span>
              <span>MedGrid</span>
            </Link>
          </div>
          <nav className="nav-toggle" aria-label="Main navigation">
            {PAGES.map((p) => (
              <Link key={p.key} href={p.href} aria-current={feature === p.key ? 'page' : undefined}>
                <NavIcon k={p.key} />
                <span>{p.label}</span>
              </Link>
            ))}
          </nav>
          <div className="topbar-right">
            <span className="badge">● ML Model Active</span>
            <button type="button" className="icon-pill-btn" onClick={() => openEmailModal()}>
              ✉ Email
            </button>
            <Link href="/app/alerts" className="bell-btn" aria-label="View alerts">
              <NavIcon k="alerts" />
              {openAlertCount > 0 && <span className="nav-badge">{openAlertCount}</span>}
            </Link>
          </div>
        </header>
      </div>

      {navOpen && <div className="drawer-backdrop" onClick={() => setNavOpen(false)} aria-hidden="true" />}
      <aside className={navOpen ? 'drawer open' : 'drawer'} aria-label="Workspace navigation">
        <div className="drawer-head">
          <strong>MedGrid Views</strong>
          <button type="button" className="drawer-close" aria-label="Close navigation" onClick={() => setNavOpen(false)}>
            ×
          </button>
        </div>
        <nav>
          {PAGES.map((p) => (
            <Link
              key={p.key}
              href={p.href}
              aria-current={feature === p.key ? 'page' : undefined}
              onClick={() => setNavOpen(false)}
            >
              <NavIcon k={p.key} />
              <span>{p.label}</span>
              {p.key === 'alerts' && openAlertCount > 0 && <span className="nav-badge">{openAlertCount}</span>}
            </Link>
          ))}
        </nav>
      </aside>

      <main className="work">
        <div className="page-head">
          <div>
            <h1>{pageTitle}</h1>
            <div className="page-sub">
              {supabaseClient ? 'Connected to Supabase Realtime & Continuous ML Engine' : 'Live Local Store & Continuous ML Engine'}
            </div>
          </div>
          {feature === 'dashboard' && dashboardData && (
            <label>
              Facility
              <select value={facility} onChange={(e) => setFacility(e.target.value)}>
                <option value="">All facilities</option>
                {(dashboardData.facilities || []).map((f: string) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </label>
          )}
        </div>

        {error && (
          <div role="alert" className="notice">
            <span>{error}</span>
            <button type="button" onClick={() => void loadPage()}>Retry</button>
          </div>
        )}
        {statusNotice && (
          <div role="status" className="glass-card" style={{ marginBottom: 14, padding: '12px 16px' }}>
            {statusNotice}
          </div>
        )}

        {loading && <p role="status">Loading {pageTitle.toLowerCase()}…</p>}

        {/* 1. DASHBOARD BENTO GRID */}
        {!loading && feature === 'dashboard' && dashboardData && (
          <>
            <div className="kpi-grid">
              <div className="kpi-tile">
                <small>Total Medicines</small>
                <h2>{Number(dashboardData.kpis.totalMedicines).toLocaleString()}</h2>
                <span className="kpi-meta">Active catalog items</span>
              </div>
              <div className="kpi-tile">
                <small>Available Stock</small>
                <h2>{Number(dashboardData.kpis.availableStock).toLocaleString()}</h2>
                <span className="kpi-meta">Total dispensing units</span>
              </div>
              <div className="kpi-tile">
                <small>Low-Stock Count</small>
                <h2 style={{ color: dashboardData.kpis.lowStockCount > 0 ? '#E5484D' : '#16A34A' }}>
                  {Number(dashboardData.kpis.lowStockCount).toLocaleString()}
                </h2>
                <span className="kpi-meta">Below minimum threshold</span>
              </div>
              <div className="kpi-tile">
                <small>Predicted Shortages</small>
                <h2 style={{ color: dashboardData.kpis.predictedShortagesCount > 0 ? '#D97706' : '#16A34A' }}>
                  {Number(dashboardData.kpis.predictedShortagesCount).toLocaleString()}
                </h2>
                <span className="kpi-meta">ML 14-day risk series</span>
              </div>
            </div>

            <section className="glass-card"><h3>Forecast freshness and accuracy</h3>
              <p>Latest published record · {dashboardData.quality.published ? new Date(dashboardData.quality.published).toLocaleString() : 'Unavailable'}<br/>
              Oldest series input date · {dashboardData.quality.oldestOrigin || 'Unavailable'}<br/>
              Moving-average fallback · {dashboardData.quality.fallback ? 'In use' : 'No flagged series'}</p>
              <p>Rolling backtest · {dashboardData.quality.backtest.model_version} · mean absolute error in units</p>
              <table><thead><tr><th>Days</th><th>LightGBM</th><th>Seven-day average</th></tr></thead><tbody>{Object.entries(dashboardData.quality.backtest.horizons).map(([h,v])=><tr key={h}><td>{h}</td><td>{(v as Row).mae}</td><td>{(v as Row).baseline_mae}</td></tr>)}</tbody></table>
            </section>
            <Planning series={dashboardData.planning}/>
            <div className="bento-grid">
              <div className="glass-card bento-7">
                <div className="chart-head">
                  <div>
                    <small>ML FORECAST ENGINE</small>
                    <h3>14-Day Predicted Demand vs Projected Stock</h3>
                  </div>
                  <Link href="/app/forecasting" className="btn-secondary" style={{ padding: '6px 12px', borderRadius: 999, fontSize: 12 }}>
                    Explore ML →
                  </Link>
                </div>
                <DemandLineChart data={dashboardData.demandVsStockChart || []} />
              </div>

              <div className="glass-card bento-5">
                <div className="chart-head">
                  <div>
                    <small>MEDICATION STOCK</small>
                    <h3>Medicine Watchlist</h3>
                  </div>
                  <Link href="/app/inventory" className="btn-secondary" style={{ padding: '6px 12px', borderRadius: 999, fontSize: 12 }}>
                    Manage →
                  </Link>
                </div>
                <div className="med-pill-list">
                  {(dashboardData.stockByMedicineChart || []).slice(0, 5).map((m: Row) => {
                    const isLow = Number(m.stock) < Number(m.min_stock_limit)
                    return (
                      <div key={m.code} className={`med-pill-row ${isLow ? 'active' : ''}`}>
                        <div>
                          <strong>{m.name}</strong>
                          <div className="kpi-meta">{m.code} · Min {m.min_stock_limit}</div>
                        </div>
                        <span className={`pill ${isLow ? 'pill-crit' : 'pill-ok'}`}>
                          {m.stock} units
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="glass-card bento-6">
                <div className="chart-head">
                  <div>
                    <small>INVENTORY LEVELS</small>
                    <h3>Stock vs Minimum Limit</h3>
                  </div>
                </div>
                <StockBarChart data={dashboardData.stockByMedicineChart || []} />
              </div>

              <div className="glass-card bento-6">
                <div className="chart-head">
                  <div>
                    <small>RECENT ALERTS</small>
                    <h3>Active Notifications</h3>
                  </div>
                  <Link href="/app/alerts" className="btn-secondary" style={{ padding: '6px 12px', borderRadius: 999, fontSize: 12 }}>
                    View all →
                  </Link>
                </div>
                <div className="med-pill-list">
                  {(dashboardData.recentAlerts || []).slice(0, 5).map((a: Row) => (
                    <div key={a.id} className="med-pill-row">
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {a.title || a.medicine_id}
                        </strong>
                        <div className="kpi-meta">{a.facility_id} · {a.alert_type.replace('_', ' ')}</div>
                      </div>
                      <span className={`pill ${a.severity === 'critical' ? 'pill-crit' : 'pill-warn'}`}>
                        {a.severity}
                      </span>
                    </div>
                  ))}
                  {!(dashboardData.recentAlerts || []).length && <p>No active alerts.</p>}
                </div>
              </div>
            </div>
          </>
        )}

        {/* 2. INVENTORY */}
        {!loading && feature === 'inventory' && invData && (
          <>
            <div className="toolbar">
              <div className="filters" style={{ margin: 0 }}>
                <label>
                  Search Medicine / Lot
                  <input
                    type="search"
                    placeholder="Search name, code, lot…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
                <label>
                  Facility
                  <select value={facility} onChange={(e) => setFacility(e.target.value)}>
                    <option value="">All facilities</option>
                    {(invData.facilities || []).map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Status
                  <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                    <option value="all">All items</option>
                    <option value="low_stock">Low stock</option>
                    <option value="expiring_soon">Expiring soon</option>
                    <option value="healthy">Healthy</option>
                  </select>
                </label>
              </div>
              <button type="button" onClick={openAddModal}>+ Add Medicine / Batch</button>
            </div>

            <div className="table">
              <table>
                <thead>
                  <tr>
                    <th>Facility</th>
                    <th>Code</th>
                    <th>Medicine</th>
                    <th>Lot</th>
                    <th>Quantity</th>
                    <th>Min Limit</th>
                    <th>Expiry Date</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {invData.items.map((r) => (
                    <tr key={r.id}>
                      <td>{r.facility_id}</td>
                      <td>{r.medicine_id}</td>
                      <td className="cell-wrap">{r.medicine_name}</td>
                      <td>{r.lot_number}</td>
                      <td><strong>{r.quantity}</strong></td>
                      <td>{r.min_stock_limit}</td>
                      <td>{r.expiry_date}</td>
                      <td>
                        {r.is_low_stock ? (
                          <span className="pill pill-crit">Low stock</span>
                        ) : r.is_expiring_soon ? (
                          <span className="pill pill-warn">{r.is_expired ? 'Expired' : 'Expiring soon'}</span>
                        ) : (
                          <span className="pill pill-ok">Healthy</span>
                        )}
                      </td>
                      <td>
                        <div className="row-actions">
                          <button type="button" disabled={busy} onClick={() => void handleAdjustStock(r, 'receipt')}>+ Stock</button>
                          <button type="button" disabled={busy} onClick={() => void handleAdjustStock(r, 'issue')}>- Issue</button>
                          <button type="button" disabled={busy} onClick={() => openEditModal(r)}>Edit</button>
                          <button type="button" className="btn-danger" disabled={busy} onClick={() => void handleDeleteItem(r)}>Delete</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!invData.items.length && <p>No matching inventory records.</p>}
            </div>
            {(invOffset > 0 || invOffset + invData.items.length < (invData.totalCount ?? 0)) && (
              <div className="pager">
                {invOffset > 0 && (
                  <button type="button" className="btn-secondary" onClick={() => setInvOffset((o) => Math.max(0, o - 50))}>
                    ← Previous
                  </button>
                )}
                <span className="kpi-meta">
                  Showing {invOffset + 1}–{invOffset + invData.items.length} of {invData.totalCount ?? invData.items.length}
                </span>
                {invOffset + invData.items.length < (invData.totalCount ?? 0) && (
                  <button type="button" onClick={() => setInvOffset((o) => o + 50)}>
                    Next →
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {/* 3. FORECASTING */}
        {!loading && feature === 'forecasting' && forecastData && (
          <>
            <div className="toolbar">
              <div className="filters" style={{ margin: 0 }}>
                <label>
                  Facility
                  <select value={forecastFacility} onChange={(e) => setForecastFacility(e.target.value)}>
                    {(forecastData.facilities || ['F001']).map((f: string) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Medicine
                  <select value={forecastMedicine} onChange={(e) => setForecastMedicine(e.target.value)}>
                    {(forecastData.medicines || []).map((m: Row) => (
                      <option key={m.code} value={m.code}>{m.code} · {m.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Horizon
                  <select value={horizon} onChange={(e) => setHorizon(Number(e.target.value))}>
                    {[7, 14, 30].map((d) => (
                      <option key={d} value={d}>{d} days</option>
                    ))}
                  </select>
                </label>
              </div>
              <button type="button" disabled={busy} onClick={() => void handleRunForecast()}>
                {busy ? 'Running ML Model…' : 'Refresh ML Forecast'}
              </button>
            </div>

            <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
              <div className="kpi-tile">
                <small>Current Available Stock</small>
                <h2>{Number(forecastData.current_stock || 0).toLocaleString()}</h2>
              </div>
              <div className="kpi-tile">
                <small>Colab ML Model</small>
                <h2 style={{ fontSize: 20 }}>{forecastData.model_version}</h2>
              </div>
              <div className="kpi-tile">
                <small>Shortage Prediction</small>
                <h2 style={{ fontSize: 20, color: forecastData.first_shortage_on ? '#E5484D' : '#16A34A' }}>
                  {forecastData.first_shortage_on ? `Shortage on ${forecastData.first_shortage_on}` : 'No shortage predicted'}
                </h2>
              </div>
            </div>

            <div className="bento-grid" style={{ marginTop: 14 }}>
              <div className="glass-card bento-7">
                <div className="chart-head">
                  <div>
                    <small>AS OF {forecastData.as_of_date}</small>
                    <h3>Future Demand vs Predicted Stock Levels</h3>
                  </div>
                </div>
                <DemandLineChart data={forecastData.predictions || []} />
              </div>

              <div className="glass-card bento-5">
                <div className="chart-head">
                  <div>
                    <small>HORIZON SUMMARY ({horizon}D)</small>
                    <h3>Demand &amp; Stock Coverage</h3>
                  </div>
                </div>
                <ForecastDonutChart data={forecastData.predictions || []} />
              </div>
            </div>

            <div className="table">
              <table>
                <thead>
                  <tr>
                    <th>Forecast Date</th>
                    <th>Predicted Demand</th>
                    <th>Projected Stock</th>
                    <th>Unmet Demand</th>
                    <th>Shortage Risk</th>
                  </tr>
                </thead>
                <tbody>
                  {(forecastData.predictions || []).map((r: Row) => (
                    <tr key={r.forecast_date}>
                      <td>{r.forecast_date}</td>
                      <td>{Number(r.predicted_demand).toFixed(2)}</td>
                      <td>{Number(r.projected_stock).toFixed(2)}</td>
                      <td>{Number(r.projected_unmet_demand).toFixed(2)}</td>
                      <td>
                        {r.stockout_predicted ? (
                          <span className="pill pill-crit">Shortage predicted</span>
                        ) : (
                          <span className="pill pill-ok">Covered</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* 4. ALERTS & SEND EMAIL */}
        {!loading && feature === 'alerts' && alertsData && (
          <>
            <div className="toolbar">
              <div className="filters" style={{ margin: 0 }}>
                <label>
                  Alert Type
                  <select value={alertTypeFilter} onChange={(e) => setAlertTypeFilter(e.target.value)}>
                    <option value="all">All types</option>
                    <option value="low_stock">Low stock</option>
                    <option value="predicted_shortage">Predicted shortage</option>
                    <option value="expiring_soon">Expiring soon</option>
                  </select>
                </label>
                <label>
                  Status
                  <select value={alertStatusFilter} onChange={(e) => setAlertStatusFilter(e.target.value)}>
                    <option value="all">All statuses</option>
                    <option value="open">Open</option>
                    <option value="acknowledged">Acknowledged</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </label>
              </div>
              <div className="row-actions">
                <button type="button" className="btn-secondary" onClick={() => openEmailModal()}>
                  ✉ Compose Email
                </button>
                <button type="button" disabled={busy} onClick={() => void handleRunMonitor()}>
                  {busy ? 'Checking…' : 'Run Stock & Expiry Check'}
                </button>
              </div>
            </div>

            <div className="table">
              <table>
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Facility</th>
                    <th>Medicine</th>
                    <th>Message</th>
                    <th>Status</th>
                    <th>Email Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {alertsData.items.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <span className={`pill ${a.severity === 'critical' ? 'pill-crit' : 'pill-warn'}`}>
                          {a.alert_type.replace('_', ' ')}
                        </span>
                      </td>
                      <td>{a.facility_id}</td>
                      <td>{a.medicine_id}</td>
                      <td className="cell-wrap">{a.message}</td>
                      <td>{a.status}<details><summary>History</summary><p>Detected · {new Date(a.created_at).toLocaleString()}</p>{a.acknowledged_at&&<p>Acknowledged · {new Date(a.acknowledged_at).toLocaleString()}</p>}{a.resolved_at&&<p>Recovered · {new Date(a.resolved_at).toLocaleString()}</p>}</details></td>
                      <td>
                        <span className={`pill ${a.email_status === 'sent' ? 'pill-ok' : 'pill-warn'}`}>
                          {a.email_status}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions">
                          <button type="button" disabled={busy} onClick={() => openEmailModal(a)}>
                            Send Email
                          </button>
                          {a.status === 'open' && (
                            <button type="button" disabled={busy} onClick={() => void handleAcknowledge(a.id)}>
                              Acknowledge
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!alertsData.items.length && <p>No alerts match the current filter.</p>}
            </div>
            {(alertOffset > 0 || alertOffset + alertsData.items.length < (alertsData.totalCount ?? 0)) && (
              <div className="pager">
                {alertOffset > 0 && (
                  <button type="button" className="btn-secondary" onClick={() => setAlertOffset((o) => Math.max(0, o - 50))}>
                    ← Previous
                  </button>
                )}
                <span className="kpi-meta">
                  Showing {alertOffset + 1}–{alertOffset + alertsData.items.length} of {alertsData.totalCount ?? alertsData.items.length}
                </span>
                {alertOffset + alertsData.items.length < (alertsData.totalCount ?? 0) && (
                  <button type="button" onClick={() => setAlertOffset((o) => o + 50)}>
                    Next →
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* Add / Edit Medicine Modal */}
      {modalMode && (
        <div className="modal-backdrop" onClick={() => setModalMode(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2>{modalMode === 'add' ? 'Add Medicine / Batch' : 'Edit Medicine Batch'}</h2>
            <form className="modal-form" onSubmit={handleSaveMedicine}>
              <div className="modal-row">
                <label>
                  Facility ID
                  <input
                    required
                    disabled={modalMode === 'edit'}
                    value={formState.facility_id}
                    onChange={(e) => setFormState((s) => ({ ...s, facility_id: e.target.value }))}
                  />
                </label>
                <label>
                  Medicine Code
                  <input
                    required
                    disabled={modalMode === 'edit'}
                    placeholder="e.g. M021"
                    value={formState.medicine_code}
                    onChange={(e) => setFormState((s) => ({ ...s, medicine_code: e.target.value }))}
                  />
                </label>
              </div>
              <label>
                Medicine Name
                <input
                  required
                  placeholder="e.g. Azithromycin 500mg"
                  value={formState.medicine_name}
                  onChange={(e) => setFormState((s) => ({ ...s, medicine_name: e.target.value }))}
                />
              </label>
              <div className="modal-row">
                <label>
                  Category
                  <input
                    required
                    value={formState.category}
                    onChange={(e) => setFormState((s) => ({ ...s, category: e.target.value }))}
                  />
                </label>
                <label>
                  Lot Number
                  <input
                    required
                    value={formState.lot_number}
                    onChange={(e) => setFormState((s) => ({ ...s, lot_number: e.target.value }))}
                  />
                </label>
              </div>
              <div className="modal-row">
                <label>
                  Quantity
                  <input
                    type="number"
                    min={0}
                    required
                    value={formState.quantity}
                    onChange={(e) => setFormState((s) => ({ ...s, quantity: Number(e.target.value) }))}
                  />
                </label>
                <label>
                  Min Stock Limit
                  <input
                    type="number"
                    min={0}
                    required
                    value={formState.min_stock_limit}
                    onChange={(e) => setFormState((s) => ({ ...s, min_stock_limit: Number(e.target.value) }))}
                  />
                </label>
              </div>
              <label>
                Expiry Date
                <input
                  type="date"
                  required
                  value={formState.expiry_date}
                  onChange={(e) => setFormState((s) => ({ ...s, expiry_date: e.target.value }))}
                />
              </label>
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setModalMode(null)}>Cancel</button>
                <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Send Email Modal Form */}
      {emailModalOpen && (
        <div className="modal-backdrop" onClick={() => setEmailModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2>Send Alert Email</h2>
            <form className="modal-form" onSubmit={handleSendEmailSubmit}>
              <label>
                Recipient Email
                <input
                  type="email"
                  required
                  placeholder="admin@hospital.org"
                  value={emailForm.recipient}
                  onChange={(e) => setEmailForm((s) => ({ ...s, recipient: e.target.value }))}
                />
              </label>
              <label>
                Subject
                <input
                  required
                  value={emailForm.subject}
                  onChange={(e) => setEmailForm((s) => ({ ...s, subject: e.target.value }))}
                />
              </label>
              <label>
                Message
                <textarea
                  rows={4}
                  required
                  value={emailForm.message}
                  onChange={(e) => setEmailForm((s) => ({ ...s, message: e.target.value }))}
                />
              </label>
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setEmailModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" disabled={busy}>
                  {busy ? 'Sending…' : 'Send Email'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* On-Screen Alert Notification Card (matches uploaded reference) */}
      {toasts.length > 0 && (
        <div className="toast-stack" aria-live="polite">
          {toasts.map((t) => {
            const label =
              t.alert_type === 'low_stock'
                ? 'LOW STOCK ALERT'
                : t.alert_type === 'predicted_shortage'
                ? 'PREDICTED SHORTAGE'
                : 'EXPIRING SOON'
            const deficitMatch = String(t.message || '').match(/\(([^)]+)\)/)
            return (
              <div key={t.id} className={`alert-toast-card ${t.severity === 'warning' ? 'warn' : ''}`}>
                <div className="alert-toast-top">
                  <span className="alert-toast-type">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    {label}
                  </span>
                  <div className="alert-toast-right">
                    <span className="alert-sev-pill">{t.severity || 'critical'}</span>
                    <button
                      type="button"
                      className="alert-toast-close"
                      aria-label="Dismiss alert"
                      onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                    >
                      ×
                    </button>
                  </div>
                </div>
                <div className="alert-toast-title">{t.title || `${t.medicine_id} alert`}</div>
                <div className="alert-toast-body">{String(t.message || '').replace(/\s*\([^)]*\)$/, '')}</div>
                <div className="alert-toast-meta">
                  <span>Just now · Inventory monitoring</span>
                  {deficitMatch && <span className="alert-toast-deficit">{deficitMatch[1]}</span>}
                </div>
                <Link
                  href="/app/alerts"
                  className="alert-toast-cta"
                  onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                >
                  View alert details
                </Link>
              </div>
            )
          })}
        </div>
      )}

      <footer className="site-footer">
        <span>MedGrid · Smart Medicine Inventory Management</span>
      </footer>
    </div>
  )
}
