import type Stripe from 'stripe'
import { stripe } from '@/lib/stripe'
import { sourceName } from '@/lib/traffic-source'
import { AUTO_RE, commonWords, rankProblems, type Problem, type ProblemItem, type Word } from '@/lib/problems'
import { appName } from '@/lib/mm/buffer'

// Everything the admin home shows (2026-12-29). Each part can fail on its own:
// null means "couldn't load", so the page never shows a wrong 0.
type Svc = ReturnType<typeof import('@/lib/supabase/server').createServiceClient>
export type Line = [string, string]
export type Money = {
  live: boolean; link: string; ready: number; pending: number; month: number; payers: number
  recent: { who: string; amount: number; at: string }[]; products: { name: string; sold: number; cents: number }[]
}
export type Say = { id: string; rating: 'up' | 'down' | null; text: string; who: string; page: string; at: string }
export type HomeData = {
  users: { today: number; yesterday: number; signedToday: number; month: number; days: { day: string; count: number; signed: number; sources: Line[] }[]; monthSources: Line[] } | null
  money: Money | null
  outreach: { posts: Line[]; postCount: number; sent: number; warm: number; cold: number; replies: number; newUsers: number; newSources: Line[]; fitnessLeads: number } | null
  says: Say[] | null
  problems: Problem[] | null
  words: Word[]
}

const TZ = 'America/Los_Angeles'
const laDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: TZ })
const ago = (n: number) => new Date(Date.now() - n * 864e5)
const TEST_USER = 'a756cda3-5ed1-4906-9450-d60e4c72916a' // standing test account (CLAUDE.md)

// Supabase gives back at most 1,000 rows at a time (that's why the old page was stuck on "1000 users").
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function all<T>(q: (from: number, to: number) => any): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; from < 50000; from += 1000) {
    const { data, error } = await q(from, from + 999)
    if (error) throw new Error(error.message)
    out.push(...(data as T[]))
    if (data.length < 1000) break
  }
  return out
}

function tally(srcs: (string | null)[]): Line[] {
  const m = new Map<string, number>()
  for (const s of srcs) m.set(sourceName(s), (m.get(sourceName(s)) || 0) + 1)
  return Array.from(m.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => [k, String(n)])
}

async function loadUsers(svc: Svc, coaches: Set<string>): Promise<HomeData['users']> {
  type R = { user_id: string; day: string; is_guest: boolean; src: string | null }
  const rows = (await all<R>((a, b) => svc.from('daily_active').select('user_id, day, is_guest, src').gte('day', laDay(ago(29))).order('day').order('user_id').range(a, b)))
    .filter((r) => !coaches.has(r.user_id))
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = laDay(ago(6 - i)), on = rows.filter((r) => r.day === day)
    return { day, count: on.length, signed: on.filter((r) => !r.is_guest).length, sources: tally(on.map((r) => r.src)) }
  })
  const people = new Map<string, string | null>()
  for (const r of rows) if (!people.has(r.user_id)) people.set(r.user_id, r.src)
  return { today: days[6].count, yesterday: days[5].count, signedToday: days[6].signed, month: people.size, days, monthSources: tally(Array.from(people.values())) }
}

async function loadMoney(): Promise<Money> {
  const s = stripe()
  const day = laDay(new Date())
  const start = Math.floor(Date.parse(`${day.slice(0, 7)}-01T08:00:00Z`) / 1000)
  const opts = { timeout: 8000, maxNetworkRetries: 1 }
  const [acct, bal, charges, invoices, sessions] = await Promise.all([
    s.accounts.retrieveCurrent({}, opts).catch(() => null),
    s.balance.retrieve({}, opts),
    s.charges.list({ created: { gte: start }, limit: 100 }, opts).autoPagingToArray({ limit: 1000 }),
    s.invoices.list({ created: { gte: start }, status: 'paid', limit: 100 }, opts).autoPagingToArray({ limit: 1000 }),
    s.checkout.sessions.list({ created: { gte: start }, status: 'complete', limit: 100, expand: ['data.line_items'] }, opts).autoPagingToArray({ limit: 1000 }),
  ])
  const usd = (l: { amount: number; currency: string }[]) => l.filter((x) => x.currency === 'usd').reduce((a, x) => a + x.amount, 0)
  const paid = charges.filter((c: Stripe.Charge) => c.status === 'succeeded' && c.paid)
  const net = (c: Stripe.Charge) => c.amount - c.amount_refunded
  const name = (c: Stripe.Charge) => c.billing_details?.name || c.billing_details?.email || c.receipt_email || 'Customer'

  const products = new Map<string, { sold: number; cents: number }>()
  const add = (n: string, cents: number) => { const p = products.get(n) || { sold: 0, cents: 0 }; products.set(n, { sold: p.sold + 1, cents: p.cents + cents }) }
  for (const inv of invoices) {
    if (!inv.amount_paid) continue
    const d = inv.lines.data[0]?.description || 'App membership'
    add(/lyfe up fitness|life-up fitness — app/i.test(d) ? 'App membership' : d.replace(/^\d+ × /, '').replace(/ \(at .*\)$/, ''), inv.amount_paid)
  }
  for (const c of sessions) if (c.mode === 'payment' && c.amount_total) add(c.line_items?.data[0]?.description || 'One-time sale', c.amount_total)

  return {
    live: bal.livemode,
    link: `https://dashboard.stripe.com/${acct ? `${acct.id}/` : ''}${bal.livemode ? '' : 'test/'}balance`,
    ready: usd(bal.available), pending: usd(bal.pending),
    month: paid.reduce((a, c) => a + net(c), 0),
    payers: new Set(paid.filter((c) => net(c) > 0).map((c) => String(c.customer || c.billing_details?.email || c.id))).size,
    recent: paid.filter((c) => net(c) > 0).slice(0, 8).map((c) => ({ who: name(c), amount: net(c), at: new Date(c.created * 1000).toISOString() })),
    products: Array.from(products.entries()).map(([n, p]) => ({ name: n, ...p })).sort((a, b) => b.cents - a.cents),
  }
}

async function loadOutreach(svc: Svc, coaches: Set<string>): Promise<HomeData['outreach']> {
  const week = ago(7).toISOString()
  const [posts, events, fresh, leads] = await Promise.all([
    all<{ account: string }>((a, b) => svc.from('scheduled_posts').select('id, account').eq('status', 'published').not('account', 'is', null).gte('published_at', week).order('id').range(a, b)),
    all<{ kind: string; temperature: string | null }>((a, b) => svc.from('mm_events').select('id, kind, temperature').in('kind', ['sent', 'reply']).gte('created_at', week).order('id').range(a, b)),
    all<{ id: string }>((a, b) => svc.from('profiles').select('id').not('email', 'is', null).gte('created_at', week).order('id').range(a, b)),
    svc.from('funnel_leads').select('id', { count: 'exact', head: true }).in('source', ['blueprint', 'find-your-fix']),
  ])
  const joined = fresh.map((f) => f.id).filter((id) => !coaches.has(id))
  const srcs: (string | null)[] = []
  for (let i = 0; i < joined.length; i += 100) {
    const { data } = await svc.from('user_source').select('src').in('user_id', joined.slice(i, i + 100))
    srcs.push(...(data || []).map((d) => d.src as string | null))
  }
  const byApp = new Map<string, number>()
  for (const p of posts) byApp.set(appName(p.account), (byApp.get(appName(p.account)) || 0) + 1)
  const sent = events.filter((e) => e.kind === 'sent')
  return {
    postCount: posts.length, posts: Array.from(byApp.entries()).sort((a, b) => b[1] - a[1]).map(([k, v]): Line => [k, String(v)]),
    sent: sent.length, warm: sent.filter((e) => e.temperature === 'warm').length, cold: sent.filter((e) => e.temperature === 'cold').length,
    replies: events.filter((e) => e.kind === 'reply').length,
    newUsers: joined.length, newSources: tally(srcs), fitnessLeads: leads.count || 0,
  }
}

type Meas = { rating?: string; text?: string; severity?: string; page?: string; category?: string; resolved?: boolean }
async function loadFeedback(svc: Svc, coaches: Set<string>): Promise<{ says: Say[]; problems: Problem[]; words: Word[] }> {
  const month = ago(30).toISOString()
  const [pulse, reports, failed] = await Promise.all([
    all<{ id: string; enrollment_id: string; user_id: string | null; created_at: string; measurements: Meas | null }>((a, b) => svc.from('challenge_progress').select('id, enrollment_id, user_id, created_at, measurements').eq('note', '__feedback__').gte('created_at', month).order('created_at', { ascending: false }).order('id').range(a, b)),
    all<{ id: string; user_id: string | null; email: string | null; message: string; screen: string | null; created_at: string }>((a, b) => svc.from('app_feedback').select('id, user_id, email, message, screen, created_at').neq('status', 'resolved').gte('created_at', month).order('created_at', { ascending: false }).order('id').range(a, b)),
    all<{ id: string; account: string; error_message: string | null; scheduled_at: string }>((a, b) => svc.from('scheduled_posts').select('id, account, error_message, scheduled_at').eq('status', 'failed').not('account', 'is', null).gte('scheduled_at', ago(7).toISOString()).order('scheduled_at', { ascending: false }).order('id').range(a, b)),
  ])
  const mine = (id: string | null) => !!id && (coaches.has(id) || id === TEST_USER)
  const heard = pulse.filter((p) => !mine(p.user_id))
  const latest = heard.filter((p) => p.measurements?.text || p.measurements?.rating).sort((a, b) => Number(!!b.measurements?.text) - Number(!!a.measurements?.text) || b.created_at.localeCompare(a.created_at)).slice(0, 4)
  const { data: names } = latest.length ? await svc.from('challenge_enrollments').select('id, name').in('id', latest.map((l) => l.enrollment_id)) : { data: [] }
  const nameOf = new Map((names || []).map((n) => [n.id as string, n.name as string | null]))
  const says: Say[] = latest.map((p) => ({
    id: p.id, rating: p.measurements?.rating === 'up' ? 'up' : p.measurements?.rating === 'down' ? 'down' : null,
    text: p.measurements?.text || '', who: nameOf.get(p.enrollment_id) || 'Guest', page: p.measurements?.page || '', at: p.created_at,
  }))

  const items: ProblemItem[] = []
  for (const p of heard) {
    const m = p.measurements || {}
    if (m.rating !== 'down' || m.resolved) continue
    items.push({ id: p.id, from: 'pulse', who: p.user_id || p.enrollment_id, text: m.text || 'Tapped thumbs down', screen: m.page || '', at: p.created_at, weight: m.severity === 'blocking' ? 3 : m.severity === 'minor' ? 1 : 2, hint: m.category })
  }
  for (const r of reports) {
    if (mine(r.user_id)) continue
    const who = r.user_id || r.email || r.id
    const kind = r.message.match(AUTO_RE)?.[1]
    if (kind) {
      const d = r.message.replace(AUTO_RE, '')
      const text = kind === 'video' ? `A video did not play (${d})` : kind === 'server' ? `Something did not load or save (${d})` : `The page hit an error (${d})`
      items.push({ id: r.id, from: 'auto', who, text, screen: r.screen || '', at: r.created_at, weight: 2 })
    } else if (r.message.startsWith('[ALERT]')) {
      // Alerts from before 2026-12-29 counted bots, so they are not real problems.
      if (!r.message.includes('real people')) continue
      items.push({ id: r.id, from: 'auto', who: 'alert', text: r.message.replace('[ALERT] ', ''), screen: '/plan/intake', at: r.created_at, weight: 3 })
    } else items.push({ id: r.id, from: 'report', who, text: r.message, screen: r.screen || '', at: r.created_at, weight: 2 })
  }
  for (const f of failed) items.push({ id: f.id, from: 'post', who: `post-${f.account}`, text: `${appName(f.account)}: ${(f.error_message || 'did not post').slice(0, 160)}`, screen: '', at: f.scheduled_at, weight: 1 })
  return { says, problems: rankProblems(items), words: commonWords(items) }
}

export async function loadAdminHome(svc: Svc): Promise<HomeData> {
  const { data: staff } = await svc.from('profiles').select('id').in('role', ['admin', 'support'])
  const coaches = new Set((staff || []).map((c) => c.id as string))
  const safe = <T,>(name: string, p: Promise<T>) => p.catch((e: unknown) => { console.error(`[admin home] ${name}:`, e instanceof Error ? e.message : e); return null })
  const [users, money, outreach, fb] = await Promise.all([
    safe('users', loadUsers(svc, coaches)), safe('money', loadMoney()), safe('outreach', loadOutreach(svc, coaches)), safe('feedback', loadFeedback(svc, coaches)),
  ])
  return { users, money, outreach, says: fb?.says ?? null, problems: fb?.problems ?? null, words: fb?.words ?? [] }
}
