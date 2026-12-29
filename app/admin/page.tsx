import { requireAdmin } from '@/lib/admin'
import { loadAdminHome } from '@/lib/admin-home'
import AdminHome from '@/components/admin/AdminHome'

export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store' // always today's real numbers, never a saved copy
export const maxDuration = 60
export const metadata = { title: 'Admin' }

// Clean admin home (2026-12-29, Asa): only what matters, everything tappable.
// The old page with every tab lives on at /admin/old.
export default async function AdminPage() {
  const { svc } = await requireAdmin('/admin')
  return <AdminHome data={await loadAdminHome(svc)} />
}
