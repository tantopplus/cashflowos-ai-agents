import 'server-only'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { can, type AppUser } from './auth'
import { DEALER_TABS } from './tabs'

// ONE Victory dealer data lives in its own Supabase project. Only the server
// talks to it (service-role key), and every read is cut down to what the signed-in
// person is allowed to see before it leaves the server.

let client: SupabaseClient | null = null
export function ovConfigured() {
  return !!(process.env.ONEVICTORY_SUPABASE_URL?.trim() && process.env.ONEVICTORY_SERVICE_ROLE_KEY?.trim())
}
export function ov(): SupabaseClient {
  if (!client) {
    client = createClient(process.env.ONEVICTORY_SUPABASE_URL!.trim(), process.env.ONEVICTORY_SERVICE_ROLE_KEY!.trim(), {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  }
  return client
}

export type Dealer = { key: string; n: string; xd: string; xc: string; se: string; ss: string; sm: string; cl: string; hq: string }

// Paged read (Supabase returns at most 1000 rows per call).
export async function fetchAll<T = any>(build: () => any): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await build().range(i, i + 999)
    if (error) throw new Error(error.message)
    out.push(...(data as T[]))
    if (!data || data.length < 1000) break
  }
  return out
}

export async function chunks<T>(arr: T[], n: number, fn: (c: T[]) => Promise<void>) {
  for (let i = 0; i < arr.length; i += n) await fn(arr.slice(i, i + n))
}

export function check<T>(r: { data: T; error: any }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

// ---- who may do what ----
export type OvAccess = {
  any: boolean // may open any dealer screen
  admin: boolean // upload, targets, rates, settings (ONE Victory "admin")
  owners: boolean // may see owner IC / BRN / TIN and upload profiles
  profiles: boolean // may see dealer profiles at all
  scope: string // dealers this person sees
  tabs: string[] // ONE Victory tab ids they may open
}
export function ovAccess(me: AppUser): OvAccess {
  const isOwner = me.role === 'owner'
  const admin = isOwner || can(me, 'perf', 'edit')
  const tabs: string[] = []
  if (can(me, 'perf')) tabs.push('perf')
  if (can(me, 'onevictory')) tabs.push('ov')
  if (can(me, 'trend')) tabs.push('trend')
  if (can(me, 'profiles')) tabs.push('prof')
  if (admin) tabs.push('admin')
  return {
    any: DEALER_TABS.some(t => can(me, t)),
    admin,
    owners: isOwner || can(me, 'profiles', 'edit'),
    profiles: can(me, 'profiles'),
    scope: admin ? 'ALL' : me.scope || 'ALL',
    tabs,
  }
}

export function inScope<T extends { ss?: string; se?: string; cl?: string }>(list: T[], scope: string): T[] {
  if (scope === 'ALL') return list
  const [t, v] = scope.split('|')
  return list.filter(d => (t === 'SS' ? d.ss === v : t === 'SE' ? d.se === v : d.cl === v))
}
