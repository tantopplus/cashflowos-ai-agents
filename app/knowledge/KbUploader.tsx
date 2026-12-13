'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { startKbUpload, learnUploaded } from './actions'

export default function KbUploader() {
  const input = useRef<HTMLInputElement>(null)
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function go(file: File) {
    setBusy(true)
    setMsg({ ok: true, text: `Uploading ${file.name}…` })
    try {
      const mime = file.type || ''
      const s = await startKbUpload(file.name, mime, file.size)
      if (!s.ok || !s.url || !s.path) { setMsg({ ok: false, text: s.message || 'Upload failed.' }); return }
      const body = new FormData()
      body.append('cacheControl', '3600')
      body.append('', file)
      const up = await fetch(s.url, { method: 'PUT', body, headers: { 'x-upsert': 'false' } })
      if (!up.ok) { setMsg({ ok: false, text: `Upload failed (${up.status}).` }); return }
      setMsg({ ok: true, text: `Reading ${file.name}… a big deck can take a minute or two. Keep this page open.` })
      const r = await learnUploaded(s.path, file.name, mime)
      setMsg({ ok: r.ok, text: r.message })
      router.refresh()
    } catch (e: any) {
      setMsg({ ok: false, text: 'Something went wrong: ' + String(e?.message || e) })
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <div className="kb-upload">
      <input
        ref={input}
        type="file"
        accept=".pdf,.xlsx,.csv,.pptx,.jpg,.jpeg,.png,.webp,application/pdf,image/*"
        disabled={busy}
        onChange={e => { const f = e.target.files?.[0]; if (f) go(f) }}
        hidden
      />
      <button className="btn" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? 'Working…' : '＋ Teach a file'}
      </button>
      <span className="cap" style={{ margin: 0 }}>PDF, Excel, CSV, PowerPoint or a photo · up to 20 MB</span>
      {msg ? <p className={msg.ok ? 'kb-msg' : 'kb-msg err'}>{msg.text}</p> : null}
    </div>
  )
}
