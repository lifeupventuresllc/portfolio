import { NextRequest, NextResponse } from 'next/server'
import { checkAdmin } from '@/lib/admin'
import { ACCOUNTS, OPENERS, SOURCE_LABEL, WARM_SOURCES, coldOpener, openerKeyFor, pickColdBody, type Account, type Source } from '@/lib/mm/messages'
import { afterReply, afterSent, buildQueue, igDmLink, messageFor, type Lead, type Settings } from '@/lib/mm/engine'
import { parseHandles, pickFromComments } from '@/lib/mm/ai'

export const dynamic = 'force-dynamic'

type Svc = NonNullable<Awaited<ReturnType<typeof checkAdmin>>['svc']>

const DEFAULT_SETTINGS: Settings = { cold_cap: 15, warm_cap: 40, cold_paused: false, pause_reason: null, price_line: "It's $10.99 a month. Less than a water bottle a day.", link: 'https://www.asaluke.io' }

async function loadSettings(svc: Svc): Promise<{ s: Settings; ready: boolean }> {
  const { data, error } = await svc.from('mm_settings').select('*').eq('id', 1).maybeSingle()
  if (error) return { s: DEFAULT_SETTINGS, ready: false }
  return { s: { ...DEFAULT_SETTINGS, ...(data || {}) } as Settings, ready: true }
}

function startOfLaDay(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(now)
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0) % 24
  const msSinceMidnight = ((n('hour') * 60 + n('minute')) * 60 + n('second')) * 1000
  return new Date(now.getTime() - msSinceMidnight).toISOString()
}

const STATUSES = ['new', 'contacted', 'replied', 'link_sent', 'signed_up', 'activated', 'nurture', 'skipped', 'dnc']

// Supabase returns at most 1,000 rows per request — page through.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchAll(svc: Svc, table: string, cols: string, f: (q: any) => any) {
  const out: Record<string, string | null>[] = []
  for (let from = 0; from < 50000; from += 1000) {
    const { data, error } = await f(svc.from(table).select(cols)).order('id').range(from, from + 999)
    if (error || !data?.length) break
    out.push(...data)
    if (data.length < 1000) break
  }
  return { data: out }
}

// Said stop on either account → never contacted again from either.
async function dncHandles(svc: Svc, handles: string[]): Promise<Set<string>> {
  if (!handles.length) return new Set()
  const { data } = await svc.from('mm_leads').select('handle').eq('status', 'dnc').in('handle', handles)
  return new Set((data || []).map((d) => String(d.handle)))
}

const isAccount = (a: unknown): a is Account => ACCOUNTS.includes(a as Account)

export async function GET(req: NextRequest) {
  const { ok, svc } = await checkAdmin()
  if (!ok || !svc) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const account = req.nextUrl.searchParams.get('account') || 'lyfeupfitness'
  if (!isAccount(account)) return NextResponse.json({ error: 'Unknown account' }, { status: 400 })

  const { s, ready } = await loadSettings(svc)
  if (!ready) return NextResponse.json({ ready: false, settings: s, queue: [], stats: null })

  const now = new Date()
  const since = startOfLaDay(now)
  const weekAgo = new Date(now.getTime() - 7 * 864e5).toISOString()
  const [{ data: leads }, { data: todayEv }, { data: weekEv }, { data: allLeads }] = await Promise.all([
    svc.from('mm_leads').select('*').eq('account', account).not('step', 'is', null).neq('step', 'opener').lte('due_at', now.toISOString()).order('due_at').limit(300),
    svc.from('mm_events').select('kind, step, temperature').eq('account', account).gte('created_at', since),
    fetchAll(svc, 'mm_events', 'kind, step, temperature, message_key', (q) => q.gte('created_at', weekAgo)),
    Promise.all(STATUSES.map(async (st) => {
      const { count } = await svc.from('mm_leads').select('id', { count: 'exact', head: true }).eq('account', account).eq('status', st)
      return [st, count || 0] as const
    })).then((rows) => ({ data: rows })),
  ])
  const openerQ = (t: 'warm' | 'cold', n: number) => svc.from('mm_leads').select('*').eq('account', account).eq('step', 'opener').eq('temperature', t).lte('due_at', now.toISOString()).order('created_at').limit(Math.max(1, n))
  const [{ data: warmO }, { data: coldO }] = await Promise.all([openerQ('warm', s.warm_cap), openerQ('cold', s.cold_cap)])
  const openers = [...(warmO || []), ...(coldO || [])]

  const sentToday = (todayEv || []).filter((e) => e.kind === 'sent')
  const coldSent = sentToday.filter((e) => e.step === 'opener' && e.temperature === 'cold').length
  const warmSent = sentToday.filter((e) => e.step === 'opener' && e.temperature === 'warm').length
  const queue = buildQueue([...(leads || []), ...(openers || [])] as Lead[], s, now, coldSent, warmSent).map((l) => ({
    id: l.id, handle: l.handle, first_name: l.first_name, temperature: l.temperature, source: l.source,
    sourceLabel: SOURCE_LABEL[l.source as Source] || l.source, step: l.step, context: l.context, last_reply: l.last_reply,
    flag: l.flag, message: messageFor(l, s), dm: igDmLink(l.handle),
  }))

  // Reply rate by opener, warm vs cold, last 7 days (both accounts)
  const ev = weekEv || []
  const rate = (t: 'warm' | 'cold') => {
    const sent = ev.filter((e) => e.kind === 'sent' && e.step === 'opener' && e.temperature === t).length
    const rep = ev.filter((e) => e.kind === 'reply' && e.temperature === t).length
    return { sent, replies: rep, rate: sent ? Math.round((rep / sent) * 100) : null }
  }
  const byKey: Record<string, { sent: number; replies: number }> = {}
  for (const e of ev) {
    if (!e.message_key) continue
    byKey[e.message_key] ??= { sent: 0, replies: 0 }
    if (e.kind === 'sent' && e.step === 'opener') byKey[e.message_key].sent++
    if (e.kind === 'reply') byKey[e.message_key].replies++
  }
  const statusCounts: Record<string, number> = Object.fromEntries(allLeads || [])

  return NextResponse.json({
    ready: true, settings: s, queue,
    today: { sent: sentToday.length, coldOpeners: coldSent, warmOpeners: warmSent, coldLeft: s.cold_paused ? 0 : Math.max(0, s.cold_cap - coldSent) },
    stats: { warm: rate('warm'), cold: rate('cold'), byKey, statusCounts },
  })
}

async function logEvent(svc: Svc, lead: Lead, kind: string, body: string | null) {
  await svc.from('mm_events').insert({ lead_id: lead.id, account: lead.account, kind, step: lead.step, message_key: lead.opener_key, temperature: lead.temperature, body })
}

export async function POST(req: NextRequest) {
  const { ok, svc } = await checkAdmin()
  if (!ok || !svc) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  const action = String(body.action || '')
  const now = new Date()
  const { s, ready } = await loadSettings(svc)
  if (!ready) return NextResponse.json({ error: 'Run SQL 055 in Supabase first.' }, { status: 409 })

  // ---- add warm/cold leads from a pasted list of handles ----
  if (action === 'add') {
    const account = body.account
    if (!isAccount(account)) return NextResponse.json({ error: 'Pick an account' }, { status: 400 })
    const source = (String(body.source || 'follower') as Source)
    if (!(source in SOURCE_LABEL)) return NextResponse.json({ error: 'Unknown source' }, { status: 400 })
    const temperature = WARM_SOURCES.includes(source) ? 'warm' : 'cold'
    const people = parseHandles(String(body.text || ''))
    if (!people.length) return NextResponse.json({ error: 'No Instagram handles found in what you pasted.' }, { status: 400 })
    const key = openerKeyFor(source)
    const blocked = await dncHandles(svc, people.map((p) => p.handle))
    const rows = people.filter((p) => !blocked.has(p.handle)).map((p) => ({
      account, handle: p.handle, first_name: p.first_name, temperature, source,
      context: body.context ? String(body.context).slice(0, 500) : null,
      opener: (OPENERS[key] || OPENERS.asa_follower)(p.first_name), opener_key: key,
      status: 'new', step: 'opener', due_at: now.toISOString(),
    }))
    const { data, error } = await svc.from('mm_leads').upsert(rows, { onConflict: 'account,handle', ignoreDuplicates: true }).select('id')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ added: data?.length || 0, found: people.length })
  }

  // ---- cold: paste comments from a popular post → AI picks women + writes openers ----
  if (action === 'comments') {
    const account = body.account
    if (!isAccount(account)) return NextResponse.json({ error: 'Pick an account' }, { status: 400 })
    const picks = await pickFromComments(String(body.text || ''), body.creator ? String(body.creator) : null)
    if (picks === null) return NextResponse.json({ error: 'Could not read the comments right now. Try again.' }, { status: 502 })
    const { data: last } = await svc.from('mm_leads').select('opener_key').eq('temperature', 'cold').order('created_at', { ascending: false }).limit(1).maybeSingle()
    let k = last?.opener_key || null
    let rows = picks.map((p) => {
      k = pickColdBody(k)
      return {
        account, handle: p.handle, first_name: p.first_name, temperature: 'cold', source: 'cold_comment',
        context: `${body.creator ? `On ${body.creator}'s post: ` : ''}"${p.comment.slice(0, 300)}"`,
        opener: coldOpener(p.personal_line, k, p.first_name), opener_key: k,
        status: 'new', step: 'opener', due_at: now.toISOString(),
      }
    })
    const blockedC = await dncHandles(svc, rows.map((r) => r.handle))
    rows = rows.filter((r) => !blockedC.has(r.handle))
    if (!rows.length) return NextResponse.json({ added: 0, picked: picks.length })
    const { data, error } = await svc.from('mm_leads').upsert(rows, { onConflict: 'account,handle', ignoreDuplicates: true }).select('id')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ added: data?.length || 0, picked: rows.length })
  }

  if (action === 'settings') {
    const patch: Record<string, unknown> = { updated_at: now.toISOString() }
    if (Number.isFinite(body.cold_cap)) { patch.cold_cap = Math.max(0, Math.min(100, Math.round(body.cold_cap))); patch.cap_manual = true }
    if (Number.isFinite(body.warm_cap)) patch.warm_cap = Math.max(0, Math.min(200, Math.round(body.warm_cap)))
    if (typeof body.cold_paused === 'boolean') { patch.cold_paused = body.cold_paused; patch.pause_reason = body.cold_paused ? 'Paused by Asa' : null; if (!body.cold_paused) patch.resumed_at = now.toISOString() }
    if (typeof body.price_line === 'string' && body.price_line.trim()) patch.price_line = body.price_line.trim().slice(0, 200)
    const { error } = await svc.from('mm_settings').update(patch).eq('id', 1)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  }

  // ---- per-lead actions from the Send Queue ----
  const { data: leadRow } = await svc.from('mm_leads').select('*').eq('id', String(body.id || '')).maybeSingle()
  if (!leadRow) return NextResponse.json({ error: 'Lead not found' }, { status: 404 })
  const lead = leadRow as Lead
  // Do-not-contact is forever: the only thing allowed is sending the one "No problem" goodbye.
  if (lead.status === 'dnc' && !(action === 'sent' && lead.step === 'stop_ack')) return NextResponse.json({ error: 'She asked not to be contacted.' }, { status: 409 })
  // Double tap / stale screen: the card she's acting on must still be the current step.
  if ((action === 'sent' || action === 'skip') && (!lead.step || (body.step && body.step !== lead.step))) return NextResponse.json({ error: 'Already done — refreshing.' }, { status: 409 })
  let patch: Record<string, unknown>
  const events: [string, string | null][] = []

  if (action === 'sent') {
    const text = typeof body.message === 'string' && body.message.trim() ? body.message : messageFor(lead, s)
    events.push(['sent', text])
    patch = { ...afterSent(lead, now), last_message: text }
  } else if (action === 'skip') {
    events.push(['skip', null])
    patch = lead.step === 'opener' ? { status: 'skipped', step: null, due_at: null } : { due_at: new Date(now.getTime() + 864e5).toISOString() }
  } else if (action === 'reply') {
    const text = String(body.text || '').trim()
    if (!text) return NextResponse.json({ error: 'Paste her reply first.' }, { status: 400 })
    const r = afterReply(lead, text, now)
    events.push([r.kind === 'stop' ? 'stop' : 'reply', text])
    const { kind, ...rest } = r
    patch = rest
    patch.flag = kind === 'health' ? 'health' : lead.flag
  } else if (action === 'signed_up') {
    events.push(['signed_up', null])
    patch = { status: 'signed_up', step: null, due_at: null }
  } else if (action === 'dnc') {
    events.push(['stop', null])
    patch = { status: 'dnc', step: null, due_at: null }
  } else {
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  }
  patch.updated_at = now.toISOString()
  // Only the first of two simultaneous taps wins: update only if the step hasn't moved.
  let q = svc.from('mm_leads').update(patch).eq('id', lead.id)
  q = lead.step ? q.eq('step', lead.step) : q.is('step', null)
  const { data: changed, error } = await q.select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!changed?.length) return NextResponse.json({ error: 'Already done — refreshing.' }, { status: 409 })
  for (const [kind, text] of events) await logEvent(svc, lead, kind, text)
  return NextResponse.json({ ok: true, status: patch.status ?? lead.status, step: patch.step ?? null })
}
