import Link from 'next/link'

// Friends | Community (2026-12-12): Connect gave its tab to Shop and moved
// here, one tap from Friends.
export default function FriendsCommunitySwitch({ on }: { on: 'friends' | 'community' }) {
  const pill = (active: boolean) => ({ flex: 1, height: 38, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 999, fontSize: 14, fontWeight: 600,
    background: active ? '#EDE7DA' : 'transparent', color: active ? '#021F16' : '#EDE7DA' } as const)
  return (
    <div className="max-w-2xl mx-auto px-4 pt-4">
      <div className="flex p-1 rounded-full" style={{ border: '1px solid rgba(237,231,218,.12)' }}>
        <Link href="/plan/friends" aria-current={on === 'friends' ? 'page' : undefined} className="nf-press" style={pill(on === 'friends')}>Friends</Link>
        <Link href="/plan/community" aria-current={on === 'community' ? 'page' : undefined} className="nf-press" style={pill(on === 'community')}>Community</Link>
      </div>
    </div>
  )
}
