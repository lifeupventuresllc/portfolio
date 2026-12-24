import { NextRequest, NextResponse } from 'next/server'
import { checkAdmin } from '@/lib/admin'
import { readResearch, runResearch } from '@/lib/mm/research'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// Research tab (lib/mm/research.ts): GET shows the latest report, POST runs it now.
export async function GET() {
  const { ok, svc } = await checkAdmin()
  if (!ok || !svc) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return NextResponse.json({ research: await readResearch(svc) })
}

export async function POST(req: NextRequest) {
  const { ok, svc } = await checkAdmin()
  if (!ok || !svc) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  const r = await runResearch(svc, typeof body.pasted === 'string' ? body.pasted.slice(0, 30000) : undefined)
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 502 })
  return NextResponse.json({ research: r })
}
