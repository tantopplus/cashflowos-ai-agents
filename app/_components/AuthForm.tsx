'use client'
import { useState } from 'react'
import type { FormResult } from '@/app/auth-actions'

// One reusable card for sign in / sign up / setup / change password.
// The server action does every real check; this just collects the fields.
export type Field = { name: string; label: string; type?: 'text' | 'password'; autoComplete?: string; hint?: string }

export default function AuthForm({
  title, subtitle, fields, submitLabel, action, confirmField, footer,
}: {
  title: string
  subtitle?: string
  fields: Field[]
  submitLabel: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  action: (values: any) => Promise<FormResult>
  confirmField?: string // name of a password field that must be typed twice
  footer?: React.ReactNode
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (confirmField && values[confirmField] !== confirm) {
      setError("The two passwords don't match.")
      return
    }
    setBusy(true)
    try {
      const r = await action(values)
      if (r.ok && r.next) { window.location.href = r.next; return }
      if (r.ok) setDone(r.message || 'Done.')
      else setError(r.message || 'Something went wrong.')
    } catch {
      setError('Could not reach the server. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={submit}>
        <div className="brand auth-brand">
          <img className="logo" src="/icons/logo.png" alt="" aria-hidden="true" /> TAN-AI Office
        </div>
        <h1 className="auth-title">{title}</h1>
        {subtitle ? <p className="auth-sub">{subtitle}</p> : null}

        {done ? (
          <p className="auth-done">{done}</p>
        ) : (
          <>
            {fields.map(f => (
              <label key={f.name} className="auth-field">
                <span>{f.label}</span>
                <input
                  className="login-input"
                  type={f.type || 'text'}
                  autoComplete={f.autoComplete}
                  autoCapitalize="none"
                  value={values[f.name] || ''}
                  onChange={e => setValues(v => ({ ...v, [f.name]: e.target.value }))}
                  required
                />
                {f.hint ? <small>{f.hint}</small> : null}
              </label>
            ))}
            {confirmField ? (
              <label className="auth-field">
                <span>Type the password again</span>
                <input className="login-input" type="password" autoComplete="new-password"
                  value={confirm} onChange={e => setConfirm(e.target.value)} required />
              </label>
            ) : null}
            {error ? <p className="login-error">{error}</p> : null}
            <button className="btn" type="submit" disabled={busy} style={{ width: '100%', marginTop: 14 }}>
              {busy ? 'Please wait…' : submitLabel}
            </button>
          </>
        )}
        {footer ? <div className="auth-foot">{footer}</div> : null}
      </form>
    </div>
  )
}
