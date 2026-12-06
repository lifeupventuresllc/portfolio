import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { verifyAdmin } from '@/lib/admin-auth'
import { generateCaption } from '@/lib/content-ai'
import { nextSlots, type Cadence } from '@/lib/content-scheduler'

const VALID_PLATFORMS = ['instagram', 'tiktok', 'both']
const MAX_FILE_BYTES = 200 * 1024 * 1024 // 200MB — Reels/TikTok clips run a few minutes at most

// Bulk upload: N videos + one one-line note each -> N scheduled_posts rows,
// captioned by Claude and spread across the platform's cadence automatically.
// content-videos must be a PUBLIC bucket — Instagram/TikTok's publish APIs fetch
// media_url server-side at actual publish time, which can be days after upload,
// so a private-bucket signed URL (which expires) would break scheduled posts.
export async function POST(request: NextRequest) {
  const admin = await verifyAdmin()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const svc = createServiceClient()

  const form = await request.formData()
  const files = form.getAll('files').filter((f): f is File => typeof f !== 'string')
  const platform = String(form.get('platform') || 'instagram')
  let notes: string[] = []
  try { notes = JSON.parse(String(form.get('notes') || '[]')) } catch { notes = [] }

  if (!files.length) return NextResponse.json({ error: 'No video files received.' }, { status: 400 })
  if (!VALID_PLATFORMS.includes(platform)) return NextResponse.json({ error: 'Invalid platform.' }, { status: 400 })
  for (const f of files) {
    if (f.size > MAX_FILE_BYTES) return NextResponse.json({ error: `${f.name} is too large (max 200MB).` }, { status: 400 })
  }

  const { data: settings } = await svc.from('content_settings').select('caption_template, cadence').limit(1).maybeSingle()
  const template = settings?.caption_template || ''
  const cadence = (settings?.cadence || {}) as Cadence
  const cadenceKey = platform === 'both' ? 'instagram' : platform
  const slots = nextSlots(cadenceKey, files.length, cadence)

  const batchId = crypto.randomUUID()
  const created: unknown[] = []

  for (let i = 0; i < files.length; i++) {
    const file = files[i]
    const note = (notes[i] || '').trim()
    const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4'
    const path = `${batchId}/${i}-${Date.now()}.${ext}`
    const buf = Buffer.from(await file.arrayBuffer())

    const { error: upErr } = await svc.storage.from('content-videos').upload(path, buf, { contentType: file.type || 'video/mp4', upsert: false })
    if (upErr) {
      created.push({ error: `Upload failed for ${file.name}: ${upErr.message}` })
      continue
    }
    const { data: pub } = svc.storage.from('content-videos').getPublicUrl(path)

    const generated = note ? await generateCaption(note, template) : null
    const caption = generated ? `${generated.hook}\n\n${generated.caption}\n\n${generated.cta}` : (note || file.name)
    const hashtags = generated ? generated.hashtags.join(' ') : ''

    const { data: row, error: insErr } = await svc.from('scheduled_posts').insert({
      platform,
      content_type: 'reel',
      caption,
      hashtags,
      media_url: pub.publicUrl,
      scheduled_at: slots[i].toISOString(),
      status: 'scheduled',
      batch_id: batchId,
      source_note: note || null,
    }).select().single()

    created.push(insErr ? { error: insErr.message, file: file.name } : row)
  }

  return NextResponse.json({ posts: created, batch_id: batchId })
}
