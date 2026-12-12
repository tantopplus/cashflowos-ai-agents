'use server'

// Owner-only user management. EVERY function re-checks that the caller is the
// owner on the server — hiding the Admin tab is just tidiness, this is the lock.

import { revalidatePath } from 'next/cache'
import { supabase } from '@/lib/supabase'
import { getCurrentUser, hashPassword, tempPassword } from '@/lib/auth'
import { normalizePerms, cleanScope } from '@/lib/tabs'

type Result = { ok: boolean; message: string; temp?: string }

async function ownerOrNull() {
  const me = await getCurrentUser()
  return me && me.role === 'owner' && !me.must_change_password ? me : null
}

// Load a member (never the owner) so no action can touch the owner account.
async function member(id: number) {
  const { data } = await supabase.from('app_users').select('id, role, status, token_version, display_name').eq('id', id).maybeSingle()
  return data && data.role === 'member' ? data : null
}

const done = (message: string, extra: Partial<Result> = {}): Result => {
  revalidatePath('/admin')
  return { ok: true, message, ...extra }
}
const NOPE: Result = { ok: false, message: 'Only the owner can do that.' }
const GONE: Result = { ok: false, message: 'That person was not found.' }

export async function approveUser(id: number): Promise<Result> {
  if (!(await ownerOrNull())) return NOPE
  const u = await member(id)
  if (!u) return GONE
  await supabase.from('app_users').update({ status: 'active' }).eq('id', id).eq('status', 'pending')
  return done(`${u.display_name} approved. Now tick which tabs they can use.`)
}

export async function rejectUser(id: number): Promise<Result> {
  if (!(await ownerOrNull())) return NOPE
  const u = await member(id)
  if (!u) return GONE
  await supabase.from('app_users').update({ status: 'rejected' }).eq('id', id).eq('status', 'pending')
  return done(`${u.display_name}'s sign-up was rejected.`)
}

export async function savePerms(id: number, perms: unknown, scope?: unknown): Promise<Result> {
  if (!(await ownerOrNull())) return NOPE
  const u = await member(id)
  if (!u) return GONE
  await supabase.from('app_users').update({ perms: normalizePerms(perms), scope: cleanScope(scope) }).eq('id', id)
  return done(`Saved ${u.display_name}'s access.`)
}

export async function setDisabled(id: number, disabled: boolean): Promise<Result> {
  if (!(await ownerOrNull())) return NOPE
  const u = await member(id)
  if (!u) return GONE
  await supabase
    .from('app_users')
    .update({ status: disabled ? 'disabled' : 'active', token_version: u.token_version + 1 })
    .eq('id', id)
  return done(disabled ? `${u.display_name} is switched off and signed out.` : `${u.display_name} is switched back on.`)
}

export async function resetPassword(id: number): Promise<Result> {
  if (!(await ownerOrNull())) return NOPE
  const u = await member(id)
  if (!u) return GONE
  const temp = tempPassword()
  await supabase
    .from('app_users')
    .update({
      password_hash: hashPassword(temp),
      must_change_password: true,
      token_version: u.token_version + 1,
      failed_attempts: 0,
      locked_until: null,
    })
    .eq('id', id)
  return done(`Temporary password for ${u.display_name}. Give it to them — they must change it when they sign in. It won't be shown again.`, { temp })
}

export async function deleteUser(id: number): Promise<Result> {
  if (!(await ownerOrNull())) return NOPE
  const u = await member(id)
  if (!u) return GONE
  await supabase.from('app_users').delete().eq('id', id).eq('role', 'member')
  return done(`${u.display_name}'s account was deleted.`)
}
