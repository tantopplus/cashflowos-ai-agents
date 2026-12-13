import { NextResponse, after } from 'next/server'
import { runDealerNudges } from '@/lib/dealer-nudge'
import { getCurrentUser } from '@/lib/auth'
import { ov, ovConfigured, ovAccess, fetchAll, chunks, check, inScope, type Dealer } from '@/lib/ov'

// The ONE Victory screens (public/ov/index.html, shown inside TAN-AI Office) get
// all their data through here. Reads are scoped per person; writes are admin-only.

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const deny = (msg: string, status = 403) => NextResponse.json({ error: msg }, { status })

async function who() {
  const me = await getCurrentUser()
  if (!me || me.must_change_password) return null
  return { me, acc: ovAccess(me) }
}

// GET /api/ov?part=core | month&m=YYYY-MM | profiles
export async function GET(req: Request) {
  if (!ovConfigured()) return deny('ONE Victory database is not connected yet.', 503)
  const w = await who()
  if (!w) return deny('Please sign in again.', 401)
  const { me, acc } = w
  if (!acc.any) return deny("You don't have access to the dealer screens.")
  const part = new URL(req.url).searchParams.get('part') || 'core'
  const db = ov()

  try {
    if (part === 'core') {
      const settings = await fetchAll<{ key: string; value: any }>(() => db.from('settings').select('key,value').order('key'))
      const targets = await fetchAll(() => db.from('targets').select('month,scope_key,data').order('month'))
      const dealers = inScope(
        await fetchAll<Dealer>(() => db.from('dealers').select('key,n,xd,xc,se,ss,sm,cl,hq').eq('active', true).order('key')),
        acc.scope,
      )
      const isOwner = me.role === 'owner'
      return NextResponse.json({
        me: {
          id: me.username,
          name: me.display_name,
          email: '@' + me.username,
          role: acc.admin ? 'admin' : 'user',
          scope: acc.scope,
          tabs: acc.tabs,
          seeOwner: acc.owners,
          canCustom: acc.admin || acc.scope.startsWith('SS|'),
          defScope: isOwner ? 'SS|' + me.display_name.toUpperCase() : acc.scope,
        },
        settings,
        targets,
        dealers,
      })
    }

    if (part === 'month') {
      const m = new URL(req.url).searchParams.get('m') || ''
      if (!/^\d{4}-\d{2}$/.test(m)) return deny('Bad month', 400)
      const rows = await fetchAll<{ key: string; v: number[] }>(() =>
        db.from('dealer_month').select('key,v').eq('month', m).order('key'),
      )
      if (acc.scope === 'ALL') return NextResponse.json({ rows })
      // Only rows for dealers in this person's scope.
      const all = await fetchAll<Dealer>(() => db.from('dealers').select('key,se,ss,cl').order('key'))
      const keys = new Set(inScope(all, acc.scope).map(d => d.key))
      return NextResponse.json({ rows: rows.filter(r => keys.has(r.key)) })
    }

    if (part === 'profiles') {
      if (!acc.profiles && !acc.admin) return NextResponse.json({ profiles: [], owners: [] })
      let profiles = await fetchAll<any>(() => db.from('profiles').select('id,n,se,ss,sm,xd,mc,s').order('id'))
      if (acc.scope !== 'ALL') {
        const [t, v] = acc.scope.split('|')
        if (t === 'SS') profiles = profiles.filter(p => p.ss === v)
        else if (t === 'SE') profiles = profiles.filter(p => p.se === v)
        else {
          const all = await fetchAll<Dealer>(() => db.from('dealers').select('key,xd,cl').eq('cl', v).order('key'))
          const xs = new Set(all.map(d => d.xd))
          profiles = profiles.filter(p => (p.xd || []).some((x: string) => xs.has(x)))
        }
      }
      // Owner IC / BRN / TIN never leave the server unless this person may see them.
      let owners: any[] = []
      if (acc.owners) {
        const ids = new Set(profiles.map(p => p.id))
        owners = (await fetchAll<any>(() => db.from('profile_owner').select('id,n,ic,brn,tin').order('id'))).filter(o => ids.has(o.id))
      }
      return NextResponse.json({ profiles, owners })
    }
    return deny('Unknown part', 400)
  } catch (e: any) {
    return deny('Could not read dealer data: ' + (e?.message || e), 500)
  }
}

const SETTING_KEYS = new Set(['rates', 'features', 'banner', 'cards', 'logo'])
const num = (x: any) => (Number.isFinite(+x) ? Math.round(+x) : 0)
const txt = (x: any, n = 200) => String(x ?? '').slice(0, n)

// POST /api/ov  { op: 'setting' | 'targets' | 'month' | 'profiles', ... }
export async function POST(req: Request) {
  if (!ovConfigured()) return deny('ONE Victory database is not connected yet.', 503)
  const w = await who()
  if (!w) return deny('Please sign in again.', 401)
  const { acc } = w
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return deny('Bad request', 400)
  const db = ov()
  const now = new Date().toISOString()

  try {
    if (body.op === 'setting') {
      const key = String(body.key)
      const allowed = acc.admin || (key === 'cards' && acc.scope.startsWith('SS|'))
      if (!allowed || !SETTING_KEYS.has(key)) return deny('Only a dealer admin can change that.')
      check(await db.from('settings').upsert({ key, value: body.value ?? null, updated_at: now }))
      return NextResponse.json({ ok: true })
    }

    if (body.op === 'targets') {
      if (!acc.admin) return deny('Only a dealer admin can change targets.')
      const rows = (Array.isArray(body.rows) ? body.rows : [])
        .filter((r: any) => /^\d{4}-\d{2}$/.test(r?.month) && typeof r?.scope_key === 'string')
        .map((r: any) => ({ month: r.month, scope_key: txt(r.scope_key), data: r.data && typeof r.data === 'object' ? r.data : {} }))
      if (rows.length) check(await db.from('targets').upsert(rows))
      return NextResponse.json({ ok: true })
    }

    if (body.op === 'month') {
      // Same rules as the original ONE Victory upload (writeMonth).
      if (!acc.admin) return deny('Only a dealer admin can upload performance files.')
      const m = String(body.m || '')
      if (!/^\d{4}-\d{2}$/.test(m)) return deny('Bad month', 400)
      const keys: string[] = Array.isArray(body.keys) ? body.keys.map((k: any) => txt(k, 20)) : []
      const seen = new Map<string, any>()
      for (const r of Array.isArray(body.rows) ? body.rows : []) {
        const key = txt(r?.key, 60)
        if (key) seen.set(key, r)
      }
      if (!seen.size) return deny('No dealers in this file.', 400)
      const st = Object.fromEntries(
        (await fetchAll<{ key: string; value: any }>(() => db.from('settings').select('key,value').order('key'))).map(r => [r.key, r.value]),
      )
      const months: string[] = Array.isArray(st.months) ? st.months : []
      const latest = months[months.length - 1] || ''
      const isNewest = !latest || m >= latest
      const dealers = [...seen.entries()].map(([key, r]) => ({
        key, n: txt(r.info?.n), xd: txt(r.info?.xd, 60), xc: txt(r.info?.xc, 60), se: txt(r.info?.se), ss: txt(r.info?.ss),
        sm: txt(r.info?.sm), cl: txt(r.info?.cl), hq: txt(r.info?.hq, 60), active: isNewest,
      }))
      if (isNewest) {
        check(await db.from('dealers').update({ active: false }).neq('key', ''))
        await chunks(dealers, 500, async c => { check(await db.from('dealers').upsert(c)) })
      } else {
        await chunks(dealers, 500, async c => { check(await db.from('dealers').upsert(c, { onConflict: 'key', ignoreDuplicates: true })) })
      }
      const dm = [...seen.entries()].map(([key, r]) => ({ key, month: m, v: (Array.isArray(r.v) ? r.v : []).map(num) }))
      await chunks(dm, 500, async c => { check(await db.from('dealer_month').upsert(c)) })
      const save = (key: string, value: any) => db.from('settings').upsert({ key, value, updated_at: now })
      if (keys.length) check(await save('keys', keys))
      check(await save('months', [...new Set([...months, m])].sort().slice(-13)))
      if (isNewest) check(await save('asOf', /^\d{4}-\d{2}-\d{2}$/.test(body.asOf || '') ? body.asOf : m + '-01'))
      // 🟢 After a new current-month upload: tell the owner who is close, and draft
      // SE nudges (each waits for the owner's Approve). Runs after the reply is sent.
      if (isNewest) after(async () => { try { await runDealerNudges('New upload') } catch (e) { console.error('[CFO] dealer nudges failed:', e) } })
      return NextResponse.json({ ok: true, dealers: dealers.length })
    }

    if (body.op === 'profiles') {
      if (!acc.admin || !acc.owners) return deny('Only someone allowed to see owner details can upload dealer profiles.')
      const list = Array.isArray(body.list) ? body.list : []
      if (!list.length) return deny('No dealer profiles in this file.', 400)
      check(await db.from('profiles').delete().neq('id', ''))
      check(await db.from('profile_owner').delete().neq('id', ''))
      await chunks(list, 300, async c => {
        check(await db.from('profiles').insert(c.map((p: any) => ({ id: txt(p.id), n: txt(p.n), se: txt(p.se), ss: txt(p.ss), sm: txt(p.sm), xd: p.xd || [], mc: p.mc || [], s: p.s || [] }))))
      })
      await chunks(list.filter((p: any) => p.ow), 300, async c => {
        check(await db.from('profile_owner').insert(c.map((p: any) => ({ id: txt(p.id), n: txt(p.ow.n), ic: txt(p.ow.ic, 40), brn: txt(p.ow.brn, 40), tin: txt(p.ow.tin, 40) }))))
      })
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' })
      check(await db.from('settings').upsert({ key: 'profAsOf', value: today, updated_at: now }))
      return NextResponse.json({ ok: true, profiles: list.length })
    }
    return deny('Unknown operation', 400)
  } catch (e: any) {
    return deny('Could not save: ' + (e?.message || e), 500)
  }
}
