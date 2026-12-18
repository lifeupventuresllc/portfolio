import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { createServiceClient } from '@/lib/supabase/server'
import { COMMENT_KEYWORDS, LINK_FULL, OPENERS, PUBLIC_COMMENT_REPLY, REPLIES, classifyReply, type Account } from '@/lib/mm/messages'
import { suggestedReply, type Settings } from '@/lib/mm/engine'
import { GRAPH } from '@/lib/mm/instagram'

export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store' // never answer from a saved copy (accounts list went stale)
export const revalidate = 0

// Instagram webhook (Meta app → Instagram → Webhooks: comments, messages, mentions).
// Does ONLY what Instagram allows software to do: answer people who reached out
// first (keyword comment on OUR post, story reply, story mention, DM). Turned on per
// account with env IG_AUTOREPLY_ACCOUNTS="lyfeupfitness,_asaluke" — leave an account
// out while ManyChat handles it, so she never gets two replies.

const autoOn = (a: string) => (process.env.IG_AUTOREPLY_ACCOUNTS || '').split(',').map((s) => s.trim()).includes(a)

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams
  if (p.get('hub.mode') === 'subscribe' && p.get('hub.verify_token') && p.get('hub.verify_token') === process.env.IG_WEBHOOK_VERIFY_TOKEN) {
    return new NextResponse(p.get('hub.challenge') || '', { status: 200 })
  }
  return new NextResponse('forbidden', { status: 403 })
}

type Acct = { handle: string; ig_user_id: string; access_token: string; account_id: string | null }
type Svc = ReturnType<typeof createServiceClient>

async function sendDm(a: Acct, recipient: Record<string, string>, text: string) {
  // Facebook-login accounts send DMs through their linked Page (Page token).
  const sender = a.account_id && a.account_id !== a.ig_user_id ? a.account_id : 'me'
  const r = await fetch(`${GRAPH}/${sender}/messages`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${a.access_token}` },
    body: JSON.stringify({ recipient, message: { text } }),
  }).then((x) => x.json()).catch(() => ({}))
  return !!r.message_id
}

async function usernameOf(a: Acct, igsid: string): Promise<string | null> {
  const r = await fetch(`${GRAPH}/${igsid}?fields=username&access_token=${a.access_token}`).then((x) => x.json()).catch(() => ({}))
  return r.username ? String(r.username).toLowerCase() : null
}

async function settingsOf(svc: Svc): Promise<Settings> {
  const { data } = await svc.from('mm_settings').select('*').eq('id', 1).maybeSingle()
  return { cold_cap: 15, warm_cap: 40, cold_paused: false, pause_reason: null, price_line: "It's $10.99 a month. Less than a water bottle a day.", link: 'https://www.asaluke.io', ...(data || {}) } as Settings
}

async function upsertLead(svc: Svc, account: string, handle: string, source: string, context: string | null) {
  const { data: blocked } = await svc.from('mm_leads').select('id').eq('handle', handle).eq('status', 'dnc').limit(1)
  if (blocked?.length) return null // said stop on either account → never again
  const { data: existing } = await svc.from('mm_leads').select('*').eq('account', account).eq('handle', handle).maybeSingle()
  if (existing) return existing
  const { data } = await svc.from('mm_leads').insert({ account, handle, temperature: 'warm', source, context, opener_key: source === 'comment' ? 'pb_like' : 'asa_follower', status: 'new', step: null, due_at: null }).select('*').single()
  return data
}

async function log(svc: Svc, lead: { id: string; account: string; opener_key?: string | null; temperature?: string }, kind: string, step: string | null, body: string) {
  await svc.from('mm_events').insert({ lead_id: lead.id, account: lead.account, kind, step, message_key: lead.opener_key || null, temperature: lead.temperature || 'warm', body })
}

export async function POST(req: NextRequest) {
  const raw = await req.text()
  const sig = req.headers.get('x-hub-signature-256') || ''
  const secret = process.env.INSTAGRAM_APP_SECRET || ''
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex')
  if (!secret || sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return new NextResponse('bad signature', { status: 401 })
  }
  const body = JSON.parse(raw || '{}')
  const svc = createServiceClient()
  const { data: accts } = await svc.from('social_accounts').select('handle, ig_user_id, access_token, account_id').eq('platform', 'instagram').eq('active', true).eq('api', 'instagram')
  const byId = new Map((accts || []).map((a) => [String(a.ig_user_id), a as Acct]))
  const s = await settingsOf(svc)

  for (const entry of body.entry || []) {
    const a = byId.get(String(entry.id))
    if (!a || !autoOn(a.handle)) continue
    const account = a.handle as Account

    // ---- comment with a keyword on OUR post ----
    for (const ch of entry.changes || []) {
      if (ch.field !== 'comments') continue
      const v = ch.value || {}
      const from = v.from || {}
      if (!from.username || String(from.id) === a.ig_user_id) continue
      const kw = COMMENT_KEYWORDS.find((k) => new RegExp(`\\b${k}\\b`, 'i').test(String(v.text || '')))
      if (!kw) continue
      const handle = String(from.username).toLowerCase()
      const lead = await upsertLead(svc, account, handle, 'comment', `Commented "${String(v.text).slice(0, 200)}"`)
      if (!lead || lead.status === 'dnc' || lead.contacted_at) continue
      await fetch(`${GRAPH}/${v.id}/replies`, { method: 'POST', headers: { Authorization: `Bearer ${a.access_token}` }, body: new URLSearchParams({ message: PUBLIC_COMMENT_REPLY }) }).catch(() => null)
      const text = OPENERS.pb_like(null)
      if (await sendDm(a, { comment_id: String(v.id) }, text)) {
        await log(svc, lead, 'sent', 'opener', text)
        await svc.from('mm_leads').update({ status: 'contacted', step: 'd1', due_at: new Date(Date.now() + 864e5).toISOString(), contacted_at: new Date().toISOString(), touch_count: 1, opener: text, opener_key: 'pb_like' }).eq('id', lead.id)
      }
    }

    // ---- DMs, story replies, story mentions ----
    for (const m of entry.messaging || []) {
      const msg = m.message
      if (!msg || msg.is_echo || String(m.sender?.id) === a.ig_user_id) continue
      const igsid = String(m.sender.id)
      const handle = await usernameOf(a, igsid)
      if (!handle) continue
      const text = String(msg.text || '')
      const isMention = (msg.attachments || []).some((x: { type?: string }) => x.type === 'story_mention')
      const isStoryReply = !!msg.reply_to?.story
      const lead = await upsertLead(svc, account, handle, isMention ? 'story_mention' : isStoryReply ? 'story_reply' : 'dm_first', text ? `"${text.slice(0, 200)}"` : null)
      if (!lead || lead.status === 'dnc') continue
      const now = new Date().toISOString()
      if (text) await log(svc, lead, classifyReply(text) === 'stop' ? 'stop' : 'reply', null, text)
      const followUp = { step: 'd1', due_at: new Date(Date.now() + 864e5).toISOString() }

      let out: string | null = null, patch: Record<string, unknown> = { last_reply: text || null, replied_at: now, updated_at: now }
      const kind = text ? classifyReply(text) : 'other'
      if (kind === 'stop') { out = REPLIES.stop; patch = { ...patch, status: 'dnc', step: null, due_at: null } }
      else if (kind === 'health') { patch = { ...patch, status: 'replied', step: 'reply', due_at: now, flag: 'health' } } // Asa answers
      else if (isMention && !text) { out = `Thank you for the shout-out! 💛 ${OPENERS.asa_follower(null).replace(/^Hey! /, '')}`; patch = { ...patch, status: 'contacted', contacted_at: now, ...followUp } }
      else if (COMMENT_KEYWORDS.some((k) => text.trim().toUpperCase() === k)) { out = OPENERS.asa_follower(null); patch = { ...patch, status: 'contacted', contacted_at: now, ...followUp } }
      else if (kind === 'yes' && lead.contacted_at && lead.status !== 'link_sent') { out = LINK_FULL(s.link); patch = { ...patch, status: 'link_sent', step: null, due_at: null } }
      else if (['price', 'tried', 'time', 'afford'].includes(kind)) { out = suggestedReply(kind, s); patch = { ...patch, status: 'replied', step: null } }
      else if (isStoryReply && !lead.contacted_at) { out = suggestedReply('other', s); patch = { ...patch, status: 'replied', contacted_at: now, ...followUp } }
      else { patch = { ...patch, status: lead.status === 'new' ? 'replied' : lead.status, step: 'reply', due_at: now } } // Asa answers from the Send Queue

      if (out && (await sendDm(a, { id: igsid }, out))) { await log(svc, { ...lead, opener_key: lead.opener_key }, 'sent', 'auto', out); patch.touch_count = (lead.touch_count || 0) + 1; patch.last_message = out }
      await svc.from('mm_leads').update(patch).eq('id', lead.id)
    }
  }
  return NextResponse.json({ ok: true })
}
