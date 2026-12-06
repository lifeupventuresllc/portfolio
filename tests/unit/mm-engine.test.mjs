// Run: node tests/unit/mm-engine.test.mjs  (compiles lib/mm with sucrase on the fly)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { transform } from 'sucrase'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const out = join(root, 'node_modules/.cache/mm-test')
mkdirSync(out, { recursive: true })
for (const f of ['messages', 'engine', 'content']) {
  let src = readFileSync(join(root, `lib/mm/${f}.ts`), 'utf8')
  if (f === 'content') src = src.replace(/^import Anthropic.*$/m, '').replace(/^import \{ anthropicConfigured \}.*$/m, 'const anthropicConfigured = () => false')
  const js = transform(src, { transforms: ['typescript'] }).code.replace(/from '\.\/(\w+)'/g, "from './$1.mjs'")
  writeFileSync(join(out, `${f}.mjs`), js)
}
const M = await import(pathToFileURL(join(out, 'messages.mjs')))
const E = await import(pathToFileURL(join(out, 'engine.mjs')))
const C = await import(pathToFileURL(join(out, 'content.mjs')))

const S = { cold_cap: 2, warm_cap: 3, cold_paused: false, pause_reason: null, price_line: "It's $10.99 a month. Less than a water bottle a day.", link: 'https://www.asaluke.io' }
const now = new Date('2026-12-06T18:00:00Z')
let n = 0
const lead = (o = {}) => ({ id: String(++n), account: 'lyfeupfitness', handle: 'h' + n, first_name: null, temperature: 'warm', source: 'follower', context: null, opener: null, opener_key: 'asa_follower', status: 'new', step: 'opener', due_at: now.toISOString(), touch_count: 0, contacted_at: null, replied_at: null, last_message: null, last_reply: null, flag: null, created_at: `2026-12-0${n % 9 + 1}T00:00:00Z`, ...o })

test("Asa's follower opener is word for word", () => {
  assert.equal(M.OPENERS.asa_follower('Jasmine'), "Hey Jasmine! I built a wellness app for women who put everyone else first. I think it'll help you out. It gives you small daily wins, nothing crazy, plus what to eat so you don't have to think about it: your plan, food spots near you, and a built-in cookbook. I think you'll benefit from it. Can I send it to you?")
  assert.match(M.LINK_FULL('https://www.asaluke.io'), /^💛 Here’s the link: |^💛 Here's the link: https:\/\/www\.asaluke\.io/)
})

test('follow-up timeline: opener → d1 (+1d) → d3 (+2d) → d7 (+4d) → nurture', () => {
  let l = lead()
  let p = E.afterSent(l, now); assert.equal(p.status, 'contacted'); assert.equal(p.step, 'd1'); assert.equal(Date.parse(p.due_at) - now.getTime(), 864e5)
  l = { ...l, ...p }; p = E.afterSent(l, now); assert.equal(p.step, 'd3'); assert.equal(Date.parse(p.due_at) - now.getTime(), 2 * 864e5)
  l = { ...l, ...p }; p = E.afterSent(l, now); assert.equal(p.step, 'd7')
  l = { ...l, ...p }; p = E.afterSent(l, now); assert.equal(p.status, 'nurture'); assert.equal(p.step, null)
})

test('replies: yes → link, stop → dnc ack then never again, health → flagged', () => {
  assert.equal(E.afterReply(lead(), 'Yes please!', now).step, 'link')
  const stop = E.afterReply(lead(), 'not interested', now); assert.equal(stop.status, 'dnc'); assert.equal(stop.step, 'stop_ack')
  assert.equal(E.afterSent(lead({ step: 'stop_ack', status: 'dnc' }), now).status, 'dnc')
  assert.equal(E.afterSent(lead({ step: 'stop_ack', status: 'dnc' }), now).step, null)
  assert.equal(E.afterReply(lead(), "I'm pregnant, is it safe?", now).flag, 'health')
  assert.match(E.messageFor(lead({ step: 'reply', last_reply: 'how much is it?' }), S), /\$10\.99 a month/)
})

test('queue: replies first, warm before cold, caps respected, dnc never shown', () => {
  const ls = [lead({ temperature: 'cold', source: 'cold_comment' }), lead({ temperature: 'cold', source: 'cold_comment' }), lead({ temperature: 'cold', source: 'cold_comment' }),
    lead(), lead(), lead(), lead(), lead({ step: 'link', status: 'replied' }), lead({ status: 'dnc', step: null }), lead({ due_at: '2030-01-01T00:00:00Z' })]
  const q = E.buildQueue(ls, S, now, 0, 0)
  assert.equal(q[0].step, 'link')
  assert.equal(q.filter((l) => l.temperature === 'cold').length, 2)
  assert.equal(q.filter((l) => l.temperature === 'warm' && l.step === 'opener').length, 3)
  assert.ok(!q.some((l) => l.status === 'dnc'))
  assert.equal(E.buildQueue(ls, { ...S, cold_paused: true }, now, 0, 0).filter((l) => l.temperature === 'cold').length, 0)
  assert.equal(E.buildQueue(ls, S, now, 2, 0).filter((l) => l.temperature === 'cold').length, 0)
})

test('cold safety: cap grows only after week 1 with healthy replies; pause on bad replies', () => {
  assert.equal(E.coldCapFor('2026-12-01', '2026-12-05', 0.2), 15)
  assert.equal(E.coldCapFor('2026-12-01', '2026-12-08', 0.2), 20)
  assert.equal(E.coldCapFor('2026-12-01', '2026-12-08', 0.01), 15)
  assert.equal(E.shouldPauseCold(40, 0), true)
  assert.equal(E.shouldPauseCold(40, 4), false)
  assert.equal(E.shouldPauseCold(10, 0), false)
})

test('cold openers rotate, never the same body twice in a row', () => {
  const a = M.pickColdBody(null), b = M.pickColdBody(a), c = M.pickColdBody(b)
  assert.notEqual(a, b); assert.notEqual(b, c)
  assert.match(M.coldOpener('Saw your comment, the tried-everything part hit home.', a, 'Kia'), /^Hey Kia! Saw your comment/)
})

test('handles: @, links, names', () => {
  assert.equal(E.cleanHandle('https://www.instagram.com/Some.Name_1/?hl=en'), 'some.name_1')
  assert.equal(E.cleanHandle('@Jas'), 'jas')
})

test('scheduling: stories at LA times, no double-booking, reels 11:30 PT', () => {
  const t = C.laToUtc('2026-12-07', '11:30'); assert.equal(t.toISOString(), '2026-12-07T19:30:00.000Z')
  const first = C.nextOpenSlot('story', [], now)
  const second = C.nextOpenSlot('story', [first], now)
  assert.ok(second > first)
  const reel = C.nextOpenSlot('reel', [], new Date('2026-12-06T12:00:00Z'))
  assert.equal(reel.toISOString(), '2026-12-06T19:30:00.000Z')
})

test('tester fixes: everyday "stop" sentences are not opt-outs; $ means price; dnc stays dnc', () => {
  assert.notEqual(M.classifyReply("I can't stop eating at night"), 'stop')
  assert.equal(M.classifyReply('Stop'), 'stop')
  assert.equal(M.classifyReply('please stop messaging me'), 'stop')
  assert.equal(M.classifyReply('not interested'), 'stop')
  assert.equal(M.classifyReply("It's $10?"), 'price')
  const r = E.afterReply(lead({ status: 'dnc', step: null }), 'yes please', now)
  assert.equal(r.status, 'dnc'); assert.equal(r.step, null)
})

test('posting times stay right on clock-change days', () => {
  assert.equal(C.laToUtc('2027-03-14', '08:30').toISOString(), '2027-03-14T15:30:00.000Z') // PDT
  assert.equal(C.laToUtc('2026-11-01', '08:30').toISOString(), '2026-11-01T16:30:00.000Z') // PST
})
