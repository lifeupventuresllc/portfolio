import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { verifyAdmin } from '@/lib/admin-auth'

function makeSupabase() {
  return createServiceClient()
}
let _supabase: ReturnType<typeof makeSupabase> | null = null
function supabase() {
  return (_supabase ??= makeSupabase())
}

// GET: List connected accounts
export async function GET() {
  if (!(await verifyAdmin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { data, error } = await supabase()
    .from('social_accounts')
    .select('id, platform, account_name, connected_at, active, token_expires_at')
    .eq('active', true)
    .order('connected_at', { ascending: false })

  if (error) return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  return NextResponse.json({ accounts: data })
}

// DELETE: Disconnect an account
export async function DELETE(req: NextRequest) {
  if (!(await verifyAdmin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { id } = await req.json()

  const { error } = await supabase()
    .from('social_accounts')
    .update({ active: false })
    .eq('id', id)

  if (error) return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  return NextResponse.json({ ok: true })
}
