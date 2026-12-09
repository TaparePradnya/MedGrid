import type { NextRequest } from 'next/server'

const UPSTREAM = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000').replace(/\/$/, '')

async function proxy(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params
  const url = `${UPSTREAM}/api/${path.join('/')}${req.nextUrl.search}`
  const headers: Record<string, string> = {}
  const authHeader = req.headers.get('authorization')
  const contentType = req.headers.get('content-type')
  if (authHeader) headers.Authorization = authHeader
  if (contentType) headers['Content-Type'] = contentType

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  const upstreamRes = await fetch(url, {
    method: req.method,
    headers,
    body: hasBody ? await req.text() : undefined,
    cache: 'no-store',
  })

  return new Response(await upstreamRes.text(), {
    status: upstreamRes.status,
    headers: {
      'Content-Type': upstreamRes.headers.get('content-type') || 'application/json',
    },
  })
}

export const GET = proxy
export const POST = proxy
export const PUT = proxy
export const DELETE = proxy
