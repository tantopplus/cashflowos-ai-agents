// The permission map — one key per tab. Safe to import anywhere (no secrets).
// Each person gets {view, edit} per key; the owner always has everything.

export type TabKey =
  | 'perf' | 'onevictory' | 'trend' | 'profiles'
  | 'dashboard' | 'cash-in' | 'cash-out' | 'leads' | 'customers'
  | 'content' | 'tasks' | 'approvals' | 'employees' | 'vault'

export type Perm = { view: boolean; edit: boolean }
export type Perms = Partial<Record<TabKey, Perm>>

export type TabDef = {
  key: TabKey
  href: string
  label: string
  group: 'Dealers' | 'Overview' | 'Money' | 'Pipeline' | 'Work' | 'Robot'
  icon: IconName
  // What "Can change" unlocks on this tab, shown in the Admin tab so it's honest.
  editMeans: string
}

export type IconName =
  | 'home' | 'chart' | 'arrowIn' | 'arrowOut' | 'magnet' | 'users' | 'megaphone'
  | 'check' | 'hand' | 'bot' | 'vault' | 'shield' | 'user' | 'logout' | 'sparkle' | 'send' | 'trophy' | 'trend' | 'idcard' | 'book'

export const TAB_DEFS: TabDef[] = [
  // ONE Victory dealer screens (data lives in the ONE Victory Supabase project).
  { key: 'perf', href: '/dealers?tab=perf', label: 'Performance', group: 'Dealers', icon: 'chart', editMeans: 'Dealer admin: upload performance files, edit targets, incentive rates, logo & features.' },
  { key: 'onevictory', href: '/dealers?tab=ov', label: 'ONE Victory', group: 'Dealers', icon: 'trophy', editMeans: 'Nothing to change here — view only.' },
  { key: 'trend', href: '/dealers?tab=trend', label: '12-Month Trend', group: 'Dealers', icon: 'trend', editMeans: 'Nothing to change here — view only.' },
  { key: 'profiles', href: '/dealers?tab=prof', label: 'Dealer Profiles', group: 'Dealers', icon: 'idcard', editMeans: 'Can see owner IC / BRN / TIN and upload the Dealer Profile file.' },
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
  'perf': [], 'onevictory': [], 'trend': [], 'profiles': [],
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

// ONE Victory dealer scope: which dealers a person sees. 'ALL', 'SS|name', 'SE|name' or 'CL|cluster'.
export const DEALER_TABS: TabKey[] = ['perf', 'onevictory', 'trend', 'profiles']
export function cleanScope(raw: unknown): string {
  const s = String(raw ?? '').trim()
  if (s === 'ALL' || s === '') return 'ALL'
  const m = s.match(/^(SS|SE|CL)\|(.{1,120})$/)
  return m ? `${m[1]}|${m[2].trim()}` : 'ALL'
}
