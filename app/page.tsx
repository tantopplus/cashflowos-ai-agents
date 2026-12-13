import Link from 'next/link'
import { getRecords, getFunnel, rm } from '@/lib/records'
import { supabase, supabaseConfigured } from '@/lib/supabase'
import { requireUser, can } from '@/lib/auth'
import { TAB_DEFS, type TabKey, type IconName } from '@/lib/tabs'
import FunnelBar from '@/app/_components/FunnelBar'
import Stat from '@/app/_components/Stat'
import AskBox from '@/app/_components/AskBox'
import Icon from '@/app/_components/Icon'
import DealerFrame from '@/app/_components/DealerFrame'
import { ovConfigured } from '@/lib/ov'

export const dynamic = 'force-dynamic'

// Count of proposals still waiting on a human YES.
async function proposedCount(): Promise<number> {
  if (!supabaseConfigured) return 0
  const { count, error } = await supabase
    .from('agent_actions')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'proposed')
  if (error) return 0
  return count ?? 0
}

// The colourful shortcut cards — one per tab, shown only if the person can open it.
const CARDS: { key: TabKey; tone: string; blurb: string }[] = [
  { key: 'cash-in', tone: 'blue', blurb: 'Money coming in — paid vs still waiting.' },
  { key: 'cash-out', tone: 'orange', blurb: 'Spending and receipts the robot filed.' },
  { key: 'leads', tone: 'violet', blurb: 'Your pipeline, from new lead to closed.' },
  { key: 'customers', tone: 'green', blurb: 'Who you work with and who owes what.' },
  { key: 'tasks', tone: 'teal', blurb: "What's due today, this week and next." },
  { key: 'content', tone: 'pink', blurb: 'Posts drafted, scheduled and live.' },
  { key: 'approvals', tone: 'amber', blurb: 'Robot requests waiting for a YES.' },
  { key: 'vault', tone: 'indigo', blurb: 'Every receipt and document, filed.' },
  { key: 'employees', tone: 'slate', blurb: 'Your AI team and what each one does.' },
]

const SUGGEST: { key: TabKey; q: string }[] = [
  { key: 'perf', q: 'Which dealers are close to unlock?' },
  { key: 'cash-in', q: 'Who owes me money?' },
  { key: 'tasks', q: "What's due this week?" },
  { key: 'leads', q: 'How is my pipeline?' },
  { key: 'cash-out', q: 'How much did we spend this month?' },
  { key: 'content', q: "What's scheduled to post?" },
]

function greeting(): string {
  const h = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kuala_Lumpur' }))
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

export default async function Home({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const me = await requireUser()
  const denied = (await searchParams).denied === '1'
  const firstName = me.display_name.split(' ')[0]
  const tabByKey = Object.fromEntries(TAB_DEFS.map(t => [t.key, t]))
  const cards = CARDS.filter(c => can(me, c.key, 'view'))
  const suggestions = SUGGEST.filter(s => can(me, s.key, 'view')).map(s => s.q).slice(0, 4)
  const showNumbers = can(me, 'dashboard', 'view')
  const showDealers = can(me, 'perf', 'view') && ovConfigured()

  let numbers: React.ReactNode = null
  if (showNumbers) {
    const [rows, waiting] = await Promise.all([getRecords(), proposedCount()])
    const funnel = getFunnel(rows)
    const sum = (cat: string, statuses?: string[]) =>
      rows
        .filter(r => r.category === cat && (!statuses || statuses.includes((r.status || '').toLowerCase())))
        .reduce((s, r) => s + Number(r.amount || 0), 0)
    const cashIn = sum('cash_in')
    const cashOut = sum('cash_out')
    const owed = sum('cash_in', ['waiting', 'overdue', 'unpaid', 'pending'])
    numbers = (
      <>
        <p className="rowlabel section-gap">Your business at a glance</p>
        <FunnelBar funnel={funnel} />
        <div className="grid">
          <Stat label="Cash In" value={rm(cashIn)} />
          <Stat label="Cash Out" value={rm(cashOut)} />
          <Stat label="Net" value={rm(cashIn - cashOut)} />
          <Stat label="Who Owes Me" value={rm(owed)} />
          <Stat label="Needs a YES" value={waiting} yes={waiting > 0} href={can(me, 'approvals', 'view') ? '/approvals' : undefined} />
        </div>
      </>
    )
  }

  return (
    <div className="home">
      {denied ? <div className="banner warn">You don&apos;t have access to that part of the office. Ask the owner if you need it.</div> : null}

      <header className="hero">
        <h1>{greeting()}, <span>{firstName}</span></h1>
        <p>{showDealers ? 'Here’s how your dealers are doing.' : 'What would you like to work on today?'}</p>
      </header>

      <AskBox suggestions={suggestions} />

      {showDealers ? (
        <>
          <p className="rowlabel section-gap center">Dealer performance</p>
          <DealerFrame tab="perf" />
        </>
      ) : null}

      {showDealers ? null : cards.length ? (
        <>
          <p className="rowlabel section-gap center">Jump back in</p>
          <div className="cards">
            {cards.map(c => {
              const t = tabByKey[c.key]
              return (
                <Link key={c.key} href={t.href} className={`tcard ${c.tone}`}>
                  <span className="tcard-ico"><Icon name={t.icon as IconName} size={20} /></span>
                  <b>{t.label}</b>
                  <small>{c.blurb}</small>
                </Link>
              )
            })}
          </div>
        </>
      ) : (
        <div className="empty section-gap">
          You&apos;re signed in, but the owner hasn&apos;t given you access to any tabs yet. Ask them to tick what you need in the Admin tab.
        </div>
      )}

      {numbers}
    </div>
  )
}
