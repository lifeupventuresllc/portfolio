'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

const BG = '#021F16', CARD = 'rgba(237,231,218,.06)', LINE = 'rgba(237,231,218,.14)'
const INK = '#EDE7DA', DIM = 'rgba(237,231,218,.62)', GOLD = '#E5A93C', GREEN = '#4CAF7D', RED = '#FF7A6E'

type SetupItem = { done: boolean; label: string; how: string }
type Stats = { warm: { sent: number; replies: number; rate: number | null }; cold: { sent: number; replies: number; rate: number | null }; byKey: Record<string, { sent: number; replies: number }>; statusCounts: Record<string, number> }
type Settings = { cold_cap: number; warm_cap: number; cold_paused: boolean; pause_reason: string | null; price_line: string }
type Post = { id: string; ig_kind: string; pillar: string | null; caption: string | null; media_url: string; media_type: string; scheduled_at: string; status: string; error_message: string | null }

const ACCOUNTS = [{ id: 'lyfeupfitness', label: '@lyfeupfitness' }, { id: '_asaluke', label: '@_asaluke' }]
const SOURCES = [
  ['follower', 'New followers'], ['like', 'Liked a post'], ['comment', 'Commented on our post'], ['story_reply', 'Replied to a story'],
  ['story_mention', 'Mentioned us'], ['dm_first', 'DMed us first'], ['past_client', 'Past clients'], ['blueprint', 'Blueprint leads'], ['referral', 'Friend of a member'],
]
const KEY_LABEL: Record<string, string> = { asa_follower: "Asa's follower opener", pb_like: 'Thanks-for-the-love opener', pb_follower: 'Playbook follower opener', past_client: 'Past-client opener', cold_a: 'Cold A', cold_b: 'Cold B', cold_c: 'Cold C' }
const STATUS_ORDER = ['new', 'contacted', 'replied', 'link_sent', 'signed_up', 'activated', 'nurture', 'skipped', 'dnc']

const card = { background: CARD, border: `1px solid ${LINE}`, borderRadius: 14, padding: 18, display: 'flex', flexDirection: 'column' as const, gap: 12 }
const input = { width: '100%', boxSizing: 'border-box' as const, background: 'rgba(0,0,0,.25)', color: INK, border: `1px solid ${LINE}`, borderRadius: 10, padding: 10, fontSize: 15, fontFamily: 'inherit' }
const goldBtn = { height: 46, borderRadius: 10, border: 'none', background: GOLD, color: BG, fontWeight: 700, fontSize: 15, cursor: 'pointer', padding: '0 18px' }
const la = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export default function MachineBoard({ setup, flash }: { setup: SetupItem[]; flash: { ig: string; account: string; why: string } | null }) {
  const [account, setAccount] = useState('lyfeupfitness')
  const [tab, setTab] = useState<'today' | 'people' | 'content' | 'research' | 'settings'>('today')
  const [stats, setStats] = useState<Stats | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [queueCount, setQueueCount] = useState(0)
  const [posts, setPosts] = useState<Post[]>([])
  const [note, setNote] = useState('')
  const currentAccount = useRef(account)
  currentAccount.current = account

  const load = useCallback(async () => {
    const asked = account
    const [a, c] = await Promise.all([
      fetch(`/api/admin/mm?account=${account}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
      fetch(`/api/admin/mm/content?account=${account}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
    ])
    if (asked !== currentAccount.current) return // switched accounts while loading
    if (a) { setStats(a.stats); setSettings(a.settings); setQueueCount(a.queue?.length || 0) }
    if (c?.posts) setPosts(c.posts)
  }, [account])
  useEffect(() => { load() }, [load])

  const post = async (url: string, body: Record<string, unknown>) => {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => ({}))
    return { ok: r.ok, ...j }
  }

  const left = setup.filter((s) => !s.done)

  return (
    <main style={{ minHeight: '100vh', background: BG, color: INK, fontFamily: 'Inter, system-ui, sans-serif', padding: '24px 16px 60px' }}>
      <div style={{ maxWidth: 960, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 10 }}>
          <h1 style={{ margin: 0, fontSize: 28 }}>Marketing Machine</h1>
          <div style={{ display: 'flex', gap: 14, fontSize: 14 }}>
            <a href="/admin/send-queue" style={{ color: GOLD }}>Send Queue ({queueCount})</a>
            <a href="/admin/users" style={{ color: GOLD }}>Daily users</a>
          </div>
        </div>

        {flash && (
          <div role="status" style={{ ...card, borderColor: flash.ig === 'connected' ? GREEN : RED }}>
            {flash.ig === 'connected' ? `Connected @${flash.account}.` : flash.ig === 'not_configured' ? 'The Meta app keys are not in Vercel yet (setup step 2).' : `Instagram connect did not finish${flash.why ? `: ${flash.why}` : ''}.`}
          </div>
        )}

        {left.length > 0 && (
          <section style={card} aria-label="Setup">
            <h2 style={{ margin: 0, fontSize: 18 }}>Setup — {setup.length - left.length} of {setup.length} done</h2>
            {setup.map((s) => (
              <div key={s.label} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14 }}>
                <span aria-hidden style={{ color: s.done ? GREEN : GOLD, fontWeight: 700, width: 18 }}>{s.done ? '✓' : '○'}</span>
                <div style={{ flex: 1 }}>
                  <div style={{ textDecoration: s.done ? 'line-through' : 'none', color: s.done ? DIM : INK }}>{s.label}</div>
                  {!s.done && (s.how === 'connect'
                    ? <div style={{ color: DIM, fontSize: 13 }}>Log in to that account in the Instagram app/browser first, then <a href="/api/social/connect-ig" style={{ color: GOLD }}>tap here to connect</a>.</div>
                    : <div style={{ color: DIM, fontSize: 13 }}>{s.how}</div>)}
                </div>
              </div>
            ))}
          </section>
        )}

        <BufferCard />
        <TikTokCard />

        <div role="tablist" aria-label="Instagram account" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {ACCOUNTS.map((a) => (
            <button key={a.id} role="tab" aria-selected={account === a.id} onClick={() => setAccount(a.id)} style={{ height: 44, borderRadius: 10, border: `1px solid ${account === a.id ? GOLD : LINE}`, background: account === a.id ? 'rgba(229,169,60,.15)' : CARD, color: INK, fontWeight: 600, cursor: 'pointer' }}>{a.label}</button>
          ))}
        </div>
        <div role="tablist" aria-label="Section" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(['today', 'people', 'content', 'research', 'settings'] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} style={{ height: 40, padding: '0 16px', borderRadius: 20, border: `1px solid ${tab === t ? GOLD : LINE}`, background: tab === t ? GOLD : 'transparent', color: tab === t ? BG : INK, fontWeight: 600, cursor: 'pointer', textTransform: 'capitalize' }}>{t === 'people' ? 'Add people' : t}</button>
          ))}
        </div>

        {note && <div role="status" style={{ color: GOLD, fontSize: 14 }}>{note}</div>}

        {tab === 'today' && <Today stats={stats} queueCount={queueCount} />}
        {tab === 'people' && <AddPeople account={account} onDone={(m) => { setNote(m); load() }} post={post} />}
        {tab === 'content' && <Content account={account} posts={posts} onDone={(m) => { setNote(m); load() }} post={post} />}
        {tab === 'research' && <ResearchTab />}
        {tab === 'settings' && settings && <SettingsBox s={settings} onDone={(m) => { setNote(m); load() }} post={post} />}
      </div>
    </main>
  )
}

function Today({ stats, queueCount }: { stats: Stats | null; queueCount: number }) {
  if (!stats) return <div style={card}>Numbers show up after SQL 055 is run and the first DMs go out.</div>
  const tile = (n: string | number, l: string) => (
    <div style={{ ...card, gap: 4 }}><div style={{ fontSize: 28, fontWeight: 700 }}>{n}</div><div style={{ fontSize: 13, color: DIM }}>{l}</div></div>
  )
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
        {tile(queueCount, 'waiting in your Send Queue')}
        {tile(stats.warm.sent, 'warm first messages (7 days)')}
        {tile(stats.warm.rate === null ? '—' : `${stats.warm.rate}%`, 'warm reply rate')}
        {tile(stats.cold.sent, 'cold first messages (7 days)')}
        {tile(stats.cold.rate === null ? '—' : `${stats.cold.rate}%`, 'cold reply rate')}
      </div>
      <section style={card}>
        <h2 style={{ margin: 0, fontSize: 17 }}>Where every lead is (this account)</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 14 }}>
          {STATUS_ORDER.map((k) => <span key={k} style={{ border: `1px solid ${LINE}`, borderRadius: 20, padding: '4px 12px' }}>{k.replace('_', ' ')}: <b>{stats.statusCounts[k] || 0}</b></span>)}
        </div>
      </section>
      <section style={card}>
        <h2 style={{ margin: 0, fontSize: 17 }}>Which message works (7 days, both accounts)</h2>
        {Object.keys(stats.byKey).length === 0 ? <div style={{ color: DIM, fontSize: 14 }}>No messages sent yet.</div> :
          Object.entries(stats.byKey).map(([k, v]) => (
            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}><span>{KEY_LABEL[k] || k}</span><span>{v.replies}/{v.sent} replied{v.sent ? ` · ${Math.round((v.replies / v.sent) * 100)}%` : ''}</span></div>
          ))}
      </section>
    </>
  )
}

type PostFn = (url: string, body: Record<string, unknown>) => Promise<{ ok: boolean; error?: string; [k: string]: unknown }>

function AddPeople({ account, onDone, post }: { account: string; onDone: (m: string) => void; post: PostFn }) {
  const [source, setSource] = useState('follower')
  const [text, setText] = useState('')
  const [creator, setCreator] = useState('')
  const [comments, setComments] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <>
      <section style={card}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Warm — paste handles</h2>
        <p style={{ margin: 0, fontSize: 13, color: DIM }}>One per line: @handle, a profile link, or &ldquo;Name @handle&rdquo;. Each gets the right opener, ready in your Send Queue.</p>
        <label htmlFor="src" style={{ fontSize: 13, color: DIM }}>Who are they?</label>
        <select id="src" value={source} onChange={(e) => setSource(e.target.value)} style={input}>{SOURCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <label htmlFor="handles" style={{ fontSize: 13, color: DIM }}>Handles</label>
        <textarea id="handles" rows={6} value={text} onChange={(e) => setText(e.target.value)} style={input} placeholder={'@name1\nJasmine @name2\nhttps://instagram.com/name3'} />
        <button disabled={busy || !text.trim()} style={goldBtn} onClick={async () => {
          setBusy(true); const r = await post('/api/admin/mm', { action: 'add', account, source, text }); setBusy(false)
          if (r.ok) { setText(''); onDone(`Added ${r.added} of ${r.found} (others were already in the list).`) } else onDone(r.error || 'Did not save.')
        }}>Add to Send Queue</button>
      </section>
      <section style={card}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Cold — comments from a popular weight-loss post</h2>
        <p style={{ margin: 0, fontSize: 13, color: DIM }}>Open a high-comment post by a Black woman creator, copy the comments (or a chunk of them), paste here. The machine picks the women who want help and writes each one a personal first line.</p>
        <label htmlFor="creator" style={{ fontSize: 13, color: DIM }}>Creator&apos;s handle (optional)</label>
        <input id="creator" value={creator} onChange={(e) => setCreator(e.target.value)} style={input} placeholder="@creator" />
        <label htmlFor="comments" style={{ fontSize: 13, color: DIM }}>Comments</label>
        <textarea id="comments" rows={8} value={comments} onChange={(e) => setComments(e.target.value)} style={input} />
        <button disabled={busy || !comments.trim()} style={goldBtn} onClick={async () => {
          setBusy(true); onDone('Reading the comments…'); const r = await post('/api/admin/mm', { action: 'comments', account, creator, text: comments }); setBusy(false)
          if (r.ok) { setComments(''); onDone(`Picked ${r.picked} women, ${r.added} new in your Send Queue.`) } else onDone(r.error || 'Did not work.')
        }}>Pick women + write openers</button>
      </section>
    </>
  )
}

function Content({ account, posts, onDone, post }: { account: string; posts: Post[]; onDone: (m: string) => void; post: PostFn }) {
  const kinds = account === '_asaluke' ? ['story'] : ['reel', 'feed', 'story']
  const [kind, setKind] = useState(kinds[0])
  const [pillar, setPillar] = useState('workout')
  const [keyword, setKeyword] = useState('READY')
  const [noteText, setNoteText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { setKind(account === '_asaluke' ? 'story' : 'reel') }, [account])

  async function upload() {
    if (!file) return
    setBusy(true); onDone('Uploading…')
    const ext = file.name.split('.').pop() || (file.type.startsWith('image') ? 'jpg' : 'mp4')
    const s = await post('/api/admin/mm/content', { action: 'sign', ext })
    if (!s.ok) { setBusy(false); onDone(s.error || 'Upload failed.'); return }
    const { error } = await createClient().storage.from('content-videos').uploadToSignedUrl(String(s.path), String(s.token), file, { contentType: file.type })
    if (error) { setBusy(false); onDone(`Upload failed: ${error.message}`); return }
    onDone(kind === 'story' ? 'Scheduling…' : 'Writing the caption…')
    const c = await post('/api/admin/mm/content', { action: 'create', account, kind, pillar, keyword, note: noteText, path: s.path, mediaType: file.type.startsWith('image') ? 'image' : 'video' })
    setBusy(false)
    if (c.ok) { setFile(null); setNoteText(''); onDone(`Scheduled for ${la(String((c.post as { scheduled_at: string }).scheduled_at))}.`) } else onDone(c.error || 'Did not schedule.')
  }

  return (
    <>
      <section style={card}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Add a {account === '_asaluke' ? 'story' : 'post or story'} to @{account}</h2>
        <p style={{ margin: 0, fontSize: 13, color: DIM }}>Videos and photos from Higgsfield or your phone. It picks the next open time slot and writes the caption with a comment keyword.</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {kinds.map((k) => <button key={k} onClick={() => setKind(k)} aria-pressed={kind === k} style={{ height: 40, padding: '0 16px', borderRadius: 20, border: `1px solid ${kind === k ? GOLD : LINE}`, background: kind === k ? GOLD : 'transparent', color: kind === k ? BG : INK, fontWeight: 600, cursor: 'pointer', textTransform: 'capitalize' }}>{k}</button>)}
        </div>
        <label htmlFor="file" style={{ fontSize: 13, color: DIM }}>{kind === 'reel' ? 'Video (vertical 9:16)' : kind === 'story' ? 'Photo or video (vertical 9:16)' : 'Photo'}</label>
        <input id="file" type="file" accept={kind === 'reel' ? 'video/*' : kind === 'feed' ? 'image/jpeg' : 'image/jpeg,video/*'} onChange={(e) => setFile(e.target.files?.[0] || null)} style={{ color: INK }} />
        {kind !== 'story' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div><label htmlFor="pillar" style={{ fontSize: 13, color: DIM }}>Pillar</label>
              <select id="pillar" value={pillar} onChange={(e) => setPillar(e.target.value)} style={input}>
                <option value="workout">Quick workout</option><option value="meal">Budget meal</option><option value="myth">Diet-culture myth</option><option value="result">Member result (real)</option><option value="bts">Behind the scenes</option>
              </select></div>
            <div><label htmlFor="kw" style={{ fontSize: 13, color: DIM }}>Comment keyword</label>
              <select id="kw" value={keyword} onChange={(e) => setKeyword(e.target.value)} style={input}><option>READY</option><option>MEALS</option><option>WORKOUT</option></select></div>
          </div>
        )}
        <label htmlFor="note" style={{ fontSize: 13, color: DIM }}>{kind === 'story' ? 'Note (optional, just for you)' : 'One line: what it shows'}</label>
        <input id="note" value={noteText} onChange={(e) => setNoteText(e.target.value)} style={input} placeholder={kind === 'story' ? '' : 'e.g. 10-minute dumbbell legs at home'} />
        <button disabled={busy || !file} style={goldBtn} onClick={upload}>Schedule it</button>
      </section>
      <section style={card}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Coming up on @{account}</h2>
        {posts.length === 0 && <div style={{ fontSize: 14, color: DIM }}>Nothing scheduled yet.</div>}
        {posts.map((p) => (
          <div key={p.id} style={{ display: 'flex', gap: 12, borderTop: `1px solid ${LINE}`, paddingTop: 10 }}>
            {p.media_type === 'image' ? <img src={p.media_url} alt="" style={{ width: 56, height: 100, objectFit: 'cover', borderRadius: 8 }} /> : <video src={p.media_url} muted style={{ width: 56, height: 100, objectFit: 'cover', borderRadius: 8 }} />}
            <div style={{ flex: 1, minWidth: 0, fontSize: 13 }}>
              <div style={{ fontWeight: 600, textTransform: 'capitalize' }}>{p.ig_kind} · {la(p.scheduled_at)} · <span style={{ color: p.status === 'failed' ? RED : p.status === 'published' ? GREEN : GOLD }}>{p.status}</span></div>
              {p.error_message && <div style={{ color: RED }}>{p.error_message}</div>}
              {p.caption && <div style={{ color: DIM, whiteSpace: 'pre-line', maxHeight: 60, overflow: 'hidden' }}>{p.caption}</div>}
              {p.status === 'scheduled' && <button onClick={async () => { const r = await post('/api/admin/mm/content', { action: 'delete', id: p.id }); onDone(r.ok ? 'Removed.' : r.error || 'Could not remove.') }} style={{ background: 'none', border: 'none', color: RED, padding: '6px 0', cursor: 'pointer' }}>Remove</button>}
            </div>
          </div>
        ))}
      </section>
    </>
  )
}

function SettingsBox({ s, onDone, post }: { s: Settings; onDone: (m: string) => void; post: PostFn }) {
  const [cap, setCap] = useState(s.cold_cap)
  const [price, setPrice] = useState(s.price_line)
  return (
    <section style={card}>
      <h2 style={{ margin: 0, fontSize: 18 }}>Settings (both accounts)</h2>
      <label htmlFor="cap" style={{ fontSize: 13, color: DIM }}>New cold DMs per account per day (grows +5/day after week 1 if replies stay healthy)</label>
      <input id="cap" type="number" min={0} max={100} value={cap} onChange={(e) => setCap(e.target.value === '' ? s.cold_cap : Number(e.target.value))} style={{ ...input, maxWidth: 140 }} />
      <label htmlFor="price" style={{ fontSize: 13, color: DIM }}>Price line used in replies</label>
      <input id="price" value={price} onChange={(e) => setPrice(e.target.value)} style={input} />
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button style={goldBtn} onClick={async () => { const r = await post('/api/admin/mm', { action: 'settings', cold_cap: cap, price_line: price }); onDone(r.ok ? 'Saved.' : r.error || 'Did not save.') }}>Save</button>
        <button style={{ ...goldBtn, background: 'transparent', color: s.cold_paused ? GREEN : RED, border: `1px solid ${s.cold_paused ? GREEN : RED}` }} onClick={async () => { const r = await post('/api/admin/mm', { action: 'settings', cold_paused: !s.cold_paused }); onDone(r.ok ? (s.cold_paused ? 'Cold outreach back on.' : 'Cold outreach paused.') : r.error || 'Did not save.') }}>
          {s.cold_paused ? 'Turn cold back on' : 'Pause cold outreach'}
        </button>
      </div>
      {s.cold_paused && s.pause_reason && <div style={{ fontSize: 13, color: RED }}>Paused: {s.pause_reason}</div>}
    </section>
  )
}

// ---- Research (lib/mm/research.ts): what top niche posts talk about → 5 new ideas ----
type RTheme = { topic: string; need: string; angle: string; posts: number }
type RIdea = { title: string; hook: string; film: string; clips: string[]; caption: string; higgsfield: string }
type RPost = { tag: string; caption: string; likes: number; comments: number; link: string }
type RReport = { ranAt: string; hashtags: string[]; posts: RPost[]; themes: RTheme[]; ideas: RIdea[]; notes: string[] }

function ResearchTab() {
  const [r, setR] = useState<RReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [copied, setCopied] = useState('')
  const [voice, setVoice] = useState('')
  const [voiceInfo, setVoiceInfo] = useState('')
  const [vBusy, setVBusy] = useState(false)
  useEffect(() => { fetch('/api/admin/mm/research').then((x) => x.json()).then((j) => { setR(j.research || null); if (j.voice) { setVoice(j.voice.text); setVoiceInfo(j.voice.builtAt ? `Saved ${la(j.voice.builtAt)}${j.voice.from ? ` · from ${j.voice.from} of your captions` : ''}` : 'Starter voice (not built from your posts yet)') } }).catch(() => {}) }, [])
  async function voiceAct(action: 'voice-build' | 'voice-save') {
    setVBusy(true)
    const res = await fetch('/api/admin/mm/research', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, text: voice }) }).catch(() => null)
    const j = res ? await res.json().catch(() => ({})) : {}
    if (res?.ok && j.voice) { setVoice(j.voice.text); setVoiceInfo(`Saved ${la(j.voice.builtAt)}${j.voice.from ? ` · from ${j.voice.from} of your captions` : ''}`) } else setVoiceInfo(j.error || 'Did not save.')
    setVBusy(false)
  }
  const [paste, setPaste] = useState('')
  async function run(pasted?: string) {
    setBusy(true); setMsg('Reading the top posts and writing ideas… about a minute.')
    const res = await fetch('/api/admin/mm/research', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pasted ? { pasted } : {}) }).catch(() => null)
    const j = res ? await res.json().catch(() => ({})) : {}
    if (res?.ok && j.research) { setR(j.research); setMsg('') } else setMsg(j.error || 'Did not work. Try again.')
    setBusy(false)
  }
  const copy = async (text: string, id: string) => { await navigator.clipboard.writeText(text).catch(() => {}); setCopied(id); setTimeout(() => setCopied(''), 1500) }
  const small = { fontSize: 13, color: DIM, lineHeight: 1.5 }
  const copyBtn = (text: string, id: string, label: string) => (
    <button onClick={() => copy(text, id)} style={{ height: 34, padding: '0 12px', borderRadius: 8, border: `1px solid ${LINE}`, background: 'transparent', color: copied === id ? GREEN : INK, fontSize: 13, cursor: 'pointer' }}>{copied === id ? 'Copied' : label}</button>
  )
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={card}>
        <b>Research: what&apos;s working in our niche</b>
        <span style={small}>Reads the top posts on our hashtags, finds what they talk about, and writes 5 new ideas our way. Each idea = film 1 video, cut 3 clips. Runs every Monday by itself.</span>
        <button style={{ ...goldBtn, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => run()}>{busy ? 'Working…' : 'Run now'}</button>
        {msg && <span style={small}>{msg}</span>}
        <span style={small}>Or paste captions from top posts (a blank line between each post):</span>
        <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={5} placeholder="Paste captions here…" style={{ ...input, resize: 'vertical' }} />
        <button style={{ ...goldBtn, background: 'transparent', color: GOLD, border: `1px solid ${GOLD}`, opacity: busy || !paste.trim() ? 0.5 : 1 }} disabled={busy || !paste.trim()} onClick={() => run(paste)}>Write ideas from these</button>
        {r && <span style={small}>Last run {la(r.ranAt)} · {r.hashtags.map((h) => '#' + h).join(' ')}</span>}
      </div>
      <div style={card}>
        <b>Your voice</b>
        <span style={small}>Every caption and idea is written to sound like this. Build it from your own posts, or edit it and save.</span>
        <textarea value={voice} onChange={(e) => setVoice(e.target.value)} rows={8} style={{ ...input, resize: 'vertical', fontSize: 14 }} />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button style={{ ...goldBtn, opacity: vBusy ? 0.6 : 1 }} disabled={vBusy} onClick={() => voiceAct('voice-build')}>{vBusy ? 'Working…' : 'Build from my posts'}</button>
          <button style={{ ...goldBtn, background: 'transparent', color: GOLD, border: `1px solid ${GOLD}`, opacity: vBusy ? 0.6 : 1 }} disabled={vBusy} onClick={() => voiceAct('voice-save')}>Save my edits</button>
        </div>
        {voiceInfo && <span style={small}>{voiceInfo}</span>}
      </div>
      {r && (
        <>
          <div style={card}>
            <b>What they talk about</b>
            {r.themes.map((t, i) => (
              <div key={i} style={{ borderTop: i ? `1px solid ${LINE}` : 'none', paddingTop: i ? 10 : 0 }}>
                <div style={{ fontWeight: 600 }}>{t.topic} <span style={{ color: DIM, fontWeight: 400 }}>· ~{t.posts} posts</span></div>
                <div style={small}>Her need: {t.need}</div>
                <div style={small}>Their angle: {t.angle}</div>
              </div>
            ))}
          </div>
          <b style={{ marginTop: 4 }}>5 new ideas for us</b>
          {r.ideas.map((d, i) => (
            <div key={i} style={card}>
              <div style={{ fontWeight: 700, fontSize: 17 }}>{i + 1}. {d.title}</div>
              <div style={{ color: GOLD, fontWeight: 600 }}>&ldquo;{d.hook}&rdquo;</div>
              <div style={small}><b style={{ color: INK }}>Film:</b> {d.film}</div>
              <div style={small}><b style={{ color: INK }}>3 clips:</b>{d.clips.map((c, k) => <div key={k}>{k + 1}) {c}</div>)}</div>
              <div style={{ ...small, whiteSpace: 'pre-wrap' }}><b style={{ color: INK }}>Caption:</b> {d.caption}</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {copyBtn(d.caption, `c${i}`, 'Copy caption')}
                {copyBtn(d.higgsfield, `h${i}`, 'Copy Higgsfield prompt')}
              </div>
            </div>
          ))}
          <details style={card}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Top posts we read ({r.posts.length})</summary>
            {r.posts.map((p, i) => (
              <div key={i} style={small}>#{p.tag} · {p.likes} likes · {p.comments} comments · <a href={p.link} target="_blank" rel="noreferrer" style={{ color: GOLD }}>open</a><br />{p.caption.slice(0, 160)}{p.caption.length > 160 ? '…' : ''}</div>
            ))}
          </details>
          {r.notes.length > 0 && <span style={small}>Notes: {r.notes.join(' · ')}</span>}
        </>
      )}
    </div>
  )
}

type BfPost = { id: string; label: string; caption: string | null; status: string; error_message: string | null; scheduled_at: string; published_at: string | null }
function BufferCard() {
  const [d, setD] = useState<{ ready: boolean; apps: { app: string; label: string; name: string }[]; error?: string | null; posts: BfPost[] } | null>(null)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const load = () => fetch('/api/admin/mm/buffer').then((x) => (x.ok ? x.json() : null)).then((j) => j && setD(j)).catch(() => {})
  useEffect(() => { load() }, [])
  async function send(app: string, label: string) {
    setBusy(app); setMsg(`Sending to ${label}…`)
    const r = await fetch('/api/admin/mm/buffer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ app }) }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : {}
    setMsg(r?.ok ? `Sent. It shows up on ${label} in a few minutes.` : `Did not post: ${j.error || 'no answer'}`)
    setBusy(''); load()
  }
  if (!d) return null
  return (
    <section style={card} aria-label="Other apps">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Other apps (Buffer)</h2>
        <span style={{ color: d.apps.length ? GREEN : GOLD, fontWeight: 700, fontSize: 14 }}>{!d.ready ? 'Key not in Vercel yet' : d.apps.length ? `Connected · ${d.apps.map((a) => a.label).join(', ')}` : 'Nothing connected'}</span>
      </div>
      <span style={{ color: DIM, fontSize: 13 }}>Every reel that posts to Instagram goes to these apps by itself, each hour. Daily stories go to Facebook too.</span>
      {d.error && <span role="alert" style={{ color: RED, fontSize: 14 }}>{d.error}</span>}
      {d.apps.length > 0 && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {d.apps.map((a) => <button key={a.app} style={{ ...goldBtn, opacity: busy ? 0.6 : 1 }} disabled={!!busy} onClick={() => send(a.app, a.label)}>{busy === a.app ? 'Sending…' : `Post latest to ${a.label}`}</button>)}
      </div>}
      {msg && <span role="status" style={{ fontSize: 14 }}>{msg}</span>}
      {d.posts.map((p) => (
        <div key={p.id} style={{ fontSize: 13, color: DIM, borderTop: `1px solid ${LINE}`, paddingTop: 8 }}>
          <b style={{ color: p.status === 'published' ? GREEN : p.status === 'failed' ? RED : GOLD }}>{p.label} · {p.status === 'publishing' ? 'on its way' : p.status}</b> · {la(p.published_at || p.scheduled_at)} · {(p.caption || '').slice(0, 70)}
          {p.error_message && <div>{p.error_message}</div>}
        </div>
      ))}
    </section>
  )
}

type TtPost = { id: string; caption: string | null; status: string; error_message: string | null; scheduled_at: string; published_at: string | null }
function TikTokCard() {
  const [d, setD] = useState<{ keys: boolean; connected: boolean; name: string | null; posts: TtPost[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const load = () => fetch('/api/admin/mm/tiktok').then((x) => x.json()).then(setD).catch(() => {})
  useEffect(() => {
    load()
    const q = new URLSearchParams(window.location.search)
    if (q.get('tt') === 'connected') setMsg('TikTok connected.')
    if (q.get('tt') === 'error') setMsg(`TikTok connect did not finish: ${q.get('why') || ''}`)
  }, [])
  async function test() {
    setBusy(true); setMsg('Posting to TikTok… this takes about a minute.')
    const r = await fetch('/api/admin/mm/tiktok', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'test' }) }).catch(() => null)
    const j = r ? await r.json().catch(() => ({})) : {}
    setMsg(r?.ok ? (j.privacy === 'SELF_ONLY' ? 'Posted to TikTok as private (until TikTok approves the app).' : 'Posted to TikTok.') : `Did not post: ${j.error || 'no answer'}`)
    setBusy(false); load()
  }
  if (!d) return null
  return (
    <section style={card} aria-label="TikTok">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>TikTok</h2>
        <span style={{ color: d.connected ? GREEN : GOLD, fontWeight: 700, fontSize: 14 }}>{d.connected ? `Connected${d.name ? ` · ${d.name}` : ''}` : d.keys ? 'Not connected' : 'Keys not in Vercel yet'}</span>
      </div>
      <span style={{ color: DIM, fontSize: 13 }}>Every reel that posts to Instagram is copied here automatically, each hour.</span>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {d.keys && <a href="/api/social/connect?platform=tiktok" style={{ ...goldBtn, display: 'inline-flex', alignItems: 'center', textDecoration: 'none', ...(d.connected ? { background: 'transparent', color: GOLD, border: `1px solid ${GOLD}` } : {}) }}>{d.connected ? 'Reconnect TikTok' : 'Connect TikTok'}</a>}
        {d.connected && <button style={{ ...goldBtn, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={test}>{busy ? 'Posting…' : 'Post latest reel now'}</button>}
      </div>
      {msg && <span role="status" style={{ fontSize: 14 }}>{msg}</span>}
      {d.posts.map((p) => (
        <div key={p.id} style={{ fontSize: 13, color: DIM, borderTop: `1px solid ${LINE}`, paddingTop: 8 }}>
          <b style={{ color: p.status === 'published' ? GREEN : p.status === 'failed' ? RED : GOLD }}>{p.status}</b> · {la(p.published_at || p.scheduled_at)} · {(p.caption || '').slice(0, 70)}
          {p.error_message && <div>{p.error_message}</div>}
        </div>
      ))}
    </section>
  )
}
