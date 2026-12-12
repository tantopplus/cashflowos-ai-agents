import './globals.css'
import { Suspense } from 'react'
import type { Metadata, Viewport } from 'next'
import Nav, { type NavTab } from './_components/Nav'
import BottomNav from './_components/BottomNav'
import ConnStatus from './_components/ConnStatus'
import { getPendingCount } from '@/lib/records'
import { getCurrentUser, can } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { TAB_DEFS } from '@/lib/tabs'

export const metadata: Metadata = {
  title: 'TAN-AI Office',
  description: 'Your AI back office — one place for the whole business.',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'TAN-AI Office', statusBarStyle: 'default' },
}

// theme-color drives the phone status-bar tint when installed to the home screen.
export const viewport: Viewport = {
  themeColor: '#F5F7FB',
  width: 'device-width',
  initialScale: 1,
}

async function signupCount(): Promise<number> {
  const { count } = await supabase.from('app_users').select('id', { count: 'exact', head: true }).eq('status', 'pending')
  return count ?? 0
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const me = await getCurrentUser()

  // Signed out (sign in / sign up / setup screens): no sidebar, no numbers.
  if (!me || me.must_change_password) {
    return (
      <html lang="en">
        <body>{children}</body>
      </html>
    )
  }

  const isOwner = me.role === 'owner'
  const isDealerAdmin = can(me, 'perf', 'edit')
  const tabs: NavTab[] = TAB_DEFS
    .filter(t => t.key !== 'dashboard' && can(me, t.key, 'view'))
    .map(t => ({ href: t.href, label: t.label, icon: t.icon, group: t.group }))
  const [pending, signups] = await Promise.all([
    can(me, 'approvals', 'view') ? getPendingCount() : Promise.resolve(0),
    isOwner ? signupCount() : Promise.resolve(0),
  ])

  return (
    <html lang="en">
      <body>
        <div className="app">
          {/* Desktop sidebar — hidden on phones (BottomNav takes over ≤768px). */}
          <aside className="side">
            <div className="brand"><img className="logo" src="/icons/logo.png" alt="" aria-hidden="true" /> TAN-AI Office</div>
            <Suspense fallback={null}>
              <Nav tabs={tabs} pendingCount={pending} signupCount={signups} isOwner={isOwner} isDealerAdmin={isDealerAdmin} name={me.display_name} username={me.username} />
            </Suspense>
          </aside>
          <main className="main">{isOwner ? <ConnStatus /> : null}{children}</main>
        </div>
        {/* Phone bottom bar — hidden on desktop. */}
        <Suspense fallback={null}>
          <BottomNav tabs={tabs} isOwner={isOwner} isDealerAdmin={isDealerAdmin} pendingCount={pending} />
        </Suspense>
      </body>
    </html>
  )
}
