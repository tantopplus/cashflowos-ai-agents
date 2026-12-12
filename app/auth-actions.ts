'use server'

// The front doors: sign in, sign up, first-time owner setup, change password, sign out.
// Every check happens here on the server — the forms only collect text.

import crypto from 'crypto'
import { supabase } from '@/lib/supabase'
import { sendWithButtons } from '@/lib/telegram'
import {
  checkLogin, startSession, endSession, getCurrentUser, hashPassword, verifyPassword,
  ownerExists, cleanUsername, usernameProblem, passwordProblem,
} from '@/lib/auth'
import { TAB_KEYS, type Perms } from '@/lib/tabs'

export type FormResult = { ok: boolean; message?: string; next?: string }

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// ---------- sign in ----------
export async function signIn(input: { username: string; password: string }): Promise<FormResult> {
  const r = await checkLogin(str(input.username), str(input.password))
  if (!r.ok) {
    const message = {
      bad: "That username and password don't match.",
      locked: 'Too many wrong tries. This account is locked for 15 minutes.',
      pending: 'Your account is waiting for the owner to approve it. Try again once they have.',
      disabled: 'This account is switched off. Ask the owner.',
    }[r.reason]
    return { ok: false, message }
  }
  await startSession(r.user)
  return { ok: true, next: r.user.must_change_password ? '/account?force=1' : '/' }
}

// ---------- sign up (waits for owner approval) ----------
export async function signUp(input: { name: string; username: string; password: string }): Promise<FormResult> {
  const name = str(input.name).trim().slice(0, 60)
  const username = cleanUsername(input.username)
  const password = str(input.password)
  if (!name) return { ok: false, message: 'Please enter your name.' }
  const problem = usernameProblem(username) || passwordProblem(password)
  if (problem) return { ok: false, message: problem }
  if (!(await ownerExists())) return { ok: false, message: 'This office is not set up yet. Ask the owner to finish setup first.' }

  const { data, error } = await supabase
    .from('app_users')
    .insert({ username, display_name: name, password_hash: hashPassword(password), role: 'member', status: 'pending' })
    .select('id')
    .single()
  if (error) {
    return { ok: false, message: /duplicate|unique/i.test(error.message) ? 'That username is taken. Pick another.' : 'Could not create the account. Try again.' }
  }

  // Ping the owner on Telegram with Approve / Reject buttons.
  const owner = process.env.OWNER_CHAT_ID?.trim()
  if (owner) {
    await sendWithButtons(
      owner,
      `🙋 <b>${escapeHtml(name)}</b> (username <code>${escapeHtml(username)}</code>) signed up for TAN-AI Office.\n` +
        `Approve them, then pick which tabs they can use in the Admin tab.`,
      [[
        { text: '✅ Approve', callback_data: `usr_ok:${data.id}` },
        { text: '❌ Reject', callback_data: `usr_no:${data.id}` },
      ]],
    )
  }
  return { ok: true, message: 'Account created. The owner has been asked to approve you — you can sign in once they do.' }
}

// ---------- first-time owner setup (uses the old passcode one last time) ----------
export async function setupOwner(input: { passcode: string; name: string; username: string; password: string }): Promise<FormResult> {
  if (await ownerExists()) return { ok: false, message: 'The owner account already exists. Sign in instead.' }
  const passcode = (process.env.APP_PASSCODE ?? '').trim()
  if (!passcode) return { ok: false, message: 'APP_PASSCODE is not set on the server, so setup cannot prove you are the owner.' }
  const a = crypto.createHash('sha256').update(str(input.passcode).trim()).digest()
  const b = crypto.createHash('sha256').update(passcode).digest()
  if (!crypto.timingSafeEqual(a, b)) return { ok: false, message: "That passcode doesn't match." }

  const name = str(input.name).trim().slice(0, 60)
  const username = cleanUsername(input.username)
  const password = str(input.password)
  if (!name) return { ok: false, message: 'Please enter your name.' }
  const problem = usernameProblem(username) || passwordProblem(password)
  if (problem) return { ok: false, message: problem }

  const all: Perms = Object.fromEntries(TAB_KEYS.map(k => [k, { view: true, edit: true }]))
  const { data, error } = await supabase
    .from('app_users')
    .insert({ username, display_name: name, password_hash: hashPassword(password), role: 'owner', status: 'active', perms: all })
    .select('id, token_version')
    .single()
  if (error || !data) return { ok: false, message: 'Could not create the owner account. Try again.' }
  await startSession(data)
  return { ok: true, next: '/' }
}

// ---------- change my own password ----------
export async function changePassword(input: { current: string; next: string }): Promise<FormResult> {
  const me = await getCurrentUser()
  if (!me) return { ok: false, message: 'Please sign in again.' }
  const problem = passwordProblem(str(input.next))
  if (problem) return { ok: false, message: problem }
  const { data: row } = await supabase.from('app_users').select('password_hash').eq('id', me.id).single()
  if (!row || !verifyPassword(str(input.current), row.password_hash)) {
    return { ok: false, message: 'Your current password is not right.' }
  }
  if (str(input.current) === str(input.next)) return { ok: false, message: 'Pick a new password that is different from the old one.' }
  const tv = me.token_version + 1 // logs out every other device
  await supabase
    .from('app_users')
    .update({ password_hash: hashPassword(str(input.next)), must_change_password: false, token_version: tv })
    .eq('id', me.id)
  await startSession({ id: me.id, token_version: tv })
  return { ok: true, message: 'Password changed.', next: '/' }
}

// ---------- sign out ----------
export async function signOut(): Promise<FormResult> {
  await endSession()
  return { ok: true, next: '/login' }
}
