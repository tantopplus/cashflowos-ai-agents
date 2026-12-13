import 'server-only'
import { ov, ovConfigured, fetchAll, check } from './ov'

// 🟡 Copy-targets executor body (runs only after the owner's YES).
// Copies every target set from one month into another, but never overwrites a
// target set that already exists in the destination month.
export async function copyTargets(from: string, to: string): Promise<{ from: string; to: string; copied: number; kept: number }> {
  if (!ovConfigured()) throw new Error('ONE Victory database is not connected.')
  if (!/^\d{4}-\d{2}$/.test(from) || !/^\d{4}-\d{2}$/.test(to) || from >= to) throw new Error('Bad months for copying targets.')
  const db = ov()
  const src = await fetchAll<{ scope_key: string; data: any }>(() => db.from('targets').select('scope_key,data').eq('month', from).order('scope_key'))
  const dst = await fetchAll<{ scope_key: string; data: any }>(() => db.from('targets').select('scope_key,data').eq('month', to).order('scope_key'))
  const has = new Set(dst.filter(r => r.data && Object.keys(r.data).length).map(r => r.scope_key))
  const rows = src.filter(r => !has.has(r.scope_key)).map(r => ({ month: to, scope_key: r.scope_key, data: r.data || {} }))
  if (rows.length) check(await db.from('targets').upsert(rows))
  return { from, to, copied: rows.length, kept: src.length - rows.length }
}
