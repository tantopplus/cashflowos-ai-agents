'use server'

import { revalidatePath } from 'next/cache'
import { randomUUID } from 'crypto'
import { getCurrentUser } from '@/lib/auth'
import { supabase, supabaseConfigured } from '@/lib/supabase'
import { KB_MAX_BYTES, kbKind, learnFile } from '@/lib/knowledge'

async function owner() {
  const me = await getCurrentUser()
  if (!me || me.role !== 'owner' || me.must_change_password) throw new Error('Only the owner can use the Knowledge Base.')
  return me
}

// Step 1: a one-time upload link straight to private storage (big files skip the server).
export async function startKbUpload(filename: string, mime: string, size: number): Promise<{ ok: boolean; message?: string; path?: string; url?: string }> {
  await owner()
  if (!supabaseConfigured) return { ok: false, message: 'Database not connected.' }
  if (!kbKind(filename, mime)) return { ok: false, message: 'I can read PDF, Excel (.xlsx), CSV, PowerPoint (.pptx) and photos (JPG/PNG).' }
  if (size > KB_MAX_BYTES) return { ok: false, message: 'That file is over 20 MB. Save a smaller version (e.g. "Reduce file size" PDF).' }
  const ext = (filename.match(/\.([a-z0-9]+)$/i)?.[1] || 'bin').toLowerCase()
  const path = `kb/upload-${randomUUID()}.${ext}`
  const { data, error } = await supabase.storage.from('vault').createSignedUploadUrl(path)
  if (error || !data) return { ok: false, message: 'Could not start the upload: ' + (error?.message || 'unknown') }
  return { ok: true, path, url: data.signedUrl }
}

// Step 2: read the uploaded file and remember it.
export async function learnUploaded(path: string, filename: string, mime: string): Promise<{ ok: boolean; message: string }> {
  await owner()
  if (!/^kb\/upload-[0-9a-f-]+\.[a-z0-9]+$/.test(path)) return { ok: false, message: 'Bad upload.' }
  const { data, error } = await supabase.storage.from('vault').download(path)
  if (error || !data) return { ok: false, message: 'The upload did not arrive — try again.' }
  const bytes = Buffer.from(await data.arrayBuffer())
  try {
    const r = await learnFile({ bytes, filename, mime, source: 'app', storagePath: path })
    revalidatePath('/knowledge')
    if (r.status === 'duplicate') {
      await supabase.storage.from('vault').remove([path]) // the upload copy of a file we already have
      return { ok: true, message: `I already know this exact file ("${r.doc.title}").` }
    }
    return {
      ok: true,
      message:
        `Learned "${r.doc.title}" — ${r.doc.topics.length} items.` +
        (r.proposed ? ' It overlaps an older file: approve or reject the replacement in Approvals (or Telegram).' : ''),
    }
  } catch (e: any) {
    return { ok: false, message: String(e?.message || e).slice(0, 300) }
  }
}

// Owner's own switch: stop using a file in answers, or use it again. Nothing is deleted.
export async function setKbStatus(id: number, status: 'active' | 'archived'): Promise<void> {
  await owner()
  await supabase.from('kb_docs').update({ status, ...(status === 'active' ? { replaced_by: null } : {}) }).eq('id', id)
  revalidatePath('/knowledge')
}

// Teaching: the owner's own rules for how answers should look / what words mean.
export async function addKbRule(formData: FormData): Promise<void> {
  await owner()
  const { addRule } = await import('@/lib/knowledge')
  await addRule(String(formData.get('rule') || ''), 'app')
  revalidatePath('/knowledge')
}
export async function removeKbRule(id: number): Promise<void> {
  await owner()
  const { removeRule } = await import('@/lib/knowledge')
  await removeRule(id)
  revalidatePath('/knowledge')
}
