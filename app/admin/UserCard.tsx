'use client'
import { useState, useTransition } from 'react'
import { TAB_DEFS, type Perms, type TabKey } from '@/lib/tabs'
import { approveUser, rejectUser, savePerms, setDisabled, resetPassword, deleteUser } from './actions'

export type AdminUser = {
  id: number
  username: string
  display_name: string
  status: 'pending' | 'active' | 'disabled' | 'rejected'
  perms: Perms
  scope: string
  created_at: string
  last_login_at: string | null
}

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', dateStyle: 'medium', timeStyle: 'short' }) : 'never'

export type ScopeOpt = [value: string, label: string]

export default function UserCard({ user, scopes }: { user: AdminUser; scopes: ScopeOpt[] }) {
  const [perms, setPerms] = useState<Perms>(user.perms)
  const [scope, setScope] = useState(user.scope || 'ALL')
  const [dirty, setDirty] = useState(false)
  const [msg, setMsg] = useState('')
  const [temp, setTemp] = useState('')
  const [pending, start] = useTransition()

  const run = (fn: () => Promise<{ ok: boolean; message: string; temp?: string }>) =>
    start(async () => {
      try {
        const r = await fn()
        setMsg(r.message)
        if (r.temp) setTemp(r.temp)
        if (r.ok) setDirty(false)
      } catch {
        setMsg('Something went wrong — refresh and try again.')
      }
    })

  const toggle = (k: TabKey, level: 'view' | 'edit') => {
    setPerms(p => {
      const cur = p[k] || { view: false, edit: false }
      let next = { ...cur, [level]: !cur[level] }
      if (level === 'edit' && next.edit) next.view = true // change implies see
      if (level === 'view' && !next.view) next = { view: false, edit: false } // can't change what you can't see
      return { ...p, [k]: next }
    })
    setDirty(true)
  }
  const setAll = (view: boolean) => {
    setPerms(Object.fromEntries(TAB_DEFS.map(t => [t.key, { view, edit: false }])) as Perms)
    setDirty(true)
  }

  const isPending = user.status === 'pending'
  const isActiveish = user.status === 'active' || user.status === 'disabled'

  return (
    <div className={`ucard ${user.status}`}>
      <div className="ucard-head">
        <div className="uavatar" aria-hidden="true">{user.display_name.slice(0, 1).toUpperCase()}</div>
        <div className="uwho">
          <p className="uname">{user.display_name} <span className={`pill ${user.status === 'active' ? 'active' : user.status === 'pending' ? 'pending' : 'rejected'}`}>{user.status}</span></p>
          <p className="umeta">@{user.username} · joined {fmt(user.created_at)} · last sign-in {fmt(user.last_login_at)}</p>
        </div>
      </div>

      {isPending ? (
        <div className="btnrow">
          <button className="btn" disabled={pending} onClick={() => run(() => approveUser(user.id))}>✅ Approve</button>
          <button className="btn ghost" disabled={pending} onClick={() => run(() => rejectUser(user.id))}>❌ Reject</button>
        </div>
      ) : null}

      {isActiveish ? (
        <>
          <div className="perm-head">
            <p className="perm-title">What {user.display_name.split(' ')[0]} can use</p>
            <div className="perm-quick">
              <button type="button" className="linkbtn" onClick={() => setAll(true)}>See all</button>
              <button type="button" className="linkbtn" onClick={() => setAll(false)}>Clear</button>
            </div>
          </div>
          <table className="perm-grid">
            <thead><tr><th>Tab</th><th>Can see</th><th>Can change</th></tr></thead>
            <tbody>
              {TAB_DEFS.map(t => {
                const p = perms[t.key] || { view: false, edit: false }
                return (
                  <tr key={t.key}>
                    <td>
                      {t.label}
                      <small>{t.editMeans}</small>
                    </td>
                    <td><input type="checkbox" aria-label={`${t.label}: can see`} checked={p.view} onChange={() => toggle(t.key, 'view')} /></td>
                    <td><input type="checkbox" aria-label={`${t.label}: can change`} checked={p.edit} onChange={() => toggle(t.key, 'edit')} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="scope-row">
            <label htmlFor={`scope-${user.id}`}>Which dealers they see</label>
            <select id={`scope-${user.id}`} value={scope} onChange={e => { setScope(e.target.value); setDirty(true) }}>
              {scopes.some(o => o[0] === scope) ? null : <option value={scope}>{scope.replace('|', ' · ')}</option>}
              {scopes.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <small>Applies to Performance, ONE Victory, Trend and Dealer Profiles. People with &ldquo;Can change&rdquo; on Performance always see all.</small>
          </div>
          <div className="btnrow wrap">
            <button className="btn" disabled={pending || !dirty} onClick={() => run(() => savePerms(user.id, perms, scope))}>
              {dirty ? 'Save access' : 'Saved'}
            </button>
            <button className="btn ghost" disabled={pending} onClick={() => run(() => resetPassword(user.id))}>Reset password</button>
            <button className="btn ghost" disabled={pending} onClick={() => run(() => setDisabled(user.id, user.status === 'active'))}>
              {user.status === 'active' ? 'Switch off' : 'Switch on'}
            </button>
            <button
              className="btn danger" disabled={pending}
              onClick={() => { if (confirm(`Delete ${user.display_name}'s account? This cannot be undone.`)) run(() => deleteUser(user.id)) }}
            >Delete</button>
          </div>
        </>
      ) : null}

      {user.status === 'rejected' ? (
        <div className="btnrow">
          <button className="btn ghost" disabled={pending}
            onClick={() => { if (confirm(`Delete ${user.display_name}'s rejected sign-up?`)) run(() => deleteUser(user.id)) }}>
            Remove from list
          </button>
        </div>
      ) : null}

      {msg ? <p className="umsg">{msg}</p> : null}
      {temp ? <p className="utemp">Temporary password: <code>{temp}</code></p> : null}
    </div>
  )
}
