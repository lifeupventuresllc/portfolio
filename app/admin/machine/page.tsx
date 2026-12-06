import { requireAdmin } from '@/lib/admin'
import MachineBoard from '@/components/mm/MachineBoard'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Marketing Machine' }

// Marketing Machine home (2026-12-05): setup checklist, numbers, add people,
// content queue for @lyfeupfitness (reels + stories) and @_asaluke (stories).
export default async function MachinePage({ searchParams }: { searchParams: { ig?: string; account?: string; why?: string } }) {
  const { svc } = await requireAdmin('/admin/machine')

  const [{ error: sqlErr }, { data: accts }, { data: bucket }] = await Promise.all([
    svc.from('mm_settings').select('id').eq('id', 1).maybeSingle(),
    svc.from('social_accounts').select('handle, token_expires_at, active, api').eq('platform', 'instagram').eq('active', true),
    svc.storage.getBucket('content-videos'),
  ])
  const connected = new Set((accts || []).filter((a) => a.api === 'instagram').map((a) => String(a.handle)))

  const setup = [
    { done: !sqlErr, label: 'Run SQL 055 in Supabase', how: 'Desktop → mm-055.sql → paste in Supabase SQL editor → Run' },
    { done: !!bucket, label: 'Video folder (made by SQL 055)', how: 'Comes with step 1' },
    { done: !!(process.env.INSTAGRAM_APP_ID && process.env.INSTAGRAM_APP_SECRET), label: 'Meta app for Instagram', how: 'See Desktop → Marketing-Machine-Setup.md, step 2' },
    { done: connected.has('lyfeupfitness'), label: 'Connect @lyfeupfitness', how: 'connect' },
    { done: connected.has('_asaluke'), label: 'Connect @_asaluke', how: 'connect' },
    { done: !!process.env.ANTHROPIC_API_KEY, label: 'Claude key (writes captions + openers)', how: 'Already in Vercel' },
  ]

  return <MachineBoard setup={setup} flash={searchParams.ig ? { ig: searchParams.ig, account: searchParams.account || '', why: searchParams.why || '' } : null} />
}
