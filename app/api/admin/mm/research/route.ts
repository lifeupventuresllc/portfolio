import { NextRequest, NextResponse } from 'next/server'
import { checkAdmin } from '@/lib/admin'
import { readResearch, runResearch } from '@/lib/mm/research'
import { DEFAULT_VOICE, buildVoice, getVoice, saveVoice } from '@/lib/mm/voice'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// Research tab (lib/mm/research.ts): GET shows the latest report, POST runs it now.
export async function GET() {
  const { ok, svc } = await checkAdmin()
  if (!ok || !svc) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const [research, voice] = await Promise.all([readResearch(svc), getVoice(svc)])
  return NextResponse.json({ research, voice: voice || { text: DEFAULT_VOICE, builtAt: null, from: 0 } })
}

export async function POST(req: NextRequest) {
  const { ok, svc } = await checkAdmin()
  if (!ok || !svc) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  if (body.action === 'voice-build' || body.action === 'voice-save') {
    const v = body.action === 'voice-build' ? await buildVoice(svc) : await saveVoice(svc, String(body.text || '').trim() || DEFAULT_VOICE)
    if ('error' in v) return NextResponse.json({ error: v.error }, { status: 502 })
    return NextResponse.json({ voice: v })
  }
  const r = await runResearch(svc, typeof body.pasted === 'string' ? body.pasted.slice(0, 30000) : undefined)
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 502 })
  return NextResponse.json({ research: r })
}
