import { NextResponse } from 'next/server'
import { stripe } from '@/lib/stripe'
import { createClient, createServiceClient } from '@/lib/supabase/server'

// Stripe sends her back here after paying. Unlock her right away instead of
// waiting on the webhook (which also does this — whichever lands first wins).
export async function GET(req: Request) {
  const url = new URL(req.url)
  const back = NextResponse.redirect(new URL('/plan', url.origin))
  const id = url.searchParams.get('session_id')
  if (!id) return back

  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return back

  try {
    const s = await stripe().checkout.sessions.retrieve(id)
    if (s.metadata?.type === 'app_subscription' && s.metadata.userId === user.id && s.status === 'complete' && s.subscription) {
      await createServiceClient().from('profiles').update({
        app_sub_status: 'active',
        app_sub_id: s.subscription as string,
        stripe_customer_id: s.customer as string,
      }).eq('id', user.id)
    }
  } catch (e) {
    console.error('subscribe/done:', e)
  }
  return back
}
