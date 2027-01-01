import { receive } from './events'

export default {
  fetch(request: Request, env: { DB: D1Database; APPS?: string; INBOX_HOST?: string }) {
    const url = new URL(request.url)
    if (
      !env.INBOX_HOST ||
      url.origin !== 'https://' + env.INBOX_HOST ||
      url.pathname !== '/notifications' ||
      url.search
    )
      return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })
    return receive(request, env)
  },
}
