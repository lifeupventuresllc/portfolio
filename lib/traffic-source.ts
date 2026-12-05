// Where a visitor came from. Links Asa sends carry a tag, e.g.
// asaluke.io/try?src=ig — we keep the first tag we see in this browser so it
// survives the /try → /plan hop, then /api/track/active saves it for good.

const SRC_KEY = 'luf_src'
const REF_KEY = 'luf_ref'

// Browser only. Call on any entry page; safe to call more than once.
export function captureSource() {
  try {
    const p = new URLSearchParams(window.location.search)
    const tag = (p.get('src') || p.get('utm_source') || '').trim().toLowerCase().slice(0, 40)
    if (tag && !localStorage.getItem(SRC_KEY)) localStorage.setItem(SRC_KEY, tag)
    const ref = document.referrer
    if (ref && !localStorage.getItem(REF_KEY)) {
      const host = new URL(ref).hostname
      if (host && host !== window.location.hostname) localStorage.setItem(REF_KEY, host)
    }
  } catch { /* private mode / bad referrer — just skip */ }
}

export function readSource(): { src: string | null; ref: string | null } {
  try {
    return { src: localStorage.getItem(SRC_KEY), ref: localStorage.getItem(REF_KEY) }
  } catch {
    return { src: null, ref: null }
  }
}

// No tag? Guess from the site that sent them.
export function srcFromReferrer(ref: string | null): string | null {
  if (!ref) return null
  const h = ref.toLowerCase()
  if (h.includes('instagram')) return 'ig'
  if (h.includes('tiktok')) return 'tiktok'
  if (h.includes('facebook') || h.includes('fb.')) return 'fb'
  if (h.includes('youtube')) return 'youtube'
  if (h.includes('google')) return 'google'
  if (h.includes('t.co') || h.includes('twitter') || h.includes('x.com')) return 'x'
  if (h.includes('mail')) return 'email'
  return h.replace(/^www\./, '')
}

// Plain-word names for the admin page.
const NAMES: Record<string, string> = {
  ig: 'Instagram', instagram: 'Instagram', igdm: 'Instagram DM', 'ig-dm': 'Instagram DM',
  tiktok: 'TikTok', tt: 'TikTok', fb: 'Facebook', facebook: 'Facebook',
  text: 'Text message', sms: 'Text message', email: 'Email', youtube: 'YouTube',
  google: 'Google', x: 'X / Twitter',
}
export function sourceName(src: string | null): string {
  if (!src) return 'Direct (text, DM, typed in)'
  return NAMES[src] || src
}
