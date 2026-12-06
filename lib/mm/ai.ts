import Anthropic from '@anthropic-ai/sdk'
import { anthropicConfigured } from '@/lib/food-estimate'
import { cleanHandle } from './engine'

// Reads a pasted block of Instagram comments (from a weight-loss post by a
// Black woman creator) and picks the women worth a personal DM, with one
// warm first line that references what SHE said. Never invents details.

export type PickedLead = { handle: string; first_name: string | null; comment: string; personal_line: string }

const MODELS = ['claude-haiku-5-5', 'claude-haiku-4-5-20251001']

const TOOL = {
  name: 'pick_women',
  description: 'Return the commenters worth a personal DM.',
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    properties: {
      picks: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            handle: { type: 'string', description: 'Instagram username exactly as shown, without @.' },
            first_name: { type: ['string', 'null'], description: 'Only if clearly shown (e.g. in the display name). Else null.' },
            comment: { type: 'string', description: 'What she wrote, verbatim, trimmed.' },
            personal_line: { type: 'string', description: 'ONE short, warm sentence that references her comment. e.g. "Saw your comment on [creator]\'s post, the \'tried everything\' part hit home." No pitch, no link, no emoji, no promises.' },
          },
          required: ['handle', 'first_name', 'comment', 'personal_line'],
        },
      },
    },
    required: ['picks'],
  },
}

const SYSTEM =
  'You help Asa, a wellness/fitness coach who built a wellness app for women who put everyone else first, find women to message. ' +
  'From pasted Instagram comments, pick commenters who show they personally want to lose weight, get consistent, feel better in their body, ' +
  'or asked a question ("this is me", "I need this", "how do I start", "I\'ve tried everything"). ' +
  'Skip: men, brands, coaches/trainers selling something, bots, spam, emoji-only comments, the post creator, and anyone negative. ' +
  'Never invent details that are not in her comment. Never mention weight numbers, health conditions, or her body. Warm, real, never pushy.'

export async function pickFromComments(pasted: string, creator: string | null): Promise<PickedLead[] | null> {
  if (!anthropicConfigured() || !pasted.trim()) return null
  const client = new Anthropic()
  const user = `${creator ? `Post by: ${creator}\n` : ''}Comments:\n${pasted.slice(0, 20000)}`
  for (const model of MODELS) {
    try {
      const msg = await client.messages.create({
        model, max_tokens: 4000, system: SYSTEM,
        tools: [TOOL], tool_choice: { type: 'tool', name: 'pick_women' },
        messages: [{ role: 'user', content: user }],
      })
      const block = msg.content.find((b) => b.type === 'tool_use')
      if (!block || block.type !== 'tool_use') return []
      const picks = ((block.input as { picks?: unknown[] }).picks || []) as PickedLead[]
      return picks
        .map((p) => ({ ...p, handle: cleanHandle(String(p.handle || '')), personal_line: String(p.personal_line || '').trim() }))
        .filter((p) => /^[a-z0-9._]{1,30}$/.test(p.handle))
    } catch (e) {
      if (model === MODELS[MODELS.length - 1]) { console.error('pickFromComments', e); return null }
    }
  }
  return null
}

// Pulls handles from a pasted list (one per line, @handles, or profile links).
export function parseHandles(text: string): { handle: string; first_name: string | null }[] {
  const seen = new Set<string>()
  const out: { handle: string; first_name: string | null }[] = []
  for (const raw of text.split(/[\n,]+/)) {
    const line = raw.trim()
    if (!line) continue
    // "Name @handle" or "@handle Name" or "handle"
    const m = line.match(/(?:instagram\.com\/|@)?([A-Za-z0-9._]{1,30})/g) || []
    const handleTok = m.find((t) => t.startsWith('@') || t.includes('instagram.com/')) || (line.split(/\s+/).length === 1 ? line : null)
    if (!handleTok) continue
    const handle = cleanHandle(handleTok)
    if (!/^[a-z0-9._]{1,30}$/.test(handle) || seen.has(handle)) continue
    seen.add(handle)
    const rest = line.replace(handleTok, '').replace(/[^A-Za-z\s'-]/g, ' ').trim().split(/\s+/)[0]
    out.push({ handle, first_name: rest && rest.length > 1 ? rest[0].toUpperCase() + rest.slice(1).toLowerCase() : null })
  }
  return out
}
