import { NextResponse } from 'next/server'
import { stripe } from '@/lib/stripe'
import { createClient } from '@/lib/supabase/server'
import { getOrCreatePrice } from '@/lib/stripe-prices'
import { APP_PRICE } from '@/lib/access'

// Starts Stripe checkout for the $10.99/month plan (after the 3 free days).
export async function POST(req: Request) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const origin = new URL(req.url).origin
  const price = await getOrCreatePrice(APP_PRICE.lookupKey, APP_PRICE.cents, APP_PRICE.name)
  const meta = { type: 'app_subscription', userId: user.id }

  const session = await stripe().checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price, quantity: 1 }],
    client_reference_id: user.id,
    ...(user.email ? { customer_email: user.email } : {}),
    metadata: meta,
    subscription_data: { metadata: meta },
    allow_promotion_codes: true,
    success_url: `${origin}/api/subscribe/done?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/plan`,
  })
  return NextResponse.json({ url: session.url })
}
