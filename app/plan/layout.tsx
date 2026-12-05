import BottomTabBar from '@/components/BottomTabBar'
import TrackAppOpen from '@/components/TrackAppOpen'
import NextStepBar from '@/components/NextStepBar'
import TrialBar from '@/components/TrialBar'
import Paywall from '@/components/Paywall'
import { createClient } from '@/lib/supabase/server'
import { getAccess, TRIAL_DAYS, type Access } from '@/lib/access'

// Persistent 3-tab bottom nav across every /plan/* page — Today, Progress,
// Community. Padding-bottom on the wrapper keeps the fixed bar from ever
// covering page content, no per-page adjustment needed. TrackAppOpen is the
// Phase 2 passive signal — a real visit timestamp, no permission prompt.
//
// 3-day free trial, then $10.99/month (lib/access.ts): days 1–3 show the
// TrialBar on top; after that the Paywall replaces the app until she pays.
export default async function PlanLayout({ children }: { children: React.ReactNode }) {
  let access: Access = { state: 'paid' }
  try {
    const { data: { user } } = await createClient().auth.getUser()
    if (user) access = await getAccess(user.id)
  } catch (e) {
    // Never lock anyone out because of a hiccup checking access.
    console.error('plan layout access check:', e)
  }

  if (access.state === 'locked') {
    return (
      <>
        <TrackAppOpen />
        <Paywall />
      </>
    )
  }

  return (
    <>
      <TrackAppOpen />
      {access.state === 'trial' && <TrialBar endsAt={access.endsAt} totalDays={TRIAL_DAYS} />}
      {/* Bar height PLUS the iPhone home-indicator strip (2026-10-23, Asa:
          "sometimes you can't click all the buttons… it gets cut off") —
          pb-16 alone left the last ~34px of every page under the tab bar. */}
      <div style={{ paddingBottom: 'calc(4.5rem + env(safe-area-inset-bottom))' }}>{children}</div>
      <NextStepBar />
      <BottomTabBar />
    </>
  )
}
