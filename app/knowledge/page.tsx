import { requireOwner } from '@/lib/auth'
import { listKb, listRules } from '@/lib/knowledge'
import { supabaseConfigured } from '@/lib/supabase'
import Empty from '@/app/_components/Empty'
import KbUploader from './KbUploader'
import { setKbStatus, addKbRule, removeKbRule } from './actions'

export const maxDuration = 300 // reading a big deck can take a few minutes
export const dynamic = 'force-dynamic'

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' })
const STATUS: Record<string, [string, string]> = {
  active: ['in use', 'active'],
  replaced: ['replaced', 'expired'],
  archived: ['set aside', 'expired'],
}

export default async function Knowledge() {
  await requireOwner() // 🔒 private to the owner
  const [docs, rules] = await Promise.all([listKb(), listRules()])
  const live = docs.filter(d => d.status === 'active')

  return (
    <>
      <h1 className="ph">Knowledge Base 📚</h1>
      <p className="cap">
        Teach it your company files once — then just ask, in plain words, here on Home (Ask box) or on Telegram:
        <i> &quot;what&apos;s the price of the S25 Ultra 512GB?&quot;</i>. It answers only from these files and tells you which one.
        On Telegram, send a file with the caption <b>learn</b>. Private to you.
      </p>
      <KbUploader />

      {/* ---- Teaching: what the owner taught it about answers ---- */}
      <p className="rowlabel" style={{ marginTop: 22 }}>What I&apos;ve learned from you{rules.length ? ` (${rules.length})` : ''}</p>
      <div className="agent-card">
        <p className="ac-lastrun" style={{ marginTop: 0 }}>
          It answers short by default — just what you asked. Ask it something, and if the answer isn&apos;t what you
          want, just tell it in chat (Telegram or the Ask box), e.g. <i>&quot;too long, only give me RRP and bundle price&quot;</i>,
          <i> &quot;S25U means S25 Ultra&quot;</i>. It saves that here and follows it from then on. You can also type a rule below.
        </p>
        {rules.length ? (
          <ol className="kb-rules">
            {rules.map(r => (
              <li key={r.id}>
                <span>{r.rule}</span>
                <form action={removeKbRule.bind(null, r.id)}>
                  <button className="btn ghost sm" type="submit" title="Forget this">Remove</button>
                </form>
              </li>
            ))}
          </ol>
        ) : null}
        <form action={addKbRule} className="kb-rule-add">
          <input name="rule" maxLength={300} placeholder='e.g. For prices, show RRP and Postpaid 99 price only, one line each' required />
          <button className="btn" type="submit">Teach</button>
        </form>
      </div>

      <p className="rowlabel" style={{ marginTop: 22 }}>Files it knows{live.length ? ` (${live.length} in use)` : ''}</p>
      {!supabaseConfigured ? (
        <Empty />
      ) : docs.length === 0 ? (
        <div className="empty">Nothing taught yet. Add your first deck — e.g. Device Pricing.</div>
      ) : (
        docs.map(d => {
          const [word, cls] = STATUS[d.status] || STATUS.active
          const replacedBy = d.replaced_by ? docs.find(x => x.id === d.replaced_by)?.title : null
          return (
            <div className={`agent-card${d.status !== 'active' ? ' kb-old' : ''}`} key={d.id}>
              <p className="ac-name">
                <span>{d.title}</span>
                <span className={`pill ${cls}`}>{word}</span>
              </p>
              <p className="ac-role">
                {d.filename} · added {day(d.created_at)} via {d.source === 'telegram' ? 'Telegram' : 'the app'} · {d.chars.toLocaleString('en-MY')} characters read
                {replacedBy ? <> · replaced by <b>{replacedBy}</b></> : null}
              </p>
              {d.summary ? <p className="ac-lastrun">{d.summary}</p> : null}
              {d.topics?.length ? (
                <p className="kb-topics">{d.topics.slice(0, 24).join(' · ')}{d.topics.length > 24 ? ` · +${d.topics.length - 24} more` : ''}</p>
              ) : null}
              <details className="kb-body">
                <summary>See what it read</summary>
                <pre>{d.body.slice(0, 6000)}{d.body.length > 6000 ? '\n…' : ''}</pre>
              </details>
              <form action={setKbStatus.bind(null, d.id, d.status === 'active' ? 'archived' : 'active')} style={{ marginTop: 10 }}>
                <button className="btn ghost sm" type="submit">{d.status === 'active' ? 'Stop using this file' : 'Use this file again'}</button>
              </form>
            </div>
          )
        })
      )}
    </>
  )
}
