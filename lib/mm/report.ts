// Weekly report (Asa, 2027-01-01): one page a child could read, every Monday morning,
// by email and on /admin/report. Same renderer for both, so it only uses tables + PNG icons
// (Gmail drops SVG). Saved weeks live in a private storage bucket, one JSON per Monday.
import { stripe } from '@/lib/stripe'
import { all, laDay, loadActivity, ownAccounts } from '@/lib/real-users'
import { appName } from './buffer'
import { laToUtc } from './content'
import { GRAPH } from './instagram'

type Svc = ReturnType<typeof import('@/lib/supabase/server').createServiceClient>
const BUCKET = 'admin-reports'
const SITE = 'https://www.asaluke.io'
const DAY = 864e5

type Best = { text: string; count: number; what: string; image: string | null; link: string | null }
export type Report = {
  from: string; to: string; madeAt: string; emailed?: boolean
  // null = that part could not load, so the page never shows a wrong 0
  people: { came: number; started: number; month: number; joined: number; cameBefore: number; joinedBefore: number } | null
  posts: { out: number; stuck: number; stuckApp: string | null; before: number } | null
  best: Best | null
  messages: { sent: number; replies: number } | null
  money: { cents: number; before: number } | null
}

export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10)
// Monday (LA time) of the week that holds this moment.
export function mondayOf(now: Date): string {
  const day = laDay(now), dow = new Date(`${day}T12:00:00Z`).getUTCDay()
  return addDays(day, -((dow + 6) % 7))
}

async function people(svc: Svc, from: string, to: string): Promise<NonNullable<Report['people']>> {
  const own = await ownAccounts(svc)
  const before = addDays(from, -7)
  const [{ used, real }, fresh] = await Promise.all([
    loadActivity(svc, own),
    all<{ id: string; created_at: string }>((a, b) => svc.from('profiles').select('id, created_at').not('email', 'is', null).gte('created_at', laToUtc(before, '00:00').toISOString()).lt('created_at', laToUtc(addDays(to, 1), '00:00').toISOString()).order('id').range(a, b)),
  ])
  const who = (rows: { user_id: string; day: string }[], a: string, b: string) => new Set(rows.filter((r) => r.day >= a && r.day <= b).map((r) => r.user_id)).size
  const joined = fresh.filter((f) => !own.has(f.id)).map((f) => laDay(new Date(f.created_at)))
  return {
    came: who(used, from, to), started: who(real, from, to), month: who(used, addDays(to, -29), to), cameBefore: who(used, before, addDays(from, -1)),
    joined: joined.filter((d) => d >= from).length, joinedBefore: joined.filter((d) => d < from).length,
  }
}

async function posts(svc: Svc, a: string, b: string, a0: string): Promise<NonNullable<Report['posts']>> {
  type R = { account: string }
  const rows = (status: string, col: string, x: string, y: string) => all<R>((i, j) => svc.from('scheduled_posts').select('id, account').eq('status', status).not('account', 'is', null).gte(col, x).lt(col, y).order('id').range(i, j))
  const [out, stuck, before] = await Promise.all([rows('published', 'published_at', a, b), rows('failed', 'scheduled_at', a, b), rows('published', 'published_at', a0, a)])
  const by = new Map<string, number>()
  for (const s of stuck) by.set(appName(s.account), (by.get(appName(s.account)) || 0) + 1)
  return { out: out.length, stuck: stuck.length, before: before.length, stuckApp: Array.from(by.entries()).sort((x, y) => y[1] - x[1])[0]?.[0] || null }
}

// Best Instagram post of the week: most views, or most likes + comments if Instagram won't share views.
async function best(svc: Svc, a: string, b: string, key: string): Promise<Best | null> {
  const [{ data: acct, error }, { data: rows, error: e2 }] = await Promise.all([
    svc.from('social_accounts').select('access_token').eq('platform', 'instagram').eq('active', true).eq('api', 'instagram').eq('handle', 'lyfeupfitness').maybeSingle(),
    svc.from('scheduled_posts').select('published_id, caption').eq('account', 'lyfeupfitness').in('ig_kind', ['reel', 'feed']).eq('status', 'published').not('published_id', 'is', null).gte('published_at', a).lt('published_at', b).limit(40),
  ])
  if (error || e2 || !acct?.access_token || !rows?.length) return null
  const get = (path: string) => fetch(`${GRAPH}/${path}&access_token=${acct.access_token}`, { cache: 'no-store', signal: AbortSignal.timeout(10e3) }).then((r) => r.json()).catch(() => null)
  const seen = (await Promise.all(rows.map(async (r) => {
    const [m, v] = await Promise.all([get(`${r.published_id}?fields=like_count,comments_count,permalink,thumbnail_url,media_url,media_type`), get(`${r.published_id}/insights?metric=views`)])
    if (!m?.id) return null
    const views = v?.data?.[0]?.values?.[0]?.value
    return { m, views: typeof views === 'number' ? views : null, likes: (m.like_count || 0) + (m.comments_count || 0), text: String(r.caption || '').split('\n').find((l) => l.trim())?.trim() || 'Instagram post' }
  }))).filter((x): x is NonNullable<typeof x> => !!x)
  if (!seen.length) return null
  const byViews = seen.every((s) => s.views !== null)
  const top = seen.sort((x, y) => (byViews ? y.views! - x.views! : y.likes - x.likes))[0]
  const count = byViews ? top.views! : top.likes
  if (!count) return null
  // Instagram's picture links stop working after a few days, so keep our own copy.
  let image: string | null = null
  const src = top.m.thumbnail_url || (top.m.media_type === 'IMAGE' ? top.m.media_url : null)
  if (src) try {
    const pic = await fetch(src, { cache: 'no-store', signal: AbortSignal.timeout(10e3) })
    if (pic.ok) {
      const path = `research/best-${key}.jpg`
      const up = await svc.storage.from('content-videos').upload(path, await pic.blob(), { upsert: true, contentType: 'image/jpeg' })
      if (!up.error) image = svc.storage.from('content-videos').getPublicUrl(path).data.publicUrl
    }
  } catch { /* the report works without the picture */ }
  return { text: top.text.slice(0, 120), count, what: byViews ? (count === 1 ? 'view' : 'views') : 'likes and comments', image, link: top.m.permalink || null }
}

async function messages(svc: Svc, a: string, b: string): Promise<NonNullable<Report['messages']>> {
  const ev = await all<{ kind: string }>((i, j) => svc.from('mm_events').select('id, kind').in('kind', ['sent', 'reply']).gte('created_at', a).lt('created_at', b).order('id').range(i, j))
  return { sent: ev.filter((e) => e.kind === 'sent').length, replies: ev.filter((e) => e.kind === 'reply').length }
}

async function money(a: Date, b: Date, a0: Date): Promise<NonNullable<Report['money']>> {
  const cut = a.getTime() / 1000
  const list = await stripe().charges.list({ created: { gte: a0.getTime() / 1000, lt: b.getTime() / 1000 }, limit: 100 }, { timeout: 8000, maxNetworkRetries: 1 }).autoPagingToArray({ limit: 1000 })
  const sum = (l: typeof list) => l.reduce((t, c) => t + c.amount - c.amount_refunded, 0)
  const paid = list.filter((c) => c.status === 'succeeded' && c.paid && c.currency === 'usd')
  return { cents: sum(paid.filter((c) => c.created >= cut)), before: sum(paid.filter((c) => c.created < cut)) }
}

// from/to are LA days, both included.
export async function buildReport(svc: Svc, from: string, to: string): Promise<Report> {
  const a = laToUtc(from, '00:00'), b = laToUtc(addDays(to, 1), '00:00'), a0 = laToUtc(addDays(from, -7), '00:00')
  const safe = <T,>(p: Promise<T>) => p.catch((e) => { console.error('weekly report:', e); return null })
  const [pe, po, be, me, mo] = await Promise.all([
    safe(people(svc, from, to)), safe(posts(svc, a.toISOString(), b.toISOString(), a0.toISOString())), safe(best(svc, a.toISOString(), b.toISOString(), from)),
    safe(messages(svc, a.toISOString(), b.toISOString())), safe(money(a, b, a0)),
  ])
  return { from, to, madeAt: new Date().toISOString(), people: pe, posts: po, best: be, messages: me, money: mo }
}

// ---- saved weeks ----
const file = (monday: string) => `weekly/${monday}.json`
export async function saveReport(svc: Svc, r: Report): Promise<void> {
  const up = () => svc.storage.from(BUCKET).upload(file(r.from), new Blob([JSON.stringify(r)], { type: 'application/json' }), { upsert: true, contentType: 'application/json' })
  let { error } = await up()
  if (error) { await svc.storage.createBucket(BUCKET, { public: false }); ({ error } = await up()) }
  if (error) throw new Error(error.message)
}
export async function readReport(svc: Svc, monday: string): Promise<Report | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(monday)) return null
  const { data } = await svc.storage.from(BUCKET).download(file(monday)).catch(() => ({ data: null }))
  return data ? data.text().then((t) => JSON.parse(t) as Report).catch(() => null) : null
}
export async function savedWeeks(svc: Svc): Promise<string[]> {
  const { data } = await svc.storage.from(BUCKET).list('weekly', { limit: 200, sortBy: { column: 'name', order: 'desc' } })
  return (data || []).map((f) => f.name.replace('.json', '')).filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n))
}

// Hourly timer calls this. Mondays from 5 AM LA (8 AM Eastern): last Monday to Sunday, once.
// If the email fails, the next hour tries again; the saved page is there either way.
export async function weeklyRun(svc: Svc, now: Date, send: (r: Report) => Promise<string | null>): Promise<string | null> {
  const monday = mondayOf(now)
  const hour = Number(now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' }))
  if (laDay(now) !== monday || hour < 5) return null
  const from = addDays(monday, -7)
  let r = await readReport(svc, from)
  if (r?.emailed) return null
  if (!r) { r = await buildReport(svc, from, addDays(monday, -1)); await saveReport(svc, r) }
  const error = await send(r)
  if (error) return `saved, email failed: ${error}`
  await saveReport(svc, { ...r, emailed: true })
  return 'sent'
}

// ---- the picture page ----
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const nice = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
const usd = (c: number) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
const C = { g: '#4fd18f', y: '#FFB21E', r: '#ff6a5c' } as const
type Light = keyof typeof C
const icon = (n: string, w: number, h: number) => `<img src="${SITE}/report/${n}.png" width="${w}" height="${h}" alt="" style="display:inline-block;border:0;margin:0 3px 6px 0;vertical-align:top">`
const dot = (l: Light, s = 18) => `<span style="display:inline-block;width:${s}px;height:${s}px;border-radius:50%;background:${C[l]};vertical-align:middle"></span>`
const small = (t: string) => `<div style="font-size:14px;color:#cfd6cd;margin-top:8px">${t}</div>`
const card = (l: Light, title: string, body: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0c3024;border-radius:18px;margin-bottom:12px"><tr><td style="padding:18px"><div style="font-size:21px;font-weight:800;line-height:1.25;color:#F7F2E7;margin-bottom:12px">${dot(l)}&nbsp; ${title}</div>${body}</td></tr></table>`
const versus = (n: number, before: number, fmt = (x: number) => String(x)) => (n === before ? 'Same as the week before.' : `${fmt(Math.abs(n - before))} ${n > before ? 'more' : 'less'} than the week before.`)
// Lots of things? One picture stands for 2, 5, 10...
const step = (total: number, max: number) => [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000].find((s) => total / s <= max) || Math.ceil(total / max)
const pics = (n: number, per: number) => (n ? Math.max(1, Math.round(n / per)) : 0)

export function nextStep(r: Report): { title: string; path: [string, string][] } {
  const p = r.people, po = r.posts
  if (po && po.out < po.stuck * 2) return { title: 'Get the posts going again.', path: [['bell', 'Open your machine page'], ['check', 'Fix what is stuck'], ['woman', 'She sees you again']] }
  if (!p) return { title: 'Look again later. Some numbers did not load.', path: [['bell', 'Open your admin page'], ['check', 'See the numbers'], ['woman', 'Help her next']] }
  if (p && p.came && p.started / p.came < 0.5) return { title: 'Help her take the first step.', path: [['woman', 'She opens the app'], ['bell', 'We send a nudge'], ['check', 'She does 1 workout or meal']] }
  if (p && p.joined < 5) return { title: 'Invite more women in.', path: [['woman', 'She sees a post'], ['bell', 'She says READY'], ['check', 'She gets the app']] }
  if (r.money && !r.money.cents) return { title: 'Ask a happy woman to become a member.', path: [['woman', 'She likes the app'], ['bell', 'We ask her'], ['check', 'She becomes a member']] }
  return { title: 'Keep doing what you are doing.', path: [['woman', 'Women come in'], ['check', 'They get started'], ['woman', 'They tell a friend']] }
}

export function reportHtml(r: Report): string {
  const lost = small('This part could not load this week.')
  const { people: p, posts: po, best: b, messages: m, money: mo } = r
  let body = ''
  if (p) {
    const per = step(p.came, 40), on = pics(p.started, per), share = p.came ? p.started / p.came : 0
    body += card(share >= 0.5 ? 'g' : share >= 0.25 ? 'y' : 'r', `${p.came} ${p.came === 1 ? 'woman' : 'women'} came in. ${p.started} got started.`,
      icon('woman-on', 32, 48).repeat(on) + icon('woman-off', 32, 48).repeat(Math.max(0, pics(p.came, per) - on))
      + small(`${dot('y', 11)} got started (workout, meal or check-in) &nbsp;<span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:#3d6554;vertical-align:middle"></span> just looked${per > 1 ? `<br>Each one is ${per} women.` : ''}`)
      + small(`${versus(p.came, p.cameBefore)} ${p.month} came in the last 30 days.`))
    const pj = step(p.joined, 20)
    body += card(p.joined >= 5 ? 'g' : p.joined ? 'y' : 'r', `${p.joined} new ${p.joined === 1 ? 'woman' : 'women'} joined.`, icon('woman-on', 44, 66).repeat(pics(p.joined, pj)) + small(`${pj > 1 ? `Each one is ${pj} women. ` : ''}${versus(p.joined, p.joinedBefore)}`))
  } else body += card('y', 'Women in the app', lost)
  if (po) {
    const total = po.out + po.stuck, per = step(total, 48)
    body += card(!po.out || po.stuck > po.out ? 'r' : po.stuck / total > 0.25 ? 'y' : 'g', `${po.out} ${po.out === 1 ? 'post' : 'posts'} went out. ${po.stuck} got stuck.`,
      icon('ok', 28, 28).repeat(pics(po.out, per)) + icon('no', 28, 28).repeat(pics(po.stuck, per)) + small(`${per > 1 ? `Each square is ${per} posts. ` : ''}${po.stuckApp ? `Stuck most: ${po.stuckApp}. ` : ''}${versus(po.out, po.before)}`))
  } else body += card('y', 'Posts', lost)
  if (b) {
    const pic = b.image ? `<td width="92" style="padding-right:16px"><img src="${esc(b.image)}" width="92" alt="" style="display:block;border:3px solid #FFB21E;border-radius:12px"></td>` : ''
    body += card('g', 'This post did best.', `<table role="presentation" cellpadding="0" cellspacing="0"><tr>${pic}<td style="color:#F7F2E7;font-size:15px;line-height:1.4"><div style="color:#FFB21E;font-weight:800;font-size:18px">1st place</div>&quot;${esc(b.text)}&quot;<div style="font-size:20px;font-weight:800;margin-top:6px">${b.count.toLocaleString('en-US')} ${b.what}</div>${b.link ? `<a href="${esc(b.link)}" style="color:#FFB21E">See it</a>` : ''}</td></tr></table>`)
  }
  body += m ? card(m.replies ? 'g' : m.sent ? 'y' : 'r', `${m.sent} ${m.sent === 1 ? 'message' : 'messages'} sent. ${m.replies} answered.`, icon(m.sent ? 'bubble-full' : 'bubble-empty', 92, 76) + small('From your Send Queue. ManyChat keeps its own count.')) : card('y', 'Messages', lost)
  body += mo ? card(mo.cents ? 'g' : 'r', `${usd(mo.cents)} came in.`, icon(mo.cents ? 'jar-full' : 'jar-empty', 72, 88) + small(`${versus(mo.cents, mo.before, usd)} Ad spending is not counted here.`)) : card('y', 'Money', lost)
  const n = nextStep(r)
  const path = n.path.map(([i, t]) => `<td width="31%" align="center" valign="top" style="font-size:13px;font-weight:700;color:#021F16">${icon(`next-${i}`, 44, 44)}<br>${t}</td>`).join('<td align="center" valign="top" style="font-size:22px;color:#021F16;padding-top:8px">&rarr;</td>')
  return `<div style="background:#021F16;border-radius:24px;padding:24px 18px;max-width:520px;margin:0 auto;font-family:Inter,Helvetica,Arial,sans-serif;color:#F7F2E7;line-height:1.4"><div style="font-size:30px;font-weight:800;line-height:1.1">Your week</div><div style="color:#b9c4ba;font-size:15px;margin:4px 0 12px">${nice(r.from)} to ${nice(r.to)}</div><div style="font-size:14px;color:#cfd6cd;margin-bottom:16px">${dot('g', 13)} good &nbsp; ${dot('y', 13)} watch &nbsp; ${dot('r', 13)} needs work</div>${body}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFB21E;border-radius:18px"><tr><td style="padding:20px;color:#021F16"><div style="font-size:15px;font-weight:700">Do this one thing next</div><div style="font-size:25px;font-weight:800;line-height:1.15;margin:4px 0 14px">${n.title}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${path}</tr></table></td></tr></table></div>`
}
