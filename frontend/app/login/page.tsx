'use client'
import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { auth, DEMO_PERSONAS, isDemoModeEnabled, setDemoPersona } from '../client'

export default function LoginPage() {
  const router = useRouter()
  const [persona, setPersona] = useState<string>('network')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const demoAllowed = isDemoModeEnabled()

  function handleDemoSignIn(selectedPersona = persona) {
    setError('')
    setDemoPersona(selectedPersona)
    router.push('/app')
  }

  async function handleAccountSignIn(e: React.FormEvent) {
    e.preventDefault()
    if (!auth) {
      setError('Supabase Auth is not configured in this environment. Use "Sign in Demo" below to access the workspace.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const { error: signInErr } = await auth.signInWithPassword({ email: email.trim(), password })
      if (signInErr) {
        setError(signInErr.message)
        return
      }
      router.push('/app')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="landing">
      <header>
        <Link className="brand" href="/">
          <span className="brand-mark">✚</span>
          <span>MedGrid</span>
        </Link>
        <nav aria-label="Primary">
          <Link href="/">Overview</Link>
          <Link href="/app">Workspace ↗</Link>
        </nav>
      </header>

      <section className="login-wrap">
        <div className="glass-card login-card">
          <small>FACILITY &amp; NETWORK ACCESS</small>
          <h1>Sign in to MedGrid</h1>
          <p className="login-sub">
            Access real-time multi-facility inventory, LightGBM demand forecasts, procurement planning, and smart redistribution proposals.
          </p>

          {error && (
            <div role="alert" className="notice" style={{ marginBottom: 16 }}>
              <span>{error}</span>
            </div>
          )}

          {demoAllowed && (
            <div className="demo-box">
              <div className="demo-box-head">
                <div>
                  <small>EVALUATOR SANDBOX ACCESS</small>
                  <h2>Instant Demo Access</h2>
                </div>
                <span className="pill pill-ok">No account needed</span>
              </div>
              <p className="kpi-meta" style={{ margin: '4px 0 12px' }}>
                Select a role to evaluate network-wide redistribution or facility-scoped access control.
              </p>
              <label style={{ marginBottom: 12 }}>
                Demo Role / Facility Persona
                <select value={persona} onChange={(e) => setPersona(e.target.value)}>
                  {DEMO_PERSONAS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="demo-signin-btn"
                onClick={() => handleDemoSignIn(persona)}
              >
                Sign in Demo
              </button>
            </div>
          )}

          <div className="login-divider">
            <span>or sign in with organization credentials</span>
          </div>

          <form className="modal-form" onSubmit={handleAccountSignIn}>
            <label>
              Work Email
              <input
                type="email"
                required
                autoComplete="email"
                placeholder="pharmacist@hospital.org"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label>
              Password
              <input
                type="password"
                required
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button type="submit" className="btn-secondary" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in with Email'}
            </button>
            {!auth && (
              <p className="kpi-meta" style={{ margin: 0, textAlign: 'center' }}>
                Supabase Auth is not configured locally — use <strong>Sign in Demo</strong> above for full access.
              </p>
            )}
          </form>
        </div>
      </section>

      <footer className="site-footer">
        <span>MedGrid · Smart Medicine Inventory Management</span>
      </footer>
    </main>
  )
}
