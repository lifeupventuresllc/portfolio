import Link from 'next/link'
import { requireAdmin } from '@/lib/admin'
import { laDay } from '@/lib/real-users'
import { addDays, buildReport, readReport, reportHtml, savedWeeks } from '@/lib/mm/report'
import EmailReport from '@/components/admin/EmailReport'

export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const maxDuration = 60
export const metadata = { title: 'Weekly report' }

// The weekly report: the last 7 days right now, plus every saved Monday report.
export default async function ReportPage({ searchParams }: { searchParams: { week?: string } }) {
  const { svc } = await requireAdmin('/admin/report')
  const today = laDay(new Date())
  const [weeks, saved] = await Promise.all([savedWeeks(svc), searchParams.week ? readReport(svc, searchParams.week) : null])
  const report = saved || (await buildReport(svc, addDays(today, -6), today))
  const pill = (on: boolean) => ({ padding: '10px 16px', borderRadius: 99, fontSize: 14, fontWeight: 700, textDecoration: 'none', border: '1px solid #E5A93C', background: on ? '#E5A93C' : 'transparent', color: on ? '#021F16' : '#E5A93C' })
  return (
    <main style={{ minHeight: '100vh', background: '#031a13', padding: '88px 14px 60px', color: '#EDE7DA' }}>
      <div style={{ maxWidth: 520, margin: '0 auto 16px', display: 'grid', gap: 14 }}>
        <Link href="/admin" style={{ color: '#E5A93C', fontSize: 15 }}>Back to admin</Link>
        <nav aria-label="Weeks" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link href="/admin/report" style={pill(!saved)}>Last 7 days</Link>
          {weeks.map((w) => <Link key={w} href={`/admin/report?week=${w}`} style={pill(saved?.from === w)}>{new Date(`${w}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })}</Link>)}
        </nav>
        <EmailReport week={saved?.from} />
      </div>
      <div dangerouslySetInnerHTML={{ __html: reportHtml(report) }} />
    </main>
  )
}
