'use client'
import { createClient, SupabaseClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''

export const supabaseClient: SupabaseClient | null =
  url && key ? createClient(url, key) : null

export const auth = supabaseClient ? supabaseClient.auth : null

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'

export async function api<T = any>(
  path: string,
  options?: { method?: string; body?: unknown }
): Promise<T> {
  const method = options?.method || (options?.body !== undefined ? 'POST' : 'GET')
  const headers: Record<string, string> = {}
  const persona = sessionStorage.getItem('medgrid-persona')
  const token = auth ? (await auth.getSession()).data.session?.access_token : persona && 'demo-' + persona
  if (token) headers.Authorization = 'Bearer ' + token
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  const res = await fetch(`${API_BASE}/api/${path}`, {
    method,
    cache: 'no-store',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
  if (res.status === 401 && location.pathname !== '/login') location.assign('/login')
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`)
  }
  return data as T
}
