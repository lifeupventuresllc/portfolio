import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { igPublish, igRefresh, type IgKind } from '@/lib/mm/instagram'
import { coldCapFor, laDay, shouldPauseCold } from '@/lib/mm/engine'
import { nextOpenSlot, refillQueue } from '@/lib/mm/content'
import { readResearch, runResearch } from '@/lib/mm/research'
import { capHashtags } from '@/lib/mm/voice'
import { ttRun } from '@/lib/mm/tiktok'
import { weeklyRun } from '@/lib/mm/report'
import { sendWeeklyReport } from '@/lib/email'
import { fillStories } from '@/lib/mm/stories'
import { bufferReady, bufferRun } from '@/lib/mm/buffer'

export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store' // never answer from a saved copy (accounts list went stale)
export const revalidate = 0
export const maxDuration = 300

// Marketing Machine heartbeat — called hourly by Supabase pg_cron (Vercel's own
// crons only run once a day on this plan). Safe to call any time; idempotent.
// 1) publish due reels/stories/feed posts per Instagram account
// 2) keep Instagram tokens fresh (they die after 60 days)
// 3) cold outreach safety: auto-pause on bad replies, grow the daily cap slowly
export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET || req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const svc = createServiceClient()
  const now = new Date()
  const out: Record<string, unknown> = { at: now.toISOString() }

  const { data: settings, error: setErr } = await svc.from('mm_settings').select('*').eq('id', 1).maybeSingle()
  if (setErr || !settings) return NextResponse.json({ ...out, ready: false, note: 'Run SQL 055 first.' })

  // ---- 1. publish ----
  const started = Date.now()
  // A run that timed out mid-publish leaves rows in 'publishing' — give them back.
  // Mark failed (not re-queued): Instagram may already have published it, and a repeat post is worse than a missed one.
  await svc.from('scheduled_posts').update({ status: 'failed', error_message: 'Timed out while posting — check Instagram; re-add if it is not there' }).eq('status', 'publishing').not('account', 'is', null).lt('claimed_at', new Date(now.getTime() - 20 * 60000).toISOString())
  const { data: due } = await svc.from('scheduled_posts').select('*').eq('status', 'scheduled').not('account', 'is', null).lte('scheduled_at', now.toISOString()).order('scheduled_at').limit(10)
  const { data: accts } = await svc.from('social_accounts').select('*').eq('platform', 'instagram').eq('active', true).eq('api', 'instagram')
  const byHandle = new Map((accts || []).map((a) => [String(a.handle), a]))
  const published: string[] = [], failed: string[] = []
  for (const post of due || []) {
    if (Date.now() - started > 150e3) break // leave time to finish; the rest go next run
    const acct = byHandle.get(String(post.account))
    if (!acct) continue // not connected yet: keep it waiting, it posts once connected
    // Way past its time (account was offline)? Move it to the next open slot instead of dumping a backlog.
    if (now.getTime() - Date.parse(post.scheduled_at) > 3 * 3600e3) {
      const kinds = post.ig_kind === 'story' ? ['story'] : ['reel', 'feed']
      const { data: taken } = await svc.from('scheduled_posts').select('scheduled_at').eq('account', post.account).in('ig_kind', kinds).in('status', ['scheduled', 'publishing', 'published']).gte('scheduled_at', now.toISOString())
      const at = nextOpenSlot((post.ig_kind || 'reel') as 'reel' | 'feed' | 'story', (taken || []).map((t) => new Date(t.scheduled_at)), now)
      await svc.from('scheduled_posts').update({ scheduled_at: at.toISOString() }).eq('id', post.id)
      continue
    }
    if (!post.media_url) { await svc.from('scheduled_posts').update({ status: 'failed', error_message: 'no photo or video' }).eq('id', post.id); failed.push(post.id); continue }
    const { data: claimed } = await svc.from('scheduled_posts').update({ status: 'publishing', claimed_at: new Date().toISOString() }).eq('id', post.id).eq('status', 'scheduled').select('id')
    if (!claimed?.length) continue
    const tags = post.hashtags ? capHashtags(String(post.hashtags)) : '' // Instagram allows 5 at most
    const caption = tags ? `${post.caption || ''}\n\n${tags}` : (post.caption || '')
    const r = await igPublish({ token: acct.access_token, userId: acct.ig_user_id, kind: (post.ig_kind || 'reel') as IgKind, mediaUrl: post.media_url, mediaType: post.media_type, caption })
    if ('id' in r) { await svc.from('scheduled_posts').update({ status: 'published', published_at: new Date().toISOString(), published_id: r.id, error_message: null }).eq('id', post.id); published.push(post.id) }
    else { await svc.from('scheduled_posts').update({ status: 'failed', error_message: r.error.slice(0, 500) }).eq('id', post.id); failed.push(post.id) }
  }
  out.published = published.length; out.failed = failed.length; out.due = (due || []).length; out.accounts = (accts || []).map((a) => a.handle)

  // ---- 1a. Buffer: send each new Instagram reel (and story) to the other apps ----
  let bufferHasTikTok = false
  if (bufferReady()) {
    try { const b = await bufferRun(svc); out.buffer = b; bufferHasTikTok = b.apps.includes('tiktok') } catch (e) { out.buffer = { error: String(e).slice(0, 200) } }
  }

  // ---- 1a-2. TikTok through our own app (private only), until Buffer has TikTok ----
  if (!bufferHasTikTok) try { out.tiktok = await ttRun(svc, started) } catch (e) { out.tiktok = { error: String(e).slice(0, 200) } }

  // ---- 1b. keep the queue full so posting never stops (until Asa says stop) ----
  let queued = 0
  for (const a of accts || []) {
    if (Date.now() - started > 200e3) break
    try { queued += await refillQueue(svc, String(a.handle), now) } catch { /* next run tries again */ }
  }
  out.queued = queued

  // ---- 1b-2. daily stories: keep the next 24 hours waiting ----
  for (const a of accts || []) {
    try { const n = await fillStories(svc, String(a.handle), now); if (n) out.stories = n } catch (e) { out.stories = { error: String(e).slice(0, 200) } }
  }

  // ---- 1b-3. Monday morning: Asa's weekly report ----
  if (Date.now() - started < 200e3) try { const r = await weeklyRun(svc, now, sendWeeklyReport); if (r) out.report = r } catch (e) { out.report = { error: String(e).slice(0, 200) } }

  // ---- 1c. weekly research (Mondays, LA time): top niche posts → 5 new ideas ----
  if (new Date().toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short' }) === 'Mon' && Date.now() - started < 90e3) {
    const last = await readResearch(svc).catch(() => null)
    if (!last || Date.now() - Date.parse(last.ranAt) > 6 * 864e5) {
      const r = await runResearch(svc).catch((e) => ({ error: String(e) }))
      out.research = 'error' in r ? r.error : `${r.ideas.length} ideas`
    }
  }

  // ---- 2. refresh tokens that expire within 10 days ----
  let refreshed = 0
  for (const a of accts || []) {
    if (a.token_expires_at && Date.parse(a.token_expires_at) - now.getTime() < 10 * 864e5) {
      const r = await igRefresh(a.access_token)
      if (r) { await svc.from('social_accounts').update({ access_token: r.token, token_expires_at: r.expiresAt }).eq('id', a.id); refreshed++ }
    }
  }
  out.refreshed = refreshed

  // ---- 3. cold outreach safety ----
  const since3d = new Date(Math.max(now.getTime() - 3 * 864e5, settings.resumed_at ? Date.parse(settings.resumed_at) : 0)).toISOString()
  const { data: ev } = await svc.from('mm_events').select('kind, step, temperature').eq('temperature', 'cold').gte('created_at', since3d).limit(5000)
  const sent3d = (ev || []).filter((e) => e.kind === 'sent' && e.step === 'opener').length
  const replies3d = (ev || []).filter((e) => e.kind === 'reply').length
  const patch: Record<string, unknown> = {}
  if (!settings.cold_paused && shouldPauseCold(sent3d, replies3d)) { patch.cold_paused = true; patch.pause_reason = `Replies dropped: ${replies3d} of ${sent3d} in 3 days` }
  const rate = sent3d ? replies3d / sent3d : null
  // Grow +5 at most once a day after week 1 while replies are healthy — never if Asa set it himself.
  const today = laDay(now)
  if (!settings.cap_manual && settings.cap_grown_on !== today && coldCapFor(String(settings.started_on), today, rate) > 15 && settings.cold_cap < 60) {
    patch.cold_cap = Math.min(60, settings.cold_cap + 5); patch.cap_grown_on = today
  }
  if (Object.keys(patch).length) { patch.updated_at = now.toISOString(); await svc.from('mm_settings').update(patch).eq('id', 1) }
  out.cold = { sent3d, replies3d, cap: patch.cold_cap ?? settings.cold_cap, paused: patch.cold_paused ?? settings.cold_paused }

  return NextResponse.json(out)
}
