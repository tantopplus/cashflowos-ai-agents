import 'server-only'
import Anthropic from '@anthropic-ai/sdk'
import { createHash } from 'crypto'
import { supabase, supabaseConfigured } from './supabase'
import { proposeAndNotify } from './actions'
import { unzip } from './zip'

// The Knowledge Base agent. The owner teaches it files (product decks, price
// lists, photos of posters). It reads each file ONCE, keeps the full text, and
// answers plain-language questions from it ("what's the price of xx model?").
//   🟢 reading + remembering a new file, answering questions (read-only)
//   🟡 when a new file overlaps an older one, it ASKS before setting the old one
//      aside — and even then the old file is kept (status 'replaced'), never deleted
//   🔴 it never deletes files and never shares them with anyone but the owner

export const KB_MAX_BYTES = 20 * 1024 * 1024
const READ_MODEL = 'claude-opus-5-5'

export type KbDoc = {
  id: number; title: string; filename: string; mime: string | null; kind: string | null
  summary: string | null; topics: string[]; body: string; chars: number
  status: 'active' | 'replaced' | 'archived'; replaced_by: number | null; source: string | null; created_at: string
}

export function kbKind(filename: string, mime: string): 'pdf' | 'image' | 'xlsx' | 'csv' | 'pptx' | null {
  const f = filename.toLowerCase()
  const m = (mime || '').toLowerCase()
  if (m === 'application/pdf' || f.endsWith('.pdf')) return 'pdf'
  if (/^image\/(jpeg|png|webp|gif)$/.test(m) || /\.(jpe?g|png|webp|gif)$/.test(f)) return 'image'
  if (f.endsWith('.xlsx') || m.includes('spreadsheetml')) return 'xlsx'
  if (f.endsWith('.csv') || m === 'text/csv') return 'csv'
  if (f.endsWith('.pptx') || m.includes('presentationml')) return 'pptx'
  return null
}
const imageMime = (filename: string, mime: string) => {
  if (/^image\/(jpeg|png|webp|gif)$/.test(mime)) return mime
  const f = filename.toLowerCase()
  return f.endsWith('.png') ? 'image/png' : f.endsWith('.webp') ? 'image/webp' : f.endsWith('.gif') ? 'image/gif' : 'image/jpeg'
}

// ---------------------------------------------------------------- file → text
const xmlText = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&')

function colIndex(ref: string): number {
  const letters = ref.replace(/\d+/g, '')
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

export function xlsxToText(buf: Buffer): string {
  const files = unzip(buf, n => n === 'xl/sharedStrings.xml' || n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
  const shared: string[] = []
  const ss = files.get('xl/sharedStrings.xml')?.toString('utf8') || ''
  for (const si of ss.match(/<si>[\s\S]*?<\/si>/g) || []) {
    shared.push(xmlText((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('')))
  }
  const rels = new Map<string, string>()
  for (const r of (files.get('xl/_rels/workbook.xml.rels')?.toString('utf8') || '').match(/<Relationship [^>]+>/g) || []) {
    const id = r.match(/Id="([^"]+)"/)?.[1], target = r.match(/Target="([^"]+)"/)?.[1]
    if (id && target) rels.set(id, 'xl/' + target.replace(/^\/?xl\//, ''))
  }
  const sheets: { name: string; path: string }[] = []
  for (const s of (files.get('xl/workbook.xml')?.toString('utf8') || '').match(/<sheet [^>]+>/g) || []) {
    const name = xmlText(s.match(/name="([^"]+)"/)?.[1] || 'Sheet')
    const rid = s.match(/r:id="([^"]+)"/)?.[1] || ''
    const path = rels.get(rid)
    if (path) sheets.push({ name, path })
  }
  if (!sheets.length) for (const k of files.keys()) if (k.startsWith('xl/worksheets/')) sheets.push({ name: k.split('/').pop()!, path: k })

  const parts: string[] = []
  for (const sh of sheets) {
    const xml = files.get(sh.path)?.toString('utf8')
    if (!xml) continue
    const grid: string[][] = []
    for (const row of xml.match(/<row[^>]*>[\s\S]*?<\/row>/g) || []) {
      const cells: string[] = []
      for (const c of row.match(/<c [^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []) {
        const ref = c.match(/r="([A-Z]+)\d+"/)?.[1]
        const t = c.match(/ t="([^"]+)"/)?.[1]
        let v = c.match(/<v>([\s\S]*?)<\/v>/)?.[1]
        if (t === 's' && v != null) v = shared[+v]
        else if (t === 'inlineStr') v = (c.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(x => x.replace(/<[^>]+>/g, '')).join('')
        if (v == null) continue
        const i = ref ? colIndex(ref) : cells.length
        while (cells.length < i) cells.push('')
        cells[i] = xmlText(String(v)).replace(/\s+/g, ' ').replace(/\|/g, '/').trim()
      }
      if (cells.some(x => x)) grid.push(cells)
    }
    // Keep only columns that have something in them (sheets often pad hundreds of blanks).
    const used = new Set<number>()
    for (const r of grid) r.forEach((v, i) => { if (v) used.add(i) })
    const cols = [...used].sort((a, b) => a - b)
    const rows = grid.map(r => '| ' + cols.map(i => r[i] || '').join(' | ') + ' |')
    if (rows.length) parts.push(`## Sheet: ${sh.name}\n${rows.join('\n')}`)
  }
  return parts.join('\n\n')
}

export function csvToTable(csv: string): string {
  const out: string[] = []
  for (const line of csv.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!line.trim()) continue
    const cells: string[] = []
    let cur = '', q = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (ch === '"') q = false; else cur += ch }
      else if (ch === '"') q = true
      else if (ch === ',') { cells.push(cur); cur = '' }
      else cur += ch
    }
    cells.push(cur)
    out.push(cells.length > 1 ? '| ' + cells.map(c => c.trim().replace(/\|/g, '/')).join(' | ') + ' |' : line)
  }
  return out.join('\n')
}

export function pptxToText(buf: Buffer): string {
  const files = unzip(buf, n => /^ppt\/slides\/slide\d+\.xml$/.test(n))
  const slides = [...files.entries()].sort((a, b) => +a[0].match(/(\d+)\.xml$/)![1] - +b[0].match(/(\d+)\.xml$/)![1])
  return slides
    .map(([name, xml], i) => {
      const paras = (xml.toString('utf8').match(/<a:p>[\s\S]*?<\/a:p>/g) || [])
        .map(p => xmlText((p.match(/<a:t>([\s\S]*?)<\/a:t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('')).trim())
        .filter(Boolean)
      return paras.length ? `## Slide ${i + 1}\n${paras.join('\n')}` : ''
    })
    .filter(Boolean)
    .join('\n\n')
}

// ------------------------------------------------------------- Claude reading
const HEADER_RULES =
  'Start your reply with exactly these three lines, then a line with only ===, then the content:\n' +
  'TITLE: a short name for this file (e.g. "Device Pricing – Dec 2026")\n' +
  'SUMMARY: one sentence on what it covers and any effective date / validity shown\n' +
  'ITEMS: the main products / models / plans it covers, separated by ";" (max 80)\n'

async function askClaude(content: Anthropic.ContentBlockParam[]): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim()
  if (!apiKey) throw new Error('The AI is not connected (ANTHROPIC_API_KEY is missing).')
  const client = new Anthropic({ apiKey })
  const params: any = {
    model: READ_MODEL,
    max_tokens: 64000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low' },
    messages: [{ role: 'user', content }],
  }
  const msg: any = await client.beta.messages.stream(params).finalMessage()
  if (msg.stop_reason === 'refusal') throw new Error('The AI declined to read this file.')
  return (msg.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim()
}

function parseReply(reply: string, fallbackTitle: string) {
  const [head, ...rest] = reply.split(/^===\s*$/m)
  const get = (k: string) => head.match(new RegExp(`^${k}:\\s*(.+)$`, 'mi'))?.[1]?.trim() || ''
  const items = get('ITEMS').split(';').map(s => s.trim()).filter(Boolean).slice(0, 80)
  return { title: get('TITLE') || fallbackTitle, summary: get('SUMMARY'), topics: items, body: rest.join('===').trim() }
}

export async function readFile(bytes: Buffer, filename: string, mime: string) {
  const kind = kbKind(filename, mime)
  if (!kind) throw new Error('I can read PDF, Excel (.xlsx), CSV, PowerPoint (.pptx) and photos (JPG/PNG).')
  const baseTitle = filename.replace(/\.[^.]+$/, '')

  if (kind === 'pdf' || kind === 'image') {
    const block: any =
      kind === 'pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: bytes.toString('base64') } }
        : { type: 'image', source: { type: 'base64', media_type: imageMime(filename, mime), data: bytes.toString('base64') } }
    const reply = await askClaude([
      block,
      {
        type: 'text',
        text:
          `This is a company file called "${filename}" (a product deck, price list or similar). ` +
          'Transcribe EVERYTHING useful into clean Markdown so it can be searched later: every product/model, ' +
          'variant (storage, colour), price, plan, promo, condition and date — copy numbers EXACTLY as shown, ' +
          'never round or guess. Use Markdown tables for tabular data (one row per model/variant) and a heading ' +
          'per page/section. Describe charts or pictures only if they carry information. Skip decoration.\n\n' +
          HEADER_RULES,
      },
    ])
    const p = parseReply(reply, baseTitle)
    if (!p.body) throw new Error('I could not read any text from that file.')
    return { kind, ...p }
  }

  const text0 = kind === 'csv' ? csvToTable(bytes.toString('utf8')) : kind === 'xlsx' ? xlsxToText(bytes) : pptxToText(bytes)
  const text = text0.slice(0, 2_000_000) // a 2M-character cap keeps one giant sheet from swamping the database
  if (!text.trim())
    throw new Error(kind === 'pptx' ? 'No text found in those slides — they may be pictures. Save the deck as PDF and send that instead.' : 'That file looks empty.')
  const reply = await askClaude([
    {
      type: 'text',
      text: `Here is the text of a company file called "${filename}". Don't transcribe it — only reply with the three header lines and ===.\n\n${HEADER_RULES}\n<<<FILE\n${text.slice(0, 150_000)}\nFILE>>>`,
    },
  ])
  const p = parseReply(reply, baseTitle)
  return { kind, title: p.title, summary: p.summary, topics: p.topics, body: text }
}

// ------------------------------------------------------------ learn + overlap
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '')

export type LearnResult =
  | { status: 'learned'; doc: KbDoc; overlap: { id: number; title: string; created_at: string; shared: string[] }[]; proposed: boolean }
  | { status: 'duplicate'; doc: { id: number; title: string } }

export async function learnFile(opts: {
  bytes: Buffer; filename: string; mime: string; source: 'app' | 'telegram'; storagePath?: string | null; chatId?: string | number | null
}): Promise<LearnResult> {
  if (!supabaseConfigured) throw new Error('The database is not connected.')
  const sha256 = createHash('sha256').update(opts.bytes).digest('hex')
  const { data: same } = await supabase.from('kb_docs').select('id,title').eq('sha256', sha256).maybeSingle()
  if (same) return { status: 'duplicate', doc: same as any }

  const r = await readFile(opts.bytes, opts.filename, opts.mime)
  let storagePath = opts.storagePath ?? null
  if (!storagePath) {
    const ext = (opts.filename.match(/\.([a-z0-9]+)$/i)?.[1] || 'bin').toLowerCase()
    const path = `kb/${sha256}.${ext}`
    const { error } = await supabase.storage.from('vault').upload(path, opts.bytes, { contentType: opts.mime || 'application/octet-stream', upsert: true })
    if (!error) storagePath = path
  }
  const { data: doc, error } = await supabase
    .from('kb_docs')
    .insert({
      title: r.title.slice(0, 200), filename: opts.filename.slice(0, 200), mime: opts.mime, kind: r.kind, sha256,
      storage_path: storagePath, summary: r.summary.slice(0, 600), topics: r.topics, body: r.body, chars: r.body.length, source: opts.source,
    })
    .select('*')
    .single()
  if (error || !doc) throw new Error('Could not save what I read: ' + (error?.message || 'unknown'))

  // 🟡 Overlap check against every other ACTIVE file.
  const { data: others } = await supabase.from('kb_docs').select('id,title,topics,created_at').eq('status', 'active').neq('id', doc.id)
  const mine = new Map((r.topics as string[]).map(t => [key(t), t]))
  const overlap: { id: number; title: string; created_at: string; shared: string[] }[] = []
  for (const o of others ?? []) {
    const theirs = new Set(((o.topics as string[]) || []).map(key))
    const shared = [...mine.entries()].filter(([k]) => k && theirs.has(k)).map(([, v]) => v)
    const ratio = shared.length / Math.max(1, Math.min(mine.size, theirs.size))
    const sameTitle = key(o.title.replace(/\d{4}|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec/gi, '')) === key(r.title.replace(/\d{4}|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec/gi, ''))
    if ((shared.length >= 3 && ratio >= 0.3) || (sameTitle && shared.length >= 1)) overlap.push({ id: o.id, title: o.title, created_at: o.created_at, shared })
  }

  let proposed = false
  const chatId = opts.chatId ?? process.env.OWNER_CHAT_ID?.trim()
  if (overlap.length && chatId) {
    const esc = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
    const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' })
    const lines = overlap.map(o => `• <b>${esc(o.title)}</b> (added ${day(o.created_at)}) — ${o.shared.length} items in both, e.g. ${esc(o.shared.slice(0, 4).join(', '))}`)
    const row = await proposeAndNotify({
      agentKey: 'kb-replace',
      idempotencyKey: `kb-replace:${doc.id}`,
      payload: { new_id: doc.id, new_title: doc.title, old_ids: overlap.map(o => o.id), old_titles: overlap.map(o => o.title), text: `Replace ${overlap.map(o => o.title).join(', ')} with ${doc.title}` },
      chatId,
      expiresInH: 24 * 7,
      text:
        `📚 The new file <b>${esc(doc.title)}</b> looks like it covers the same things as:\n${lines.join('\n')}\n\n` +
        `<b>Replace the old one with the new one?</b>\n✅ Approve = answers use only the new file (the old file is kept aside, not deleted).\n❌ Reject = keep both; I'll quote the newest and mention the older one.`,
    })
    proposed = !!row
  }
  return { status: 'learned', doc: doc as KbDoc, overlap, proposed }
}

// 🟡 Executor body (after the owner's YES): set the old files aside. Never deletes.
export async function retireDocs(newId: number, oldIds: number[]): Promise<{ kind: 'kb_replaced'; count: number; titles: string[]; new_title: string }> {
  const ids = oldIds.map(Number).filter(n => n > 0 && n !== Number(newId))
  const { data: nu } = await supabase.from('kb_docs').select('title').eq('id', newId).maybeSingle()
  const { data, error } = await supabase
    .from('kb_docs')
    .update({ status: 'replaced', replaced_by: newId })
    .in('id', ids)
    .eq('status', 'active')
    .select('title')
  if (error) throw new Error(error.message)
  return { kind: 'kb_replaced', count: data?.length || 0, titles: (data ?? []).map((d: any) => d.title), new_title: nu?.title || 'the new file' }
}

// ------------------------------------------------------------------- search
const STOP = new Set(
  'a an the is are was were be of for to in on at by and or with what whats which who how much many does do did can could please tell me show give find about this that there i my our you your it its rm price prices cost harga berapa'.split(' '),
)
function tokens(s: string): string[] {
  const out: string[] = []
  for (const w of s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ')) {
    if (!w) continue
    out.push(w)
    const parts = w.match(/[a-z]+|\d+/g)
    if (parts && parts.length > 1) out.push(...parts)
  }
  return out
}

type Chunk = { doc: KbDoc; text: string; toks: Set<string>; flat: string }
function chunkDoc(doc: KbDoc): Chunk[] {
  const day = new Date(doc.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' })
  const label = `[File: ${doc.title} · added ${day}${doc.status !== 'active' ? ' · OLD, replaced' : ''}]`
  const out: Chunk[] = []
  let heading = '', tableHead = '', buf: string[] = [], size = 0
  const flush = () => {
    if (!buf.length) return
    const text = [label, heading, tableHead && !buf[0].startsWith(tableHead) ? tableHead : '', ...buf].filter(Boolean).join('\n')
    out.push({ doc, text, toks: new Set(tokens(text)), flat: text.toLowerCase().replace(/[^a-z0-9]+/g, '') })
    buf = []; size = 0
  }
  const lines = doc.body.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trimEnd()
    if (!l.trim()) continue
    if (/^#{1,6}\s/.test(l)) { flush(); heading = l; tableHead = ''; continue }
    if (/^\|[\s:|-]+\|$/.test(l)) continue // table separator row
    if (l.startsWith('|') && !(lines[i - 1] || '').trim().startsWith('|')) { flush(); tableHead = l }
    buf.push(l); size += l.length
    if (size > 900) flush()
  }
  flush()
  return out
}

export async function searchKnowledge(query: string, maxChars = 12_000) {
  if (!supabaseConfigured) return { status: 'error', message: 'Database not connected.' }
  const { data } = await supabase.from('kb_docs').select('*').eq('status', 'active').order('created_at', { ascending: false })
  const docs = (data ?? []) as KbDoc[]
  if (!docs.length) return { status: 'empty', message: 'Nothing has been taught yet. Upload a file on the Knowledge tab, or send it to the bot with the caption "learn".' }
  const files = docs.map(d => ({ title: d.title, added: d.created_at.slice(0, 10), summary: d.summary }))

  const chunks = docs.flatMap(chunkDoc)
  const q = [...new Set(tokens(query).filter(t => !STOP.has(t)))]
  const df = new Map<string, number>()
  for (const t of q) df.set(t, chunks.filter(c => c.toks.has(t)).length)
  const w = (t: string) => (df.get(t) ? Math.log(1 + chunks.length / df.get(t)!) : 0)
  const words = query.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(x => x && !STOP.has(x))
  const scored = chunks
    .map((c, i) => {
      let s = 0
      for (const t of q) if (c.toks.has(t)) s += w(t)
      for (let k = 0; k + 1 < words.length; k++) if (c.flat.includes(words[k] + words[k + 1])) s += 2 // "galaxy s25" ≈ "GalaxyS25"
      return { c, s, i }
    })
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s || +new Date(b.c.doc.created_at) - +new Date(a.c.doc.created_at) || a.i - b.i)

  const picked: string[] = []
  let used = 0
  for (const x of scored) {
    if (used + x.c.text.length > maxChars) break
    picked.push(x.c.text); used += x.c.text.length
  }
  return { status: picked.length ? 'ok' : 'no_match', files, results: picked, note: picked.length ? undefined : 'No passage matched those words — try other words, or check the file list.' }
}

export async function listKb(): Promise<KbDoc[]> {
  if (!supabaseConfigured) return []
  const { data } = await supabase.from('kb_docs').select('id,title,filename,mime,kind,summary,topics,chars,status,replaced_by,source,created_at,body').order('created_at', { ascending: false })
  return (data ?? []) as KbDoc[]
}

export const KB_TOOL = {
  name: 'search_knowledge',
  description:
    "Search the owner's Knowledge Base — the company files they taught (product decks, device pricing, plans, promos). " +
    'Use for any question about a product, model, price, plan, spec or promo, e.g. "price of iPhone 17 Pro 256GB", "what plans come with the S25?". ' +
    'Pass the key words (model names, plan names). Returns matching passages with the file name and date.',
  input_schema: {
    type: 'object' as const,
    properties: { query: { type: 'string', description: 'Key words to look for, e.g. "iphone 17 pro 256gb price".' } },
    required: ['query'],
  },
}
export const KB_PROMPT =
  'KNOWLEDGE BASE: for product / model / price / plan / promo questions call search_knowledge (try again with ' +
  'different words if nothing matches). Answer ONLY from what it returns — quote prices exactly, never guess a price; ' +
  "if it isn't there, say you couldn't find it in the files. If two files disagree, give the newest.\n" +
  'KEEP KB ANSWERS SHORT: give ONLY what was asked — usually 1–4 lines, e.g. "iPhone 17 Pro 256GB: RRP RM5,899 · ' +
  'with Postpaid 99 RM4,499". No tables, no other models, no background, unless asked. End with the source in ' +
  'brackets, e.g. "(Device Pricing – Jan)". If the question is vague and many items match, list at most 5 and ask which one.\n' +
  'TEACHING: when the owner tells you how they want these answers ("too long", "next time only show…", "always ' +
  'include…") or corrects a term or fact ("S25U means S25 Ultra", "that price is wrong, it is…"), call teach_knowledge ' +
  'with ONE short clear instruction, then answer again following it.\n'

// ---------------------------------------------------------------- teaching
export type KbRule = { id: number; rule: string; source: string | null; created_at: string }

export async function listRules(): Promise<KbRule[]> {
  if (!supabaseConfigured) return []
  const { data } = await supabase.from('kb_rules').select('*').order('created_at', { ascending: true }).limit(60)
  return (data ?? []) as KbRule[]
}

export async function addRule(rule: string, source: 'chat' | 'app' | 'telegram'): Promise<KbRule | null> {
  const r = rule.replace(/\s+/g, ' ').trim().slice(0, 300)
  if (!r || !supabaseConfigured) return null
  const { data } = await supabase.from('kb_rules').insert({ rule: r, source }).select('*').single()
  return (data as KbRule) ?? null
}

export async function removeRule(id: number): Promise<void> {
  await supabase.from('kb_rules').delete().eq('id', id)
}

// The full KB block for the owner's system prompt: the defaults + everything they taught.
// Their rules come LAST and win over the defaults.
export async function kbPrompt(): Promise<string> {
  let rules: KbRule[] = []
  try { rules = await listRules() } catch {}
  return (
    KB_PROMPT +
    (rules.length
      ? "THE OWNER'S OWN RULES for Knowledge Base answers (follow these; they override the defaults above):\n" +
        rules.map((r, i) => `${i + 1}. ${r.rule}`).join('\n') + '\n'
      : '')
  )
}

export const KB_TEACH_TOOL = {
  name: 'teach_knowledge',
  description:
    "Save the owner's teaching for the Knowledge Base: how they want answers (length, which fields, layout), a short " +
    'form or nickname (e.g. "S25U = Samsung Galaxy S25 Ultra", "PP99 = Postpaid 99"), or a correction. Use when the ' +
    'owner says things like "too long", "just give me the price", "next time also show the bundle price", or corrects you. ' +
    'Write it as ONE short instruction in plain English.',
  input_schema: {
    type: 'object' as const,
    properties: { rule: { type: 'string', description: 'e.g. "For price questions, show only RRP and the Postpaid 99 price, one line per variant."' } },
    required: ['rule'],
  },
}
