import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import ShopView from '@/components/ShopView'

export const dynamic = 'force-dynamic'

// Shop tab (2026-12-12, Asa: "supplements, apparel for women, gear like
// weights… keep the page simple… high professional and minimalistic").
// Nothing is sold yet: every item is "Coming soon" with Notify me, so no one
// can pay for something that can't be delivered. Buy buttons come once Asa
// gives real products (name, photo, price, who ships).
export default async function ShopPage() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirect=/plan/shop')
  return <ShopView />
}
