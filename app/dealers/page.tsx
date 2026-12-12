import { redirect } from 'next/navigation'
import { requireUser, can } from '@/lib/auth'
import { ovConfigured } from '@/lib/ov'
import type { TabKey } from '@/lib/tabs'
import DealerFrame from '@/app/_components/DealerFrame'

export const dynamic = 'force-dynamic'

// ONE Victory screens: ?tab=perf | ov | trend | prof | admin
const NEED: Record<string, { key: TabKey; edit?: boolean; title: string }> = {
  perf: { key: 'perf', title: 'Performance' },
  ov: { key: 'onevictory', title: 'ONE Victory' },
  trend: { key: 'trend', title: '12-Month Trend' },
  prof: { key: 'profiles', title: 'Dealer Profiles' },
  admin: { key: 'perf', edit: true, title: 'Dealer Admin' },
}

export default async function Dealers({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const me = await requireUser()
  const tab = (await searchParams).tab || 'perf'
  const need = NEED[tab]
  if (!need || !can(me, need.key, need.edit ? 'edit' : 'view')) redirect('/?denied=1')
  if (!ovConfigured()) {
    return <div className="banner warn">The ONE Victory database isn&apos;t connected on this server yet.</div>
  }
  return <DealerFrame tab={tab} tall />
}
