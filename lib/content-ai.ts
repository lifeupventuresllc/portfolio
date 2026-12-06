import Anthropic from '@anthropic-ai/sdk'
import { anthropicConfigured } from '@/lib/food-estimate'

// Generates a Content Engine post (hook/caption/CTA/hashtags) from a one-line
// note about a video. Audience (African-American women interested in fitness
// coaching) and voice (a male trainer — Asa — never written as if from a woman)
// are fixed here on purpose: he shouldn't have to re-specify them per video.
// content_settings.caption_template is the only user-editable layer, covering
// structure conventions (hook format, CTA style, hashtag count).

export type GeneratedCaption = {
  hook: string
  caption: string
  cta: string
  hashtags: string[]
}

const WRITE_POST_TOOL = {
  name: 'write_post',
  description: 'Write the hook, caption body, CTA, and hashtags for the post.',
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    properties: {
      hook: { type: 'string', description: "All-caps curiosity-gap first line." },
      caption: { type: 'string', description: '2-3 sentence body delivering real value tied to the hook.' },
      cta: { type: 'string', description: "Single-keyword DM call-to-action, e.g. \"DM me 'FIX' and I'll send it.\"" },
      hashtags: { type: 'array', items: { type: 'string' }, description: '8-12 hashtags, mix of niche and broad reach, each starting with #.' },
    },
    required: ['hook', 'caption', 'cta', 'hashtags'],
  },
}

const VOICE_SYSTEM_PROMPT =
  "You are writing a caption and hashtag set for a Life-Up Ventures fitness Instagram/TikTok Reel. " +
  "The audience is African-American women interested in fitness coaching. The voice is a male fitness " +
  "trainer (never write as if the speaker is a woman). Tone is tabloid-style and attention-grabbing — " +
  "curiosity-gap hooks, punchy delivery, real value underneath the hook, never clickbait with nothing behind it."

function parseCaption(input: unknown): GeneratedCaption {
  const o = (input || {}) as Record<string, unknown>
  const hashtags = Array.isArray(o.hashtags) ? o.hashtags.map(String).filter(Boolean) : []
  return {
    hook: String(o.hook || '').trim(),
    caption: String(o.caption || '').trim(),
    cta: String(o.cta || '').trim(),
    hashtags: hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)),
  }
}

export async function generateCaption(note: string, template: string): Promise<GeneratedCaption | null> {
  if (!anthropicConfigured() || !note.trim()) return null
  try {
    const client = new Anthropic()
    const msg = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 1024,
      system: `${VOICE_SYSTEM_PROMPT}\n\n${template}`,
      tools: [WRITE_POST_TOOL],
      tool_choice: { type: 'tool', name: 'write_post' },
      messages: [{ role: 'user', content: `The video is about: ${note}` }],
    })
    const block = msg.content.find((b) => b.type === 'tool_use')
    return block && block.type === 'tool_use' ? parseCaption(block.input) : null
  } catch { return null }
}
