import { NextResponse } from 'next/server'
import crypto from 'crypto'
import { verifyAdmin } from '@/lib/admin-auth'
import { igConfigured, igLoginUrl } from '@/lib/mm/instagram'

// Admin-only: start connecting one Instagram account (@lyfeupfitness or @_asaluke).
// Tap Connect, log in with the Lyfe Up Fitness Facebook profile, and pick the Instagram account(s) to share.
export async function GET() {
  if (!(await verifyAdmin())) return NextResponse.redirect(new URL('/login?redirect=/admin/machine', process.env.NEXT_PUBLIC_APP_URL || 'https://www.asaluke.io'))
  if (!igConfigured()) return NextResponse.redirect(new URL('/admin/machine?ig=not_configured', process.env.NEXT_PUBLIC_APP_URL || 'https://www.asaluke.io'))
  const state = crypto.randomBytes(16).toString('hex')
  const res = NextResponse.redirect(igLoginUrl(state))
  res.cookies.set('ig_oauth_state', state, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: 600, path: '/' })
  return res
}
