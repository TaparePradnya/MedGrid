import type { NextRequest } from 'next/server'

function getUpstream(): string {
  const env = process.env
  const publicKey = 'NEXT_PUBLIC_API_URL'
  const raw = (env.API_URL || env[publicKey] || 'http://localhost:8000').trim().replace(/\/$/, '')
  if (/^https?:\/\//i.test(raw)) return raw
  if (!raw.includes('.') && !raw.includes(':') && env.RENDER) return `https://${raw}.onrender.com`
  return `https://${raw}`
}

async function proxy(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params
  const url = `${getUpstream()}/api/${path.join('/')}${req.nextUrl.search}`
  const headers: Record<string, string> = {}
  const authHeader = req.headers.get('authorization')
  const contentType = req.headers.get('content-type')
  if (authHeader) headers.Authorization = authHeader
  if (contentType) headers['Content-Type'] = contentType

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  try {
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
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : 'Upstream API unreachable' },
      { status: 502 }
    )
  }
}

export const GET = proxy
export const POST = proxy
export const PUT = proxy
export const DELETE = proxy
