import { createServiceClient } from './supabase/server'

// 3-day free trial, then $10.99/month (migration 054).
export const TRIAL_DAYS = 3
export const APP_PRICE = { lookupKey: 'lyfe-up-app-1099', cents: 1099, name: 'Lyfe Up Fitness — Monthly' }

// Stripe statuses that still get the app. past_due = card failed, Stripe is
// retrying — keep her in while it retries.
const PAID = new Set(['active', 'trialing', 'past_due'])

export type Access =
  | { state: 'paid' }
  | { state: 'trial'; endsAt: string }
  | { state: 'locked' }

export async function getAccess(userId: string): Promise<Access> {
  const svc = createServiceClient()
  const { data: p } = await svc
    .from('profiles')
    .select('role, trial_started_at, app_sub_status')
    .eq('id', userId)
    .maybeSingle()

  // Coaches never get locked out.
  if (p?.role === 'admin' || p?.role === 'support') return { state: 'paid' }
  if (p?.app_sub_status && PAID.has(p.app_sub_status)) return { state: 'paid' }

  let started = p?.trial_started_at as string | null | undefined
  if (!started) {
    started = new Date().toISOString()
    // First visit since launch: the 3 days start now.
    if (p) await svc.from('profiles').update({ trial_started_at: started }).eq('id', userId).is('trial_started_at', null)
  }
  const endsAt = new Date(new Date(started).getTime() + TRIAL_DAYS * 864e5)
  if (Date.now() < endsAt.getTime()) return { state: 'trial', endsAt: endsAt.toISOString() }
  return { state: 'locked' }
}
