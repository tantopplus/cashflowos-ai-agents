'use client'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { useState } from 'react'
import Icon from './Icon'
import MoreSheet from './MoreSheet'
import type { NavTab } from './Nav'

// The phone bottom bar (≤768px): Home + up to 3 of this person's tabs + More.
// Everything else (incl. Admin, password, sign out) lives in the More sheet.
export default function BottomNav({ tabs, isOwner, isDealerAdmin, pendingCount }: { tabs: NavTab[]; isOwner: boolean; isDealerAdmin: boolean; pendingCount: number }) {
  const qs = useSearchParams()
  const pathname = usePathname()
  const path = pathname === '/dealers' ? `/dealers?tab=${qs.get('tab') || 'perf'}` : pathname
  const [open, setOpen] = useState(false)
  const preferred = ['/dealers?tab=ov', '/dealers?tab=trend', '/dealers?tab=prof', '/approvals', '/cash-in', '/tasks', '/leads']
  const primary = preferred.map(h => tabs.find(t => t.href === h)).filter(Boolean).slice(0, 3) as NavTab[]
  const rest: NavTab[] = [
    ...tabs.filter(t => !primary.includes(t)),
    ...(isDealerAdmin ? [{ href: '/dealers?tab=admin', label: 'Dealer Admin', icon: 'vault', group: 'Admin' } as NavTab] : []),
    ...(isOwner ? [{ href: '/knowledge', label: 'Knowledge', icon: 'book', group: 'Owner' } as NavTab] : []),
    ...(isOwner ? [{ href: '/admin', label: 'Users', icon: 'shield', group: 'Owner' } as NavTab] : []),
    { href: '/account', label: 'Password', icon: 'user', group: 'You' },
  ]
  const moreActive = rest.some(t => t.href === path)

  return (
    <>
      <nav className="bottomnav">
        <Link href="/" className={path === '/' ? 'active' : ''} onClick={() => setOpen(false)}>
          <span className="ico"><Icon name="home" size={20} /></span>Home
        </Link>
        {primary.map(t => (
          <Link key={t.href} href={t.href} className={path === t.href ? 'active' : ''} onClick={() => setOpen(false)}>
            <span className="ico">
              <Icon name={t.icon} size={20} />
              {t.href === '/approvals' && pendingCount ? <i className="bn-dot">{pendingCount}</i> : null}
            </span>
            {t.label}
          </Link>
        ))}
        <button type="button" className={`bn-more${moreActive ? ' active' : ''}`} onClick={() => setOpen(v => !v)}
          aria-haspopup="dialog" aria-expanded={open}>
          <span className="ico" aria-hidden="true">⋯</span>More
        </button>
      </nav>
      <MoreSheet tabs={rest} open={open} onClose={() => setOpen(false)} />
    </>
  )
}
