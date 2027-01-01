'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import type { HomeData, Line } from '@/lib/admin-home'
import type { Problem, ProblemItem } from '@/lib/problems'
import s from './AdminHome.module.css'

type Panel = { title: string; text?: string; lines?: Line[]; quotes?: { text: string; sub: string }[]; link?: { href: string; label: string }; fix?: Problem }
type Queue = { total: number; lines: Line[] }

const TZ = 'America/Los_Angeles'
const money = (c: number) => (c / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
const n = (v: number | undefined) => (v === undefined ? '–' : String(v))
const people = (v: number) => `${v} ${v === 1 ? 'person' : 'people'}`
const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: TZ })
const when = (iso: string) => {
  const d = dayKey(new Date(iso))
  if (d === dayKey(new Date())) return 'today'
  if (d === dayKey(new Date(Date.now() - 864e5))) return 'yesterday'
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: TZ })
}
const FROM: Record<ProblemItem['from'], string> = { pulse: 'A user told you', report: 'A user told you', auto: 'The app caught it', post: 'Marketing Machine' }
const sources = (p: Problem) => [p.told && `${p.told} from users`, p.caught && `${p.caught} caught by the app`].filter(Boolean).join(', ')

const Icon = ({ d, flip }: { d: string; flip?: boolean }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={flip ? { transform: 'rotate(180deg)' } : undefined}><path d={d} /></svg>
)
const THUMB = 'M7 11v9H4v-9zM7 11l4-8c1.7 0 2.6 1.2 2.3 2.8L12.7 9H19a2 2 0 0 1 2 2.3l-1.1 7A2 2 0 0 1 18 20H7'
const Arrow = () => <svg className={s.arrow} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>

export default function AdminHome({ data }: { data: HomeData }) {
  const { users, money: m, outreach: o, says, problems, words } = data
  const router = useRouter()
  const dlg = useRef<HTMLDialogElement>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [queue, setQueue] = useState<Queue | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  // This is Asa's browser: guest visits from it are testing, not users (TrackAppOpen reads this).
  useEffect(() => { try { localStorage.setItem('luf_mine', '1') } catch { /* storage blocked */ } }, [])

  // Same list the Send Queue page shows, both Instagram accounts together.
  useEffect(() => {
    Promise.all(['lyfeupfitness', '_asaluke'].map((a) => fetch(`/api/admin/mm?account=${a}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error('queue'))))))
      .then((res) => {
        const by = new Map<string, number>()
        for (const r of res) for (const l of r.queue as { sourceLabel: string }[]) by.set(l.sourceLabel, (by.get(l.sourceLabel) || 0) + 1)
        setQueue({ total: Array.from(by.values()).reduce((a, b) => a + b, 0), lines: Array.from(by.entries()).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, String(v)]) })
      }).catch(() => {})
  }, [])

  const open = (p: Panel) => { setErr(''); setPanel(p); dlg.current?.showModal() }
  const close = () => dlg.current?.close()

  async function markFixed(p: Problem) {
    setBusy(true); setErr('')
    try {
      const pick = (f: ProblemItem['from'][]) => p.items.filter((i) => f.includes(i.from)).map((i) => i.id)
      const r = await fetch('/api/admin/problems', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reports: pick(['report', 'auto']), pulses: pick(['pulse']) }) })
      if (!r.ok) throw new Error()
      close(); router.refresh()
    } catch { setErr('That did not save. Try again.') }
    setBusy(false)
  }

  const openProblem = (p: Problem) => open({
    title: p.title, text: `${p.key === 'posting' ? `${p.items.length} failed this week` : `${people(p.people)} hit this`}. ${p.key === 'posting' ? '' : `${sources(p)}. `}Last one ${when(p.last)}.`,
    quotes: p.items.slice(0, 12).map((i) => ({ text: i.text, sub: `${FROM[i.from]}, ${when(i.at)}${i.screen ? `, on ${i.screen}` : ''}` })),
    link: p.key === 'posting' ? { href: '/admin/machine', label: 'Open Marketing Machine' } : undefined,
    fix: p.key === 'posting' ? undefined : p,
  })

  const max = Math.max(1, ...(users?.days.map((d) => d.count) || []))
  const app = m?.products.find((p) => p.name === 'App membership') || { name: 'App membership', sold: 0, cents: 0 }
  const products = m ? [app, ...m.products.filter((p) => p !== app && p.name !== 'App membership')] : []
  const topCents = Math.max(1, ...products.map((p) => p.cents))
  const allItems = problems?.flatMap((p) => p.items) || []
  const [first, ...rest] = problems || []
  const usersLink = { href: '/admin/users', label: 'See all user numbers' }

  return (
    <div className={s.page}>
      <div className={s.wrap}>
        <header className={s.head}>
          <h1>Lyfe Up Fitness</h1>
          <Link className={s.btn} href="/admin/machine"><Icon d="M22 2 11 13M22 2l-7 20-4-9-9-4z" />Marketing Machine</Link>
        </header>

        <div className={s.grid}>
          <section className={`${s.card} ${s.people}`}>
            <div className={s.top}><h2>People served</h2><Link className={s.link} href="/admin/clients">See everyone</Link></div>
            <div className={s.pair}>
              <button className={s.num} onClick={() => open({ title: 'Daily active users', text: users ? `${people(users.today)} used the app today.` : 'Could not load this right now.', lines: users ? [['Signed up', String(users.signedToday)], ['Guests', String(users.today - users.signedToday)], ['Yesterday', String(users.yesterday)]] : [], link: usersLink })}>
                <span className={s.big}>{n(users?.today)}</span><strong>Daily active users</strong><span className={s.dim}>used the app today</span>
              </button>
              <button className={s.num} onClick={() => open({ title: 'Did something real', text: users ? `${people(users.realToday)} did a workout, a check-in or a meal, or tapped a choice in Nutrition today.` : 'Could not load this right now.', lines: users ? [['Yesterday', String(users.realYesterday)], ['Last 30 days', String(users.realMonth)]] : [], link: usersLink })}>
                <span className={`${s.big} ${s.realNum}`}>{n(users?.realToday)}</span><strong>Did something real</strong><span className={s.dim}>workout, meal or check-in</span>
              </button>
              <button className={s.num} onClick={() => open({ title: 'Monthly active users', text: users ? `${people(users.month)} used the app in the last 30 days.` : 'Could not load this right now.', lines: users?.monthSources, link: usersLink })}>
                <span className={s.big}>{n(users?.month)}</span><strong>Monthly active users</strong><span className={s.dim}>used it in the last 30 days</span>
              </button>
            </div>
            <div className={s.chart}>
              {users?.days.map((d, i) => {
                const date = new Date(`${d.day}T12:00:00`), label = i === 6 ? 'Today' : date.toLocaleDateString('en-US', { weekday: 'short' })
                return (
                  <button key={d.day} className={s.bar} aria-label={`${label}: ${people(d.count)}`} onClick={() => open({ title: i === 6 ? 'Today' : date.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }), text: `${people(d.count)} used the app.`, lines: [['Did something real', String(d.real)], ['Signed up', String(d.signed)], ['Guests', String(d.count - d.signed)], ...d.sources], link: usersLink })}>
                    <i style={{ height: Math.max(3, Math.round((d.count / max) * 84)) }} className={d.count ? undefined : s.none} /><span>{label}</span>
                  </button>
                )
              })}
            </div>
          </section>

          <section className={`${s.card} ${s.pay}`}>
            <div className={s.top}><h2>Payments</h2><span className={s.tag}>{m && !m.live ? 'Stripe test mode' : 'From Stripe'}</span></div>
            <button className={s.num} onClick={() => open({ title: 'Ready to cash out', text: m ? 'Money Stripe can send to you now, after its fees.' : 'Stripe did not answer. Refresh to try again.', lines: m ? [['Ready now', money(m.ready)], ['On the way', money(m.pending)]] : [] })}>
              <span className={s.mid}>{m ? money(m.ready) : '–'}</span><strong>Ready to cash out</strong>
            </button>
            <a className={`${s.btn} ${s.wide}`} href={m?.link || 'https://dashboard.stripe.com/balance'} target="_blank" rel="noopener noreferrer">Cash out in Stripe</a>
            <div className={s.rows}>
              <button className={s.row} onClick={() => open({ title: 'On the way', text: 'Customers paid this. Stripe is still clearing it.', lines: m ? [['On the way', money(m.pending)]] : [] })}><span>On the way from Stripe</span><b>{m ? money(m.pending) : '–'}<Arrow /></b></button>
              <button className={s.row} onClick={() => open({ title: 'Paid this month', text: m ? `${people(m.payers)} paid this month. Refunds are taken out.` : 'Stripe did not answer. Refresh to try again.', lines: m?.recent.map((r) => [`${r.who}, ${when(r.at)}`, money(r.amount)]) })}><span>Customers paid this month</span><b>{m ? money(m.month) : '–'}<Arrow /></b></button>
              <button className={s.row} onClick={() => open({ title: 'Last payment', text: m?.recent[0] ? `${m.recent[0].who} paid ${when(m.recent[0].at)}.` : 'No payments yet this month.', lines: m?.recent[0] ? [['Amount', money(m.recent[0].amount)]] : [] })}>
                <span>Last payment{m && <small>{m.recent[0] ? `${m.recent[0].who}, ${when(m.recent[0].at)}` : 'None yet this month'}</small>}</span><b>{m?.recent[0] ? money(m.recent[0].amount) : '–'}<Arrow /></b>
              </button>
            </div>
          </section>

          <section className={`${s.card} ${s.half}`}>
            <h2>Outreach this week</h2>
            <div className={s.steps}>
              <button onClick={() => open({ title: 'Posts this week', text: `${n(o?.postCount)} posts went out in the last 7 days.`, lines: o?.posts, link: { href: '/admin/machine', label: 'Open Marketing Machine' } })}><b>{n(o?.postCount)}</b><span>posts</span></button>
              <button onClick={() => open({ title: 'Messages this week', text: 'Messages you marked as sent in the Send Queue.', lines: o ? [['People who know you', String(o.warm)], ['New people', String(o.cold)]] : [], link: { href: '/admin/send-queue', label: 'Open Send Queue' } })}><b>{n(o?.sent)}</b><span>messages</span></button>
              <button onClick={() => open({ title: 'Replies this week', text: 'Replies you added in the Send Queue.', lines: o ? [['Replies', String(o.replies)]] : [], link: { href: '/admin/send-queue', label: 'Open Send Queue' } })}><b>{n(o?.replies)}</b><span>replies</span></button>
              <button onClick={() => open({ title: 'New users this week', text: `${n(o?.newUsers)} signed up in the last 7 days. Guests are not counted.`, lines: o?.newSources, link: usersLink })}><b>{n(o?.newUsers)}</b><span>new users</span></button>
            </div>
            <button className={s.go} onClick={() => open({ title: 'Messages to send', text: queue ? 'Each message is written for you. Copy it, paste it in Instagram, send it.' : 'Still loading your list.', lines: [...(queue?.lines || []), ...(o ? [['Fitness leads (free blueprint)', String(o.fitnessLeads)] as Line] : [])], link: { href: '/admin/send-queue', label: 'Open Send Queue' } })}>
              <span><b>Messages to send</b><small>Followers, likers and fitness leads</small></span><em>{n(queue?.total)}</em>
            </button>
          </section>

          <section className={`${s.card} ${s.half}`}>
            <h2>Sales by product this month</h2>
            <div className={s.rows}>
              {m ? products.map((p) => (
                <button key={p.name} className={s.prod} onClick={() => open({ title: p.name, text: 'This month, from Stripe.', lines: [['Sold', String(p.sold)], ['Total', money(p.cents)]] })}>
                  <span className={s.p}><span>{p.name} <em>{p.sold} sold</em></span><b>{money(p.cents)}</b></span><span className={s.track}><i style={{ width: `${(p.cents / topCents) * 100}%` }} /></span>
                </button>
              )) : <p className={s.empty}>Stripe did not answer. Refresh to try again.</p>}
              <button className={s.prod} onClick={() => open({ title: 'Shop', text: 'Coming soon. Shop sales will show here.' })}><span className={s.p}><span>Shop <em>Coming soon</em></span><b>$0.00</b></span><span className={s.track} /></button>
            </div>
          </section>

          <section className={`${s.card} ${s.full}`}>
            <div className={s.top}><h2>What users say</h2><Link className={s.link} href="/admin/feedback">See all</Link></div>
            <div className={s.says}>
              {!says && <p className={s.empty}>Could not load this right now.</p>}
              {says?.length === 0 && <p className={s.empty}>No comments in the last 30 days.</p>}
              {says?.map((f) => (
                <button key={f.id} className={s.fb} onClick={() => open({ title: f.who, text: f.text || (f.rating === 'up' ? 'Tapped thumbs up.' : 'Tapped thumbs down.'), lines: [['Sent', when(f.at)], ...(f.page ? [['Page', f.page] as Line] : [])], link: { href: '/admin/feedback', label: 'See all comments' } })}>
                  <span className={`${s.ic} ${f.rating === 'down' ? s.bad : s.good}`}><Icon d={THUMB} flip={f.rating === 'down'} /></span>
                  <span className={s.q}><span className={s.clip}>{f.text || (f.rating === 'up' ? 'Thumbs up' : 'Thumbs down')}</span><small>{f.who}, {when(f.at)}</small></span><Arrow />
                </button>
              ))}
            </div>
          </section>

          <section className={`${s.card} ${s.full}`}>
            <div className={s.top}><h2>What needs fixing</h2><Link className={s.link} href="/admin/app-feedback">See all</Link></div>
            {!problems && <p className={s.empty}>Could not load this right now.</p>}
            {problems && !first && <p className={s.empty}>Nothing is broken that we know of. New problems show up here by themselves.</p>}
            {first && (
              <button className={s.press} onClick={() => openProblem(first)}>
                <span className={s.pressTop}>Fix this first</span>
                <span className={s.pressTitle}>{first.title}</span>
                <span className={s.clip}>{first.example}</span>
                <span className={s.pressSub}>{first.key === 'posting' ? `${first.items.length} failed this week` : `${people(first.people)}: ${sources(first)}`}</span>
              </button>
            )}
            {rest.map((p, i) => (
              <button key={p.key} className={s.fb} onClick={() => openProblem(p)}>
                <span className={s.rank}>{i + 2}</span>
                <span className={s.q}>{p.title}<small className={s.clip}>{p.example}</small></span>
                <span className={s.count}>{p.key === 'posting' ? `${p.items.length} ${p.items.length === 1 ? 'post' : 'posts'}` : people(p.people)}</span><Arrow />
              </button>
            ))}
            {words.length > 0 && (
              <div className={s.words}><span>Words that keep coming up</span>
                {words.map((w) => <button key={w.word} onClick={() => open({ title: `“${w.word}”`, text: `In ${w.count} different complaints.`, quotes: allItems.filter((x) => w.ids.includes(x.id)).slice(0, 12).map((x) => ({ text: x.text, sub: when(x.at) })) })}>{w.word} <b>{w.count}</b></button>)}
              </div>
            )}
          </section>
        </div>
        <footer className={s.foot}><Link href="/admin/report">Weekly report</Link><Link href="/admin/old">Old admin page</Link><Link href="/plan">Open the app</Link></footer>
      </div>

      <dialog ref={dlg} className={s.dlg} aria-labelledby="admin-panel-title" onClick={(e) => { if (e.target === dlg.current) close() }}>
        {panel && (
          <div className={s.inner}>
            <h2 id="admin-panel-title">{panel.title}</h2>
            {panel.text && <p>{panel.text}</p>}
            {!!panel.lines?.length && <div className={s.lines}>{panel.lines.map(([a, b], i) => <div key={i}><span>{a}</span><b>{b}</b></div>)}</div>}
            {!!panel.quotes?.length && <div className={s.quotes}>{panel.quotes.map((q, i) => <div key={i}>{q.text}<small>{q.sub}</small></div>)}</div>}
            {err && <p role="alert" className={s.err}>{err}</p>}
            {panel.link && <Link className={`${s.btn} ${s.wide}`} href={panel.link.href}>{panel.link.label}</Link>}
            {panel.fix && <button className={`${s.btn} ${s.wide}`} disabled={busy} onClick={() => panel.fix && markFixed(panel.fix)}>{busy ? 'Saving…' : 'Mark as fixed'}</button>}
            <button className={s.close} onClick={close}>Close</button>
          </div>
        )}
      </dialog>
    </div>
  )
}
