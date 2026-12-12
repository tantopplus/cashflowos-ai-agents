import 'server-only'
import crypto from 'crypto'
import { cache } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { supabase } from './supabase'
import { normalizePerms, cleanScope, type Perms, type TabKey } from './tabs'

// 🔒 The team-login engine. Server-only.
//  • Passwords: scrypt with a random salt per person, compared timing-safe.
//  • Sessions: a signed cookie {uid, token_version, expiry}. The signing secret is
//    derived from the Supabase service key (already a server secret), so there is
//    no extra environment variable to set up.
//  • Every request re-reads the person from the database, so disabling someone,
//    resetting their password or changing their ticks takes effect immediately.

export const SESSION_COOKIE = 'tai_session'
const SESSION_DAYS = 30
const MAX_FAILED = 5
const LOCK_MINUTES = 15

export type AppUser = {
  id: number
  username: string
  display_name: string
  role: 'owner' | 'member'
  status: 'pending' | 'active' | 'disabled' | 'rejected'
  perms: Perms
  must_change_password: boolean
  token_version: number
  created_at: string
  last_login_at: string | null
  scope: string // ONE Victory dealer scope: ALL | SS|name | SE|name | CL|cluster
}

const USER_COLS =
  'id, username, display_name, role, status, perms, must_change_password, token_version, created_at, last_login_at, scope'

// ---------- passwords ----------
export function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16)
  const hash = crypto.scryptSync(pw, salt, 64)
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, saltB64, hashB64] = (stored || '').split('$')
  if (alg !== 'scrypt' || !saltB64 || !hashB64) return false
  const expected = Buffer.from(hashB64, 'base64')
  const got = crypto.scryptSync(pw, Buffer.from(saltB64, 'base64'), expected.length)
  return crypto.timingSafeEqual(got, expected)
}

// A password check that takes the same time whether or not the username exists.
const DUMMY_HASH = hashPassword(crypto.randomBytes(12).toString('hex'))

// ---------- validation ----------
export const cleanUsername = (s: unknown) => String(s ?? '').trim().toLowerCase()
export function usernameProblem(u: string): string | null {
  if (!/^[a-z0-9._-]{3,30}$/.test(u)) return 'Username: 3–30 characters, letters, numbers, dot, dash or underscore only.'
  return null
}
export function passwordProblem(pw: string): string | null {
  if (pw.length < 8) return 'Password must be at least 8 characters.'
  if (pw.length > 200) return 'Password is too long.'
  return null
}

// ---------- session tokens ----------
function secret(): Buffer {
  const base = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  if (!base) throw new Error('SUPABASE_SERVICE_ROLE_KEY missing — cannot sign sessions.')
  return crypto.createHmac('sha256', base).update('tan-ai-office/session/v1').digest()
}
const b64url = (b: Buffer) => b.toString('base64url')

function signToken(uid: number, tv: number): string {
  const payload = b64url(Buffer.from(JSON.stringify({ uid, tv, exp: Date.now() + SESSION_DAYS * 86400_000 })))
  const sig = b64url(crypto.createHmac('sha256', secret()).update(payload).digest())
  return `${payload}.${sig}`
}

function readToken(token: string | undefined): { uid: number; tv: number } | null {
  if (!token) return null
  const [payload, sig] = token.split('.')
  if (!payload || !sig) return null
  const expected = b64url(crypto.createHmac('sha256', secret()).update(payload).digest())
  const a = Buffer.from(sig), b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (typeof data.uid !== 'number' || typeof data.tv !== 'number' || Date.now() > data.exp) return null
    return { uid: data.uid, tv: data.tv }
  } catch {
    return null
  }
}

export async function startSession(user: { id: number; token_version: number }) {
  const jar = await cookies()
  jar.set(SESSION_COOKIE, signToken(user.id, user.token_version), {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 86400,
  })
}

export async function endSession() {
  const jar = await cookies()
  jar.delete(SESSION_COOKIE)
}

// ---------- who is signed in ----------
const toUser = (row: any): AppUser => ({ ...row, perms: normalizePerms(row.perms), scope: cleanScope(row.scope) })

// Cached per request, so layout + page + actions share one lookup.
export const getCurrentUser = cache(async (): Promise<AppUser | null> => {
  const jar = await cookies()
  const t = readToken(jar.get(SESSION_COOKIE)?.value)
  if (!t) return null
  const { data } = await supabase.from('app_users').select(USER_COLS).eq('id', t.uid).maybeSingle()
  if (!data || data.status !== 'active' || data.token_version !== t.tv) return null
  return toUser(data)
})

export function can(user: AppUser | null, tab: TabKey, level: 'view' | 'edit' = 'view'): boolean {
  if (!user) return false
  if (user.role === 'owner') return true
  const p = user.perms[tab]
  return level === 'edit' ? !!p?.edit : !!p?.view
}

// For pages: signed in + password not overdue for change + allowed on this tab.
export async function requireUser(): Promise<AppUser> {
  const user = await getCurrentUser()
  if (!user) redirect('/login')
  if (user.must_change_password) redirect('/account?force=1')
  return user
}

export async function requireTab(tab: TabKey): Promise<AppUser> {
  const user = await requireUser()
  if (!can(user, tab, 'view')) redirect('/?denied=1')
  return user
}

export async function requireOwner(): Promise<AppUser> {
  const user = await requireUser()
  if (user.role !== 'owner') redirect('/?denied=1')
  return user
}

// ---------- login ----------
export type LoginResult =
  | { ok: true; user: AppUser }
  | { ok: false; reason: 'bad' | 'locked' | 'pending' | 'disabled' }

export async function checkLogin(usernameRaw: string, password: string): Promise<LoginResult> {
  const username = cleanUsername(usernameRaw)
  const { data: row } = await supabase
    .from('app_users')
    .select(`${USER_COLS}, password_hash, failed_attempts, locked_until`)
    .eq('username', username)
    .maybeSingle()

  if (!row) {
    verifyPassword(password, DUMMY_HASH) // same timing as a real check
    return { ok: false, reason: 'bad' }
  }
  if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
    return { ok: false, reason: 'locked' }
  }
  if (!verifyPassword(password, row.password_hash)) {
    const fails = (row.failed_attempts ?? 0) + 1
    await supabase
      .from('app_users')
      .update({
        failed_attempts: fails >= MAX_FAILED ? 0 : fails,
        locked_until: fails >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null,
      })
      .eq('id', row.id)
    return { ok: false, reason: fails >= MAX_FAILED ? 'locked' : 'bad' }
  }
  if (row.status === 'pending') return { ok: false, reason: 'pending' }
  if (row.status !== 'active') return { ok: false, reason: 'disabled' }

  await supabase
    .from('app_users')
    .update({ failed_attempts: 0, locked_until: null, last_login_at: new Date().toISOString() })
    .eq('id', row.id)
  return { ok: true, user: toUser(row) }
}

export async function ownerExists(): Promise<boolean> {
  const { count } = await supabase
    .from('app_users')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'owner')
  return (count ?? 0) > 0
}

// Readable temporary password for the owner to hand over (no look-alike characters).
export function tempPassword(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789'
  const pick = () => chars[crypto.randomInt(chars.length)]
  return Array.from({ length: 3 }, () => Array.from({ length: 4 }, pick).join('')).join('-')
}
