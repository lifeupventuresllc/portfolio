import { NextRequest, NextResponse } from 'next/server'
import { getInstagramAuthUrl, getTikTokAuthUrl } from '@/lib/social'
import crypto from 'crypto'
import { verifyAdmin } from '@/lib/admin-auth'

export async function GET(req: NextRequest) {
  if (!(await verifyAdmin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const platform = req.nextUrl.searchParams.get('platform')
  const state = crypto.randomBytes(16).toString('hex')

  if (platform === 'instagram') {
    return NextResponse.redirect(getInstagramAuthUrl(state))
  }

  if (platform === 'tiktok') {
    return NextResponse.redirect(getTikTokAuthUrl(state))
  }

  return NextResponse.json({ error: 'Invalid platform. Use ?platform=instagram or ?platform=tiktok' }, { status: 400 })
}
