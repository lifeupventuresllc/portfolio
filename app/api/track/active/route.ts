import { NextResponse } from 'next/server'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { srcFromReferrer } from '@/lib/traffic-source'
import { MINE } from '@/lib/real-users'

// Marks this person as "used the app today". Called by TrackAppOpen only
// after a real tap/key press — bots and link previews never tap, so they
// never count. One row per person per Los Angeles day (see migration 053).
export async function POST(req: Request) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ ok: false }, { status: 401 })

  let body: { src?: unknown; ref?: unknown; mine?: unknown } = {}
  try { body = await req.json() } catch { /* empty body is fine */ }
  const ref = typeof body.ref === 'string' ? body.ref.slice(0, 120) : null
  const tag = typeof body.src === 'string' ? body.src.slice(0, 40) : null
  const svc = createServiceClient()

  // A guest on Asa's own browser is testing: mark it so no number counts it.
  // Signed-in people still count, whoever's browser they use.
  if (body.mine === true && user.is_anonymous) {
    await svc.from('user_source').upsert({ user_id: user.id, src: MINE }, { onConflict: 'user_id' })
    return NextResponse.json({ ok: true })
  }

  // First place they came from — set once, kept forever.
  const { data: known } = await svc.from('user_source').select('src').eq('user_id', user.id).maybeSingle()
  let src = known?.src ?? null
  if (!known) {
    src = tag || srcFromReferrer(ref)
    await svc.from('user_source').insert({ user_id: user.id, src, referrer: ref })
  } else if (!known.src && tag) {
    src = tag
    await svc.from('user_source').update({ src }).eq('user_id', user.id)
  }

  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })
  await svc.from('daily_active').upsert(
    { user_id: user.id, day, is_guest: !!user.is_anonymous, src },
    { onConflict: 'user_id,day', ignoreDuplicates: true },
  )
  return NextResponse.json({ ok: true })
}
