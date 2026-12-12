import 'server-only'
import { ov, ovConfigured, fetchAll, type Dealer } from './ov'

// The 8 AM dealer brief for the owner: their own team (SS) + one Central line.
// Reads the ONE Victory database directly (owner-level, no login needed in a cron).

const METRICS: [key: string, label: string][] = [
  ['pre', '📱 Prepaid'],
  ['ms', '🇲🇾 Msian GA'],
  ['mig', '🌏 Migrant GA'],
  ['post', '📶 Postpaid'],
  ['dev', '📦 Device'],
]
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const n = (x: number) => Math.round(x).toLocaleString('en-MY')
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '–')
const esc = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
const title = (s: string) => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase())

export async function buildDealerBrief(ssName: string, firstName: string): Promise<string | null> {
  if (!ovConfigured()) return null
  const db = ov()
  const st = Object.fromEntries(
    (await fetchAll<{ key: string; value: any }>(() => db.from('settings').select('key,value').neq('key', 'logo').order('key'))).map(r => [r.key, r.value]),
  )
  const keys: string[] = st.keys || []
  const months: string[] = st.months || []
  if (!months.length || !keys.length) return null
  const cur = months[months.length - 1]
  const prev = months[months.length - 2] || null
  const asOf: string = st.asOf || cur + '-01'
  const asOfDate = new Date(asOf + 'T00:00:00Z')
  const day = asOfDate.getUTCDate()
  const dim = new Date(Date.UTC(asOfDate.getUTCFullYear(), asOfDate.getUTCMonth() + 1, 0)).getUTCDate()
  const isMtd = asOf.slice(0, 7) === cur

  const dealers = await fetchAll<Dealer>(() => db.from('dealers').select('key,n,xd,xc,se,ss,sm,cl,hq').eq('active', true).order('key'))
  const load = async (m: string) =>
    new Map((await fetchAll<{ key: string; v: number[] }>(() => db.from('dealer_month').select('key,v').eq('month', m).order('key'))).map(r => [r.key, r.v]))
  const vCur = await load(cur)
  const vPrev = prev ? await load(prev) : new Map<string, number[]>()
  const val = (v: number[] | undefined, k: string) => (v ? v[keys.indexOf(k)] || 0 : 0)
  const total = (list: Dealer[], map: Map<string, number[]>, k: string) => list.reduce((s, d) => s + val(map.get(d.key), k), 0)

  const tg = await fetchAll<{ scope_key: string; data: Record<string, any> }>(() => db.from('targets').select('scope_key,data').eq('month', cur).order('scope_key'))
  const T = Object.fromEntries(tg.map(r => [r.scope_key, r.data || {}]))

  const team = dealers.filter(d => d.ss === ssName)
  const ses = [...new Set(team.map(d => d.se))].sort()
  const target = (k: string): number | null => {
    const own = T['SS|' + ssName]?.[k]
    if (own != null && own !== '') return +own
    let s = 0, any = false
    for (const e of ses) {
      const x = T['SE|' + e]?.[k]
      if (x != null && x !== '') { s += +x; any = true }
    }
    return any ? s : null
  }

  const prevLab = prev ? MON[+prev.slice(5) - 1] : ''
  const dateLab = `${day} ${MON[asOfDate.getUTCMonth()]}`
  const today = new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', weekday: 'short', day: 'numeric', month: 'short' })
  const lines: string[] = []
  lines.push(`☀️ <b>Good morning, ${esc(title(firstName))}</b> · ${today}`)
  lines.push(`<i>Dealer data ${isMtd ? `MTD as of ${dateLab} (day ${day}/${dim})` : `closing ${MON[+cur.slice(5) - 1]}`}</i>`)

  if (team.length) {
    lines.push('', `👥 <b>My team · SS ${esc(title(ssName))}</b> · ${n(team.length)} dealers`)
    let anyTarget = false
    for (const [k, label] of METRICS) {
      const v = total(team, vCur, k)
      const fc = isMtd && day > 0 ? (v / day) * dim : null
      const t = target(k)
      let line = `${label} <b>${n(v)}</b>`
      if (t) {
        anyTarget = true
        line += ` / ${n(t)} · hit ${pct(v, t)}`
        if (fc != null) line += ` · fcst ${n(fc)} (${pct(fc, t)})${fc < t ? ' 🔻' : ' ✅'}`
      } else if (prev) {
        const p = total(team, vPrev, k)
        line += ` · ${pct(v, p)} of ${prevLab}`
        if (fc != null) line += ` · fcst ${n(fc)} (${pct(fc, p)})${p > 0 && fc < p ? ' 🔻' : ''}`
      }
      lines.push(line)
    }
    if (!anyTarget) lines.push(`<i>No ${MON[+cur.slice(5) - 1]} targets set yet — shown vs ${prevLab} closing.</i>`)

    const rank = ses
      .map(e => {
        const l = team.filter(d => d.se === e)
        return { e, pre: total(l, vCur, 'pre'), ms: total(l, vCur, 'ms'), mig: total(l, vCur, 'mig') }
      })
      .sort((a, b) => b.pre - a.pre)
    if (rank.length) {
      lines.push('', '🏆 <b>SE ranking (Prepaid)</b>')
      rank.forEach((r, i) => lines.push(`${i + 1}. ${esc(title(r.e))} – <b>${n(r.pre)}</b> (Msian ${n(r.ms)} · Migrant ${n(r.mig)})`))
    }
    const idle = team.filter(d => ['pre', 'post', 'dev', 'si'].every(k => val(vCur.get(d.key), k) === 0)).length
    if (idle) lines.push(`😴 ${n(idle)} of ${n(team.length)} dealers have no sales yet this month`)
  } else {
    lines.push('', `<i>No dealers found under SS ${esc(ssName)} in the latest file.</i>`)
  }

  const c = (k: string) => n(total(dealers, vCur, k))
  lines.push(
    '',
    `🗺️ <b>Central</b> · ${n(dealers.length)} dealers`,
    `Prepaid <b>${c('pre')}</b> · Msian ${c('ms')} · Migrant ${c('mig')} · Postpaid <b>${c('post')}</b> · Device <b>${c('dev')}</b>`,
  )
  return lines.join('\n')
}
