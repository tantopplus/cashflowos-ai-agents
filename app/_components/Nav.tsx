'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import Icon from './Icon'
import { signOut } from '@/app/auth-actions'
import type { IconName } from '@/lib/tabs'

// The desktop sidebar. It only receives the tabs this person may open (worked out
// on the server in layout.tsx), so nobody sees links they can't use.
export type NavTab = { href: string; label: string; icon: IconName; group: string }

export async function doSignOut() {
  await signOut()
  window.location.href = '/login'
}

export default function Nav({
  tabs, pendingCount, signupCount, isOwner, name, username,
}: {
  tabs: NavTab[]
  pendingCount: number
  signupCount: number
  isOwner: boolean
  name: string
  username: string
}) {
  const path = usePathname()
  const groups = Array.from(new Set(tabs.map(t => t.group)))
  const link = (href: string, label: string, icon: IconName, badge?: number) => (
    <Link key={href} href={href} className={path === href ? 'active' : ''}>
      <span className="nav-ico"><Icon name={icon} /></span>
      <span className="nav-text">{label}</span>
      {badge ? <span className="nav-badge" aria-label={`${badge} waiting`}>{badge}</span> : null}
    </Link>
  )

  return (
    <nav className="nav">
      <div className="nav-group">{link('/', 'Home', 'home')}</div>
      {groups.map(g => (
        <div className="nav-group" key={g}>
          <p className="nav-label">{g}</p>
          {tabs.filter(t => t.group === g).map(t => link(t.href, t.label, t.icon, t.href === '/approvals' ? pendingCount : 0))}
        </div>
      ))}
      {isOwner ? (
        <div className="nav-group">
          <p className="nav-label">Owner</p>
          {link('/admin', 'Admin', 'shield', signupCount)}
        </div>
      ) : null}

      <div className="nav-user">
        <Link href="/account" className="nav-me" title="Change password">
          <span className="uavatar sm" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
          <span className="nav-me-text">
            <b>{name}</b>
            <small>@{username}{isOwner ? ' · owner' : ''}</small>
          </span>
        </Link>
        <button type="button" className="nav-out" onClick={doSignOut} title="Sign out" aria-label="Sign out">
          <Icon name="logout" />
        </button>
      </div>
    </nav>
  )
}
