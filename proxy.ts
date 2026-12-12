import { NextResponse, type NextRequest } from 'next/server'

// 🔒 The front gate. In Next 16 this file is called `proxy.ts`.
//
// It only does the cheap check: no session cookie → go to /login. The REAL checks
// (is the cookie genuine, is this person active, may they open this tab) happen on
// the server in every page and action via lib/auth.ts.
export function proxy(req: NextRequest) {
  if (req.cookies.get('tai_session')?.value) return NextResponse.next()
  const url = req.nextUrl.clone()
  url.pathname = '/login'
  url.search = ''
  return NextResponse.redirect(url)
}

// Reachable WITHOUT signing in:
//   • /login, /signup, /setup   — you can't sign in through a locked sign-in page
//   • /api/telegram             — Telegram's webhook (has its own secret-header guard)
//   • /api/cron-daily           — the daily cron (has its own fail-closed Bearer guard)
//   • manifest + icons + /_next — what Add-to-Home-Screen and page rendering need
export const config = {
  matcher: [
    '/((?!login|signup|setup|api/telegram|api/cron-daily|manifest\\.webmanifest|manifest\\.json|icons|icon\\.png|apple-icon\\.png|_next|favicon\\.ico).*)',
  ],
}
