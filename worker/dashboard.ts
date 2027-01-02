import { isDay, span } from '../shared/dates'
import { allowed, type Access } from './access'
import { readEvents } from './events'
import { configured, firstSale, foundApps, readSales, requested } from './sales'
import { readRates } from './rates'
import { readAnalytics } from './analytics'

interface Env extends Access {
  ASSETS: Fetcher
  DB: D1Database
  APPS?: string
  MODE?: string
  CURRENCIES?: string
  TAX?: string
}
function protect(response: Response) {
  const out = new Response(response.body, response)
  const headers = out.headers
  headers.set('Cache-Control', 'private, no-store, max-age=0')
  headers.set('CDN-Cache-Control', 'no-store')
  headers.set(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; manifest-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  )
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('X-Frame-Options', 'DENY')
  headers.set('X-Robots-Tag', 'noindex, nofollow')
  headers.set('Referrer-Policy', 'no-referrer')
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  return out
}
async function handle(request: Request, env: Env) {
  if (!(await allowed(request, env))) return new Response(null, { status: 403 })
  if (request.method !== 'GET') return new Response(null, { status: 405 })
  const { pathname, searchParams } = new URL(request.url)
  if (pathname === '/api/report' || pathname === '/api/events') {
    const display = {
      currencies: env.CURRENCIES ? JSON.parse(env.CURRENCIES) : ['USD', 'EUR', 'GBP'],
      tax: Number(env.TAX) || 0,
    }
    if (env.MODE === 'demo') return Response.json({ demo: true, ...display })
    if (env.MODE !== 'live') return new Response(null, { status: 503 })
    const apps = configured(env.APPS)
    const from = searchParams.get('from') || '',
      to = searchParams.get('to') || ''
    if (
      !isDay(from) ||
      !isDay(to) ||
      span(from, to) < 1 ||
      span(from, to) > (pathname === '/api/events' ? 184 : 31)
    )
      return new Response(null, { status: 400 })
    if (pathname === '/api/events')
      return Response.json(await readEvents(env.DB, from, to, apps ?? []))
    const [sales, analytics, rates, found, days, since] = await Promise.all([
      readSales(env.DB, from, to, apps),
      readAnalytics(env.DB, from, to, apps ?? []),
      readRates(env.DB),
      apps ?? foundApps(env.DB),
      requested(env.DB, apps),
      searchParams.has('since') ? firstSale(env.DB, apps) : undefined,
    ])
    // Keep an app that is known only through its purchases, so that totals still add up.
    const names = new Map(found.map(({ id, name }) => [id, name]))
    for (const { app } of sales.rows) if (!names.has(app)) names.set(app, app)
    return Response.json({
      apps: [...names].map(([id, name]) => ({ id, name })),
      sales: { ...sales, since, requested: days },
      analytics,
      rates,
      ...display,
    })
  }
  if (
    pathname !== '/' &&
    !/^\/(?:assets\/[\w.-]+|manifest\.webmanifest|notices\.txt|mark\.svg|icon-(?:192|512)\.png)$/.test(
      pathname,
    )
  )
    return new Response(null, { status: 404 })
  return env.ASSETS.fetch(new Request(request.url))
}
export default {
  async fetch(request: Request, env: Env) {
    try {
      return protect(await handle(request, env))
    } catch {
      return protect(new Response(null, { status: 503 }))
    }
  },
}
