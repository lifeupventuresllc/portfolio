import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { verifyAdmin } from '@/lib/admin-auth'
import { exchangeTikTokCode } from '@/lib/social'
import { ttUser } from '@/lib/mm/tiktok'

function makeSupabase() {
  return createServiceClient()
}
let _supabase: ReturnType<typeof makeSupabase> | null = null
function supabase() {
  return (_supabase ??= makeSupabase())
}

export async function GET(req: NextRequest) {
  if (!(await verifyAdmin())) return NextResponse.redirect(`https://www.asaluke.io/login?redirect=/admin`)
  const code = req.nextUrl.searchParams.get('code')
  const error = req.nextUrl.searchParams.get('error')

  if (error || !code) {
    return NextResponse.redirect(`https://www.asaluke.io/admin/machine?tt=error&why=${encodeURIComponent(error || 'no_code')}`)
  }

  const result = await exchangeTikTokCode(code)

  if (!result) {
    return NextResponse.redirect(`https://www.asaluke.io/admin/machine?tt=error&why=token_exchange_failed`)
  }

  // Deactivate any existing TikTok connections
  await supabase()
    .from('social_accounts')
    .update({ active: false })
    .eq('platform', 'tiktok')

  // Save new connection
  const me = await ttUser(result.accessToken)
  await supabase().from('social_accounts').insert({
    platform: 'tiktok',
    api: 'tiktok',
    handle: 'lyfeupfitness',
    account_name: me?.name || result.openId,
    account_id: result.openId,
    access_token: result.accessToken,
    refresh_token: result.refreshToken,
    token_expires_at: new Date(Date.now() + result.expiresIn * 1000).toISOString(),
  })

  return NextResponse.redirect(`https://www.asaluke.io/admin/machine?tt=connected`)
}
