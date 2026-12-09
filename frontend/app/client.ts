'use client'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''

export const supabaseClient: SupabaseClient | null =
  url && key ? createClient(url, key) : null

export const auth = supabaseClient ? supabaseClient.auth : null

const BAKED_API_URL = process.env.NEXT_PUBLIC_API_URL || ''
const PERSONA_KEY = 'medgrid-persona'

export const DEMO_PERSONAS = [
  { id: 'network', label: 'Network Administrator (All Facilities)' },
  { id: 'F001', label: 'Facility F001 (Scoped Manager)' },
  { id: 'F002', label: 'Facility F002 (Scoped Manager)' },
  { id: 'F003', label: 'Facility F003 (Scoped Manager)' },
  { id: 'F004', label: 'Facility F004 (Scoped Manager)' },
  { id: 'F005', label: 'Facility F005 (Scoped Manager)' },
] as const

export function isDemoModeEnabled(): boolean {
  return process.env.NEXT_PUBLIC_MEDGRID_DEMO !== '0'
}

export function getDemoPersona(): string | null {
  if (typeof window === 'undefined') return null
  return window.sessionStorage.getItem(PERSONA_KEY)
}

export function setDemoPersona(persona: string): void {
  if (typeof window === 'undefined') return
  window.sessionStorage.setItem(PERSONA_KEY, persona)
}

export async function clearSession(): Promise<void> {
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem(PERSONA_KEY)
  }
  if (auth) {
    await auth.signOut().catch(() => undefined)
  }
}

export async function getActiveSessionInfo(): Promise<{
  authenticated: boolean
  mode: 'supabase' | 'demo' | null
  persona: string | null
  email: string | null
}> {
  if (auth) {
    const { data } = await auth.getSession()
    if (data.session?.access_token) {
      const meta = data.session.user?.app_metadata || {}
      const label = meta.network_admin === true ? 'network' : (meta.facility_id || 'user')
      return {
        authenticated: true,
        mode: 'supabase',
        persona: String(label),
        email: data.session.user?.email || null,
      }
    }
  }
  const demo = isDemoModeEnabled() ? getDemoPersona() : null
  if (demo) {
    return {
      authenticated: true,
      mode: 'demo',
      persona: demo,
      email: null,
    }
  }
  return { authenticated: false, mode: null, persona: null, email: null }
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export async function api<T = any>(
  path: string,
  options?: { method?: string; body?: unknown }
): Promise<T> {
  const method = options?.method || (options?.body !== undefined ? 'POST' : 'GET')
  const headers: Record<string, string> = {}
  const supaToken = auth ? (await auth.getSession()).data.session?.access_token : undefined
  const persona = isDemoModeEnabled() ? getDemoPersona() : null
  const token = supaToken || (persona ? `demo-${persona}` : undefined)
  if (token) headers.Authorization = `Bearer ${token}`
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  const targetUrl = BAKED_API_URL
    ? `${BAKED_API_URL}/api/${path}`
    : typeof window !== 'undefined' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1'
      ? `/backend/${path}`
      : `http://localhost:8000/api/${path}`
  const res = await fetch(targetUrl, {
    method,
    cache: 'no-store',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status)
  }
  return data as T
}
