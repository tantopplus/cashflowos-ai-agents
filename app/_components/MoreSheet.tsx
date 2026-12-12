'use client'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import Icon from './Icon'
import { doSignOut, type NavTab } from './Nav'

// The slide-up "More" sheet for phones: every tab not on the bottom bar,
// plus Admin (owner), Password and Sign out.
export default function MoreSheet({ tabs, open, onClose }: { tabs: NavTab[]; open: boolean; onClose: () => void }) {
  const pathname = usePathname()
  const qs = useSearchParams()
  const path = pathname === '/dealers' ? `/dealers?tab=${qs.get('tab') || 'perf'}` : pathname
  if (!open) return null
  return (
    <div className="ms-backdrop" onClick={onClose} role="presentation">
      <div className="ms-panel" role="dialog" aria-modal="true" aria-label="More sections" onClick={e => e.stopPropagation()}>
        <div className="ms-handle" aria-hidden="true" />
        <p className="ms-title">All sections</p>
        <div className="ms-grid">
          {tabs.map(t => (
            <Link key={t.href} href={t.href} className={path === t.href ? 'active' : ''} onClick={onClose}>
              <span className="ms-ico"><Icon name={t.icon} size={22} /></span>
              <span>{t.label}</span>
            </Link>
          ))}
        </div>
        <div className="ms-actions">
          <button type="button" className="ms-close" onClick={doSignOut}>Sign out</button>
          <button type="button" className="ms-close" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}
