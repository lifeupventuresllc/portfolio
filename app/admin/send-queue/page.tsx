import { requireAdmin } from '@/lib/admin'
import SendQueue from '@/components/mm/SendQueue'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Send Queue' }

export default async function SendQueuePage() {
  await requireAdmin('/admin/send-queue')
  return <SendQueue />
}
