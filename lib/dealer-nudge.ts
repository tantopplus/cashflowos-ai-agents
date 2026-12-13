import 'server-only'
import { ov, ovConfigured, fetchAll, inScope, type Dealer } from './ov'
import { proposeAndNotify } from './actions'
import { sendMessage } from './telegram'
import { supabase } from './supabase'

// The Dealer Nudge agent's brain. It finds dealers who are CLOSE to a reward and
// drafts a WhatsApp-ready nudge per SE. Rules (agreed with the owner):
//   🟢 finding + drafting happen on their own (read-only / drafts only)
//   🟡 releasing a nudge to an SE needs the owner's Approve — and even then the
//      agent only hands back a WhatsApp link; the OWNER presses send
//   🔴 it never sends a message itself, never deletes, never touches money,
//      never includes owner IC / BRN / TIN
// "Close" uses the ONE Victory tracker's own rules: within 15 Msian GA (MVP+HVP+UHVP)
// of the 1V unlock (default 40), or within 4 GA of the next postpaid tier.

export const CLOSE_UNLOCK = 15
export const CLOSE_TIER = 4
const DEF_RATES = {
  unlock: 40,
  tiers: [
    { rm: 400, ga: 5, dev: 2 },
    { rm: 850, ga: 10, dev: 5 },
    { rm: 1800, ga: 20, dev: 10 },
    { rm: 2700, ga: 30, dev: 15 },
  ],
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const n = (x: number) => Math.round(x).toLocaleString('en-MY')
const title = (s: string) => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase())
const esc = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)

export type CloseDealer = {
  key: string; n: string; xd: string; se: string; ss: string; cl: string
  unlockNeed: number | null // Msian GA still needed for the 1V unlock (null = not close / already hit)
  tier: { rm: number; needGa: number; needDev: number } | null // next postpaid tier if close
}
export type DealerState = {
  month: string; asOf: string; day: number; dim: number; daysLeft: number
  dealers: Dealer[]; close: CloseDealer[]
}

export function todayMY(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' })
}

// Days left in the CURRENT calendar month (Malaysia time), including today.
export function daysLeftInMonth(today = todayMY()): number {
  const [y, m, d] = today.split('-').map(Number)
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return dim - d + 1
}

export async function loadDealerState(scope = 'ALL'): Promise<DealerState | null> {
  if (!ovConfigured()) return null
  const db = ov()
  const st = Object.fromEntries(
    (await fetchAll<{ key: string; value: any }>(() => db.from('settings').select('key,value').neq('key', 'logo').order('key'))).map(r => [r.key, r.value]),
  )
  const keys: string[] = st.keys || []
  const months: string[] = st.months || []
  if (!keys.length || !months.length) return null
  const month = months[months.length - 1]
  const asOf: string = st.asOf || month + '-01'
  const rates = { ...DEF_RATES, ...(st.rates || {}) }
  const a = new Date(asOf + 'T00:00:00Z')
  const day = a.getUTCDate()
  const dim = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 0)).getUTCDate()

  const dealers = inScope(
    await fetchAll<Dealer>(() => db.from('dealers').select('key,n,xd,xc,se,ss,sm,cl,hq').eq('active', true).order('key')),
    scope,
  )
  const vals = new Map(
    (await fetchAll<{ key: string; v: number[] }>(() => db.from('dealer_month').select('key,v').eq('month', month).order('key'))).map(r => [r.key, r.v]),
  )
  const val = (d: Dealer, k: string) => (vals.get(d.key)?.[keys.indexOf(k)] || 0)

  const close: CloseDealer[] = []
  for (const d of dealers) {
    if (!vals.has(d.key)) continue
    // 1V unlock — same as the tracker's dealer card: Msian MVP+HVP+UHVP vs the unlock.
    const ms = val(d, 'mvp') + val(d, 'hvp') + val(d, 'uhvp')
    const need = Math.max(0, rates.unlock - ms)
    const unlockNeed = need > 0 && need <= CLOSE_UNLOCK ? need : null
    // Next postpaid tier not yet hit.
    const post = val(d, 'post'), dev = val(d, 'dev')
    const next = rates.tiers.find((t: any) => !(post >= t.ga && dev >= t.dev))
    let tier: CloseDealer['tier'] = null
    if (next) {
      const needDev = Math.max(0, next.dev - dev)
      const needGa = Math.max(0, next.ga - post, needDev)
      if (needGa > 0 && needGa <= CLOSE_TIER) tier = { rm: next.rm, needGa, needDev }
    }
    if (unlockNeed != null || tier) close.push({ key: d.key, n: d.n, xd: d.xd, se: d.se, ss: d.ss, cl: d.cl, unlockNeed, tier })
  }
  close.sort((x, y) => (x.unlockNeed ?? 99) - (y.unlockNeed ?? 99) || (x.tier?.needGa ?? 99) - (y.tier?.needGa ?? 99))
  return { month, asOf, day, dim, daysLeft: daysLeftInMonth(), dealers, close }
}

const lineFor = (c: CloseDealer) => {
  const bits: string[] = []
  if (c.unlockNeed != null) bits.push(`${c.unlockNeed} more Msian GA → 1V unlock`)
  if (c.tier) bits.push(`${c.tier.needGa} more postpaid${c.tier.needDev ? ` (incl. ${c.tier.needDev} device)` : ''} → RM${n(c.tier.rm)} tier`)
  return `${title(c.n)} (${c.xd}): ${bits.join('; ')}`
}

// The WhatsApp text for ONE SE — plain text (WhatsApp), no owner IC or money payouts.
export function seNudgeText(se: string, list: CloseDealer[], st: DealerState, from: string): string {
  const mon = MON[+st.month.slice(5) - 1]
  const asOf = `${st.day} ${mon}`
  const head =
    st.daysLeft <= 7
      ? `Hi ${title(se)}, only ${st.daysLeft} day${st.daysLeft === 1 ? '' : 's'} left in ${mon}! 🔥`
      : `Hi ${title(se)}, quick heads-up from the ${mon} numbers (as of ${asOf}) 👇`
  const top = list.slice(0, 15)
  const body = top.map((c, i) => `${i + 1}. ${lineFor(c)}`).join('\n')
  const more = list.length > top.length ? `\n…and ${list.length - top.length} more in the ONE Victory tab.` : ''
  return `${head}\n\n${list.length} of your dealers are close:\n${body}${more}\n\nA small push this week gets them over the line. Let's go! 💪\n— ${from}`
}

export function waLink(text: string): string {
  return 'https://wa.me/?text=' + encodeURIComponent(text)
}

// 🟢 Owner summary (Telegram HTML) of who is close, grouped by SE.
export function closeSummary(st: DealerState, label: string): string {
  const bySe = groupBySe(st.close)
  const mon = MON[+st.month.slice(5) - 1]
  const lines = [
    `🎯 <b>Close to a reward — ${label}</b>`,
    `<i>${mon} data as of ${st.day} ${mon} · ${st.daysLeft} day${st.daysLeft === 1 ? '' : 's'} left in the month</i>`,
    `${n(st.close.length)} dealers are within ${CLOSE_UNLOCK} Msian GA of the 1V unlock or ${CLOSE_TIER} GA of the next postpaid tier.`,
  ]
  if (bySe.length) {
    lines.push('')
    for (const [se, l] of bySe.slice(0, 12)) {
      const u = l.filter(c => c.unlockNeed != null).length
      const t = l.filter(c => c.tier).length
      lines.push(`• ${esc(title(se))}: <b>${l.length}</b> (${u} unlock · ${t} tier)`)
    }
    if (bySe.length > 12) lines.push(`…and ${bySe.length - 12} more SEs`)
  }
  return lines.join('\n')
}

export function groupBySe(list: CloseDealer[]): [string, CloseDealer[]][] {
  const m = new Map<string, CloseDealer[]>()
  for (const c of list) {
    const k = c.se || 'NO SE'
    if (!m.has(k)) m.set(k, [])
    m.get(k)!.push(c)
  }
  return [...m.entries()].sort((a, b) => b[1].length - a[1].length)
}

// 🟢 draft + 🟡 ask: one proposal per SE (with Approve/Reject on Telegram and in
// the app). Idempotent per SE per data date, so re-running never spams.
export async function proposeSeNudges(opts: {
  ownerSs: string // only the owner's own SEs (dealers.ss)
  fromName: string
  chatId: number | string
  onlySe?: string
  st?: DealerState | null
}): Promise<{ proposed: number; skipped: number; ses: string[] }> {
  const st = opts.st ?? (await loadDealerState('SS|' + opts.ownerSs))
  if (!st) return { proposed: 0, skipped: 0, ses: [] }
  let groups = groupBySe(st.close.filter(c => c.ss === opts.ownerSs))
  if (opts.onlySe) {
    const q = opts.onlySe.toLowerCase()
    groups = groups.filter(([se]) => se.toLowerCase().includes(q))
  }
  let proposed = 0, skipped = 0
  const ses: string[] = []
  for (const [se, list] of groups) {
    const text = seNudgeText(se, list, st, opts.fromName)
    const row = await proposeAndNotify({
      agentKey: 'dealer-nudge',
      idempotencyKey: `dealer-nudge:${se}:${st.asOf}`,
      payload: { channel: 'whatsapp', to: `SE ${title(se)}`, se, month: st.month, asOf: st.asOf, dealers: list.length, text },
      chatId: opts.chatId,
      expiresInH: 48,
      text:
        `📣 <b>Nudge for SE ${esc(title(se))}</b> — ${list.length} dealer${list.length === 1 ? '' : 's'} close.\n\n` +
        `<i>${esc(text.slice(0, 700))}${text.length > 700 ? '…' : ''}</i>\n\n` +
        `Approve → you get a WhatsApp button to send it yourself. Nothing is sent automatically.`,
    })
    if (row) { proposed++; ses.push(se) } else skipped++
  }
  return { proposed, skipped, ses }
}

// The whole 🟢→🟡 run, used after an upload and in the month-end days.
// The owner's SS name = their TAN-AI display name (same rule as the 8 AM brief).
export async function ownerSsName(): Promise<string> {
  const { data } = await supabase.from('app_users').select('display_name').eq('role', 'owner').maybeSingle()
  return String(data?.display_name || '').trim().toUpperCase()
}

export async function runDealerNudges(label: string): Promise<{ ok: boolean; proposed?: number; close?: number; why?: string }> {
  const chatId = process.env.OWNER_CHAT_ID?.trim()
  const ownerSs = await ownerSsName()
  if (!chatId) return { ok: false, why: 'OWNER_CHAT_ID not set' }
  if (!ownerSs) return { ok: false, why: 'no owner account' }
  const st = await loadDealerState('SS|' + ownerSs)
  if (!st) return { ok: false, why: 'no dealer data' }
  await sendMessage(chatId, closeSummary(st, `${label} · your team (SS ${title(ownerSs)})`))
  const r = await proposeSeNudges({ ownerSs, fromName: title(ownerSs), chatId, st })
  return { ok: true, proposed: r.proposed, close: st.close.length }
}
