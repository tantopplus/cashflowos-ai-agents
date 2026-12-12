'use client'
import { useState, useTransition } from 'react'
import Icon from './Icon'
import { askOffice } from '@/app/ask-action'

// The big "Ask anything" box on Home. Read-only AI over the tabs this person can see.
export default function AskBox({ suggestions }: { suggestions: string[] }) {
  const [q, setQ] = useState('')
  const [answer, setAnswer] = useState<{ q: string; a: string; ok: boolean } | null>(null)
  const [pending, start] = useTransition()

  const ask = (text: string) => {
    const question = text.trim()
    if (!question || pending) return
    start(async () => {
      try {
        const r = await askOffice(question)
        setAnswer({ q: question, a: r.answer, ok: r.ok })
        setQ('')
      } catch {
        setAnswer({ q: question, a: 'Could not reach the server. Try again.', ok: false })
      }
    })
  }

  return (
    <div className="ask">
      <form className="ask-box" onSubmit={e => { e.preventDefault(); ask(q) }}>
        <span className="ask-spark"><Icon name="sparkle" size={20} /></span>
        <textarea
          className="ask-input"
          placeholder="Ask anything about your business… e.g. who owes me money?"
          value={q}
          rows={2}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(q) } }}
          disabled={pending}
        />
        <button className="ask-send" type="submit" disabled={pending || !q.trim()} aria-label="Ask">
          {pending ? <span className="ask-dots">•••</span> : <Icon name="send" size={18} />}
        </button>
      </form>

      {suggestions.length ? (
        <div className="ask-chips">
          {suggestions.map(s => (
            <button key={s} type="button" className="chip" onClick={() => ask(s)} disabled={pending}>{s}</button>
          ))}
        </div>
      ) : null}

      {pending ? <p className="ask-thinking">Thinking…</p> : null}
      {answer && !pending ? (
        <div className={`ask-answer${answer.ok ? '' : ' err'}`}>
          <p className="ask-q">{answer.q}</p>
          <p className="ask-a">{answer.a}</p>
        </div>
      ) : null}
    </div>
  )
}
