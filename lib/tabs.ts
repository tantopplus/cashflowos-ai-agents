// The permission map — one key per tab. Safe to import anywhere (no secrets).
// Each person gets {view, edit} per key; the owner always has everything.

export type TabKey =
  | 'dashboard' | 'cash-in' | 'cash-out' | 'leads' | 'customers'
  | 'content' | 'tasks' | 'approvals' | 'employees' | 'vault'

export type Perm = { view: boolean; edit: boolean }
export type Perms = Partial<Record<TabKey, Perm>>

export type TabDef = {
  key: TabKey
  href: string
  label: string
  group: 'Overview' | 'Money' | 'Pipeline' | 'Work' | 'Robot'
  icon: IconName
  // What "Can change" unlocks on this tab, shown in the Admin tab so it's honest.
  editMeans: string
}

export type IconName =
  | 'home' | 'chart' | 'arrowIn' | 'arrowOut' | 'magnet' | 'users' | 'megaphone'
  | 'check' | 'hand' | 'bot' | 'vault' | 'shield' | 'user' | 'logout' | 'sparkle' | 'send'

export const TAB_DEFS: TabDef[] = [
  // Home ('/') is open to every signed-in person; this key controls whether the
  // funnel + money numbers show on it.
  { key: 'dashboard', href: '/', label: 'Dashboard numbers', group: 'Overview', icon: 'chart', editMeans: 'Nothing to change here yet — view only.' },
  { key: 'cash-in', href: '/cash-in', label: 'Cash In', group: 'Money', icon: 'arrowIn', editMeans: 'Reserved for future editing.' },
  { key: 'cash-out', href: '/cash-out', label: 'Cash Out', group: 'Money', icon: 'arrowOut', editMeans: 'Reserved for future editing.' },
  { key: 'leads', href: '/leads', label: 'Leads', group: 'Pipeline', icon: 'magnet', editMeans: 'Reserved for future editing.' },
  { key: 'customers', href: '/customers', label: 'Customers', group: 'Pipeline', icon: 'users', editMeans: 'Reserved for future editing.' },
  { key: 'content', href: '/content', label: 'Content', group: 'Work', icon: 'megaphone', editMeans: 'Reserved for future editing.' },
  { key: 'tasks', href: '/tasks', label: 'Tasks', group: 'Work', icon: 'check', editMeans: 'Reserved for future editing.' },
  { key: 'approvals', href: '/approvals', label: 'Approvals', group: 'Robot', icon: 'hand', editMeans: 'Can tap Approve / Reject on money decisions.' },
  { key: 'employees', href: '/employees', label: 'AI Employees', group: 'Robot', icon: 'bot', editMeans: 'Nothing to change here yet — view only.' },
  { key: 'vault', href: '/vault', label: 'Vault', group: 'Robot', icon: 'vault', editMeans: 'Reserved for future editing.' },
]

export const TAB_KEYS = TAB_DEFS.map(t => t.key)

// Which records categories each tab reveals — used to filter what the
// "Ask anything" AI is allowed to read for a given person.
export const TAB_CATEGORIES: Record<TabKey, string[]> = {
  'dashboard': [],
  'cash-in': ['cash_in'],
  'cash-out': ['cash_out'],
  'leads': ['lead'],
  'customers': ['customer'],
  'content': ['content'],
  'tasks': ['task'],
  'approvals': [],
  'employees': [],
  'vault': ['doc'],
}

// Clean whatever came from the database / a form into a well-formed Perms.
// "Can change" always implies "Can see".
export function normalizePerms(raw: unknown): Perms {
  const out: Perms = {}
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>
  for (const k of TAB_KEYS) {
    const p = src[k]
    const edit = !!p?.edit
    const view = edit || !!p?.view
    if (view) out[k] = { view, edit }
  }
  return out
}
