import { supabase } from '@/lib/supabase'
import { requireOwner } from '@/lib/auth'
import { normalizePerms } from '@/lib/tabs'
import UserCard, { type AdminUser } from './UserCard'

export const dynamic = 'force-dynamic'

export default async function Admin() {
  const me = await requireOwner()
  const { data } = await supabase
    .from('app_users')
    .select('id, username, display_name, status, perms, created_at, last_login_at')
    .eq('role', 'member')
    .order('created_at', { ascending: false })
  const users: AdminUser[] = (data ?? []).map(u => ({ ...u, perms: normalizePerms(u.perms) }))

  const groups: { title: string; hint: string; list: AdminUser[] }[] = [
    { title: 'Waiting for your approval', hint: 'New sign-ups. Approve, then tick their tabs.', list: users.filter(u => u.status === 'pending') },
    { title: 'Team', hint: 'Active people and what they can use.', list: users.filter(u => u.status === 'active') },
    { title: 'Switched off', hint: "Can't sign in until you switch them back on.", list: users.filter(u => u.status === 'disabled') },
    { title: 'Rejected sign-ups', hint: '', list: users.filter(u => u.status === 'rejected') },
  ]

  return (
    <>
      <h1 className="ph">Admin</h1>
      <p className="cap">
        Approve sign-ups, choose what each person can see and change, reset passwords.
        You ({me.display_name}) are the owner and always have everything.
      </p>

      <div className="banner info">
        Share this link so people can sign up: <code>/signup</code> on your app address.
        You&apos;ll get a Telegram message for each new sign-up. <b>Can change</b> today only unlocks
        Approve / Reject on the Approvals tab — the other tabs are read-only for everyone for now.
      </div>

      {users.length === 0 ? (
        <div className="empty">No one has signed up yet. Send your team the sign-up link.</div>
      ) : (
        groups.filter(g => g.list.length).map(g => (
          <section key={g.title} className="admin-group">
            <p className="rowlabel">{g.title} · {g.list.length}</p>
            {g.hint ? <p className="admin-hint">{g.hint}</p> : null}
            {g.list.map(u => <UserCard key={u.id} user={u} />)}
          </section>
        ))
      )}
    </>
  )
}
