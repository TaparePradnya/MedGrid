'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Planning } from './planning'
import { api, ApiError, clearSession, getActiveSessionInfo, supabaseClient } from './client'
import { StockBarChart, DemandLineChart, ForecastDonutChart } from './charts'
import { AdjustStockModal, ConfirmModal, EmailModal, InventoryModal } from './modals'
import { RedistributionView } from './redistribution'

type Row = Record<string, any>

const PAGES = [
  { key: 'dashboard', label: 'Dashboard', href: '/app' },
  { key: 'inventory', label: 'Inventory', href: '/app/inventory' },
  { key: 'forecasting', label: 'Forecasting', href: '/app/forecasting' },
  { key: 'redistribution', label: 'Redistribution', href: '/app/redistribution' },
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

  }
  if (k === 'dashboard')
    return (
      <svg {...p} aria-hidden="true">
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    )
  if (k === 'inventory')
    return (
      <svg {...p} aria-hidden="true">
        <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
        <path d="m3.3 7 8.7 5 8.7-5M12 22V12" />
      </svg>
    )
  if (k === 'forecasting')
    return (
      <svg {...p} aria-hidden="true">
        <path d="M3 17l6-6 4 4 8-8" />
        <path d="M17 7h4v4" />
      </svg>
    )
  if (k === 'redistribution')
    return (
      <svg {...p} aria-hidden="true">
        <path d="M7 16V4m0 0L3 8m4-4 4 4" />
        <path d="M17 8v12m0 0 4-4m-4 4-4-4" />
      </svg>
    )
  return (
    <svg {...p} aria-hidden="true">
      <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a2 2 0 0 0 3.4 0" />
    </svg>
  )
}

export default function Workspace({ feature }: { feature: string }) {
  const router = useRouter()
  const [authReady, setAuthReady] = useState(false)
  const [sessionLabel, setSessionLabel] = useState('')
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

  const [adjustTarget, setAdjustTarget] = useState<{ item: Row; type: 'receipt' | 'issue' } | null>(null)
  const [adjustQty, setAdjustQty] = useState(10)
  const [adjustReason, setAdjustReason] = useState('')
  const [confirmState, setConfirmState] = useState<{
    title: string
    message: string
    confirmLabel: string
    danger?: boolean
    action: () => Promise<void>
  } | null>(null)

  const [forecastFacility, setForecastFacility] = useState('F001')
  const [forecastMedicine, setForecastMedicine] = useState('M001')
  const [horizon, setHorizon] = useState(14)
  const [forecastData, setForecastData] = useState<Row | null>(null)

  const [transitDays, setTransitDays] = useState(1)
  const [redistData, setRedistData] = useState<Row | null>(null)

  const [alertsData, setAlertsData] = useState<{ items: Row[]; openCount: number; totalCount?: number } | null>(null)
  const [alertStatusFilter, setAlertStatusFilter] = useState('all')
  const [alertTypeFilter, setAlertTypeFilter] = useState('all')
  const [alertOffset, setAlertOffset] = useState(0)
  const [emailModalOpen, setEmailModalOpen] = useState(false)
  const [emailTargetAlert, setEmailTargetAlert] = useState<Row | null>(null)
  const [emailForm, setEmailForm] = useState({ recipient: '', subject: '', message: '' })

  useEffect(() => {
    let active = true
    void getActiveSessionInfo().then((info) => {
      if (!active) return
      if (!info.authenticated) {
        router.replace('/login')
        return
      }
      setSessionLabel(
        info.mode === 'demo'
          ? info.persona === 'network'
            ? 'Demo · Network Admin'
            : `Demo · ${info.persona}`
          : info.email || (info.persona === 'network' ? 'Network Admin' : `Facility ${info.persona}`)
      )
      setAuthReady(true)
    })
    return () => {
      active = false
    }
  }, [router])

  const pushToasts = useCallback((alerts: Row[]) => {
    if (!alerts?.length) return
    const fresh = alerts.filter((a) => !seenAlertIds.current.has(a.id))
    if (!fresh.length) return
    fresh.forEach((a) => { seenAlertIds.current.add(a.id) })
    setToasts((prev) => [...fresh, ...prev].slice(0, 3))
  }, [])

  const loadAlertsBadge = useCallback(async () => {
    if (!authReady) return
    try {
      const res = await api<{ items: Row[]; openCount: number }>('alerts?status=open')
      setOpenAlertCount(res.openCount || 0)
      if (seenAlertIds.current.size === 0) {
        res.items.forEach((a) => { seenAlertIds.current.add(a.id) })
        if (res.items.length > 0) {
          setToasts([res.items[0]])
        }
      } else {
        pushToasts(res.items)
      }
    } catch {
      // Ignore poll error
    }
  }, [authReady, pushToasts])

  const loadPage = useCallback(async () => {
    if (!authReady) return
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
        if (res.facility_id && res.facility_id !== forecastFacility) setForecastFacility(res.facility_id)
        setForecastData(res)
      } else if (feature === 'redistribution') {
        const res = await api(`redistribution?transit_days=${encodeURIComponent(String(transitDays))}`)
        setRedistData(res)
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
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await clearSession()
        router.replace('/login')
        return
      }
      setError(err instanceof Error ? err.message : 'Failed to load data')
    } finally {
      setLoading(false)
    }
  }, [
    authReady,
    feature,
    facility,
    search,
    statusFilter,
    invOffset,
    forecastFacility,
    forecastMedicine,
    horizon,
    transitDays,
    alertStatusFilter,
    alertTypeFilter,
    alertOffset,
    router,
  ])

  useEffect(() => {
    if (!authReady) return
    setLoading(true)
    void loadPage()
    void loadAlertsBadge()
  }, [authReady, loadPage, loadAlertsBadge])

  useEffect(() => {
    if (!authReady) return
    if (supabaseClient) {
      let refreshTimer: ReturnType<typeof setTimeout> | undefined
      const refresh = () => {
        if (refreshTimer) return
        refreshTimer = setTimeout(() => {
          refreshTimer = undefined
          void loadPage()
        }, 500)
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
  }, [authReady, loadPage, loadAlertsBadge, pushToasts])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNavOpen(false)
        setModalMode(null)
        setAdjustTarget(null)
        setConfirmState(null)
        setEmailModalOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  async function handleSignOut() {
    await clearSession()
    router.push('/login')
  }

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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  function openAdjustModal(item: Row, type: 'receipt' | 'issue') {
    setAdjustTarget({ item, type })
    setAdjustQty(10)
    setAdjustReason(type === 'receipt' ? 'Supplier replenishment' : 'Ward dispensation')
  }

  async function handleAdjustSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!adjustTarget || adjustQty <= 0) return
    setBusy(true)
    setError('')
    try {
      const res = await api(`inventory/${adjustTarget.item.id}/adjust`, {
        method: 'POST',
        body: {
          type: adjustTarget.type,
          quantity: adjustQty,
          reason: adjustReason.trim() || `Manual ${adjustTarget.type}`,
        },
      })
      if (res.newAlerts?.length) pushToasts(res.newAlerts)
      setAdjustTarget(null)
      await Promise.all([loadPage(), loadAlertsBadge()])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  function requestDeleteItem(item: Row) {
    setConfirmState({
      title: 'Delete Inventory Batch',
      message: `Are you sure you want to delete ${item.medicine_name} (${item.lot_number}) at ${item.facility_id}?`,
      confirmLabel: 'Delete Batch',
      danger: true,
      action: async () => {
        await api(`inventory/${item.id}`, { method: 'DELETE' })
        await Promise.all([loadPage(), loadAlertsBadge()])
      },
    })
  }

  function requestExecuteTransfer(proposal: Row) {
    setConfirmState({
      title: 'Approve & Execute Simulated Transfer',
      message: `Transfer ${proposal.recommended_qty} ${proposal.unit} of ${proposal.medicine_name} (Lot ${proposal.lot_number}) from ${proposal.from_facility} to ${proposal.to_facility}?`,
      confirmLabel: `Transfer ${proposal.recommended_qty} ${proposal.unit}`,
      action: async () => {
        const res = await api('redistribution/execute', {
          method: 'POST',
          body: {
            from_facility: proposal.from_facility,
            to_facility: proposal.to_facility,
            medicine_id: proposal.medicine_id,
            lot_number: proposal.lot_number,
            quantity: proposal.recommended_qty,
          },
        })
        if (res.newAlerts?.length) pushToasts(res.newAlerts)
        setStatusNotice(
          `Simulated transfer completed: ${proposal.recommended_qty} ${proposal.unit} of ${proposal.medicine_name} moved from ${proposal.from_facility} to ${proposal.to_facility}.`
        )
        await Promise.all([loadPage(), loadAlertsBadge()])
      },
    })
  }

  async function handleConfirmAction() {
    if (!confirmState) return
    setBusy(true)
    setError('')
    try {
      await confirmState.action()
      setConfirmState(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setConfirmState(null)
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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleAcknowledge(id: string) {
    setBusy(true)
    try {
      await api(`alerts/${id}/acknowledge`, { method: 'POST', body: {} })
      await Promise.all([loadPage(), loadAlertsBadge()])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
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
        setStatusNotice(
          `Email ${res.mailResult?.status || 'skipped'}: ${res.mailResult?.reason || 'Configure BREVO_API_KEY on server to deliver live emails.'}`
        )
      }
      await loadPage()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleTriggerLiveDelivery() {
    setBusy(true)
    setStatusNotice('')
    setError('')
    try {
      const res = await api('alerts/deliver', { method: 'POST', body: {} })
      if (res.mailResult?.sent) {
        setStatusNotice(
          `Live email delivered (${res.openCount ?? 0} open alerts; marked ${res.deliveredCount ?? 0} pending alerts as sent).`
        )
      } else {
        setStatusNotice(
          `Live delivery ${res.mailResult?.status || 'skipped'}: ${res.mailResult?.reason || 'Configure BREVO_API_KEY on server to deliver live emails.'}`
        )
      }
      await Promise.all([loadPage(), loadAlertsBadge()])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const pageTitle = PAGES.find((p) => p.key === feature)?.label || 'Dashboard'

  if (!authReady) {
    return (
      <div className="shell" style={{ display: 'grid', placeItems: 'center', minHeight: '100vh' }}>
        <p role="status">Verifying session…</p>
      </div>
    )
  }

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
            <span className="badge" title="Active session role">
              ● {sessionLabel}
            </span>
            <button type="button" className="icon-pill-btn" onClick={() => openEmailModal()}>
              ✉ Email
            </button>
            <Link href="/app/alerts" className="bell-btn" aria-label="View alerts">
              <NavIcon k="alerts" />
              {openAlertCount > 0 && <span className="nav-badge">{openAlertCount}</span>}
            </Link>
            <button type="button" className="icon-pill-btn" onClick={() => void handleSignOut()}>
              Sign out
            </button>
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
                <span className="kpi-meta">Total usable dispensing units</span>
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
                <span className="kpi-meta">
                  {dashboardData.redistributionSummary?.totalProposals || 0} redistribution proposals ready
                </span>
              </div>
            </div>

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

              <div className="glass-card bento-12">
                <div className="chart-head">
                  <div>
                    <small>SMART REDISTRIBUTION &amp; AI DECISION INTELLIGENCE</small>
                    <h3>Top Inter-Facility Transfer Recommendations</h3>
                  </div>
                  <Link href="/app/redistribution" className="btn-secondary" style={{ padding: '6px 12px', borderRadius: 999, fontSize: 12 }}>
                    Open Redistribution Planner →
                  </Link>
                </div>
                {(dashboardData.redistributionProposals || []).length > 0 ? (
                  <div className="med-pill-list">
                    {dashboardData.redistributionProposals.slice(0, 3).map((p: Row) => (
                      <div key={p.id} className="med-pill-row">
                        <div style={{ minWidth: 0 }}>
                          <strong>
                            {p.medicine_name} ({p.medicine_id}) · {p.from_facility} → {p.to_facility}
                          </strong>
                          <div className="kpi-meta">{p.rationale}</div>
                        </div>
                        <span className={`pill ${p.priority === 'critical' ? 'pill-crit' : 'pill-ok'}`}>
                          Move {p.recommended_qty} {p.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="kpi-meta">No urgent inter-facility transfers required right now.</p>
                )}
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
                          <button type="button" disabled={busy} onClick={() => openAdjustModal(r, 'receipt')}>+ Stock</button>
                          <button type="button" disabled={busy} onClick={() => openAdjustModal(r, 'issue')}>- Issue</button>
                          <button type="button" disabled={busy} onClick={() => openEditModal(r)}>Edit</button>
                          <button type="button" className="btn-danger" disabled={busy} onClick={() => requestDeleteItem(r)}>Delete</button>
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

        {/* 3. FORECASTING & PROCUREMENT PLANNING */}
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

            <div className="kpi-grid">
              <div className="kpi-tile">
                <small>Current Available Stock</small>
                <h2>{Number(forecastData.current_stock || 0).toLocaleString()}</h2>
              </div>
              <div className="kpi-tile">
                <small>ML Model</small>
                <h2 style={{ fontSize: 20 }}>{forecastData.model_version}</h2>
                <span className="kpi-meta">
                  {forecastData.quality?.fallback ? 'Fallback active' : 'LightGBM active'}
                </span>
              </div>
              <div className="kpi-tile">
                <small>Backtest MAE ({horizon}d)</small>
                <h2>
                  {forecastData.quality?.backtest?.horizons?.[String(horizon)]?.mae ?? '—'}
                </h2>
                <span className="kpi-meta">
                  Baseline: {forecastData.quality?.backtest?.horizons?.[String(horizon)]?.baseline_mae ?? '—'}
                </span>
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

            <Planning
              series={forecastData.planning || []}
              preferredFacility={forecastFacility}
              preferredMedicine={forecastMedicine}
            />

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

        {/* 4. SMART REDISTRIBUTION & AI DECISION INTELLIGENCE */}
        {!loading && feature === 'redistribution' && redistData && (
          <RedistributionView
            data={redistData}
            transitDays={transitDays}
            onTransitChange={setTransitDays}
            onRefresh={() => void loadPage()}
            onProposeExecute={requestExecuteTransfer}
            busy={busy}
          />
        )}

        {/* 5. ALERTS & SEND EMAIL */}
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
                <button type="button" disabled={busy} onClick={() => void handleTriggerLiveDelivery()}>
                  {busy ? 'Delivering…' : 'Trigger Live Delivery'}
                </button>
                <button type="button" className="btn-secondary" onClick={() => openEmailModal()}>
                  ✉ Compose Email
                </button>
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => void handleRunMonitor()}>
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
                      <td>
                        {a.status}
                        <details>
                          <summary>History</summary>
                          <p>Detected · {new Date(a.created_at).toLocaleString()}</p>
                          {a.acknowledged_at && <p>Acknowledged · {new Date(a.acknowledged_at).toLocaleString()}</p>}
                          {a.resolved_at && <p>Recovered · {new Date(a.resolved_at).toLocaleString()}</p>}
                        </details>
                      </td>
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

      {modalMode && (
        <InventoryModal
          mode={modalMode}
          formState={formState}
          setFormState={setFormState}
          busy={busy}
          onClose={() => setModalMode(null)}
          onSubmit={handleSaveMedicine}
        />
      )}

      {adjustTarget && (
        <AdjustStockModal
          target={adjustTarget}
          qty={adjustQty}
          setQty={setAdjustQty}
          reason={adjustReason}
          setReason={setAdjustReason}
          busy={busy}
          onClose={() => setAdjustTarget(null)}
          onSubmit={handleAdjustSubmit}
        />
      )}

      {confirmState && (
        <ConfirmModal
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          danger={confirmState.danger}
          busy={busy}
          onClose={() => setConfirmState(null)}
          onConfirm={() => void handleConfirmAction()}
        />
      )}

      {emailModalOpen && (
        <EmailModal
          emailForm={emailForm}
          setEmailForm={setEmailForm}
          busy={busy}
          onClose={() => setEmailModalOpen(false)}
          onSubmit={handleSendEmailSubmit}
        />
      )}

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
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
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
