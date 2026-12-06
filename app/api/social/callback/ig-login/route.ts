import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { verifyAdmin } from '@/lib/admin-auth'
import { igExchangeCode } from '@/lib/mm/instagram'

const back = (q: string) => NextResponse.redirect(new URL(`/admin/machine?${q}`, process.env.NEXT_PUBLIC_APP_URL || 'https://www.asaluke.io'))

export async function GET(req: NextRequest) {
  if (!(await verifyAdmin())) return back('ig=forbidden')
  const code = req.nextUrl.searchParams.get('code')
  const state = req.nextUrl.searchParams.get('state')
  if (!code || !state || state !== req.cookies.get('ig_oauth_state')?.value) return back('ig=error&why=state')

  const r = await igExchangeCode(code)
  if ('error' in r) return back(`ig=error&why=${encodeURIComponent(r.error.slice(0, 80))}`)

  const svc = createServiceClient()
  // One active row per handle; both accounts stay connected side by side.
  await svc.from('social_accounts').update({ active: false }).eq('platform', 'instagram').eq('handle', r.username)
  const { error } = await svc.from('social_accounts').insert({
    platform: 'instagram', api: 'instagram', handle: r.username, account_name: r.username, account_id: r.userId,
    ig_user_id: r.userId, access_token: r.token, token_expires_at: r.expiresAt, active: true,
  })
  if (error) return back(`ig=error&why=${encodeURIComponent(error.message.slice(0, 80))}`)
  const res = back(`ig=connected&account=${encodeURIComponent(r.username)}`)
  res.cookies.delete('ig_oauth_state')
  return res
}
