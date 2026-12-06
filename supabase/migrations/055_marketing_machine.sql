-- Marketing Machine (2026-12-05) — run once in Supabase SQL editor.
-- Safe to run twice. Also finishes 028 (content_settings + scheduled_posts
-- columns), which was never run on prod.

-- ---------- 028 (never run on prod), copied verbatim ----------
-- Bulk video upload + AI caption generation for the Content Engine, plus the
-- schema hooks the Outreach Engine's AI drafting needs. Audience/voice (male
-- trainer voice, African-American women audience, tabloid hook style) is fixed
-- in lib/content-ai.ts and lib/outreach-ai.ts on purpose, not stored here — this
-- table only holds the part Asa should be able to edit himself (structure/cadence).

CREATE TABLE IF NOT EXISTS content_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  caption_template TEXT NOT NULL DEFAULT
$$STRUCTURE:
1. All-caps curiosity-gap hook as the first line.
2. 2-3 sentence body — deliver real value or insight tied to the hook, tabloid-style framing.
3. End with one clear DM call-to-action using a single keyword (e.g. "DM me 'FIX' and I'll send it").
4. Hashtags: 8-12 total, mix of niche and broad reach tags.$$,
  -- instagram/tiktok only — matches the platform values scheduled_posts and
  -- lib/social.ts actually publish to. YouTube Shorts isn't wired up end-to-end
  -- (no OAuth flow, no publish function), so it's left out rather than promised.
  cadence JSONB NOT NULL DEFAULT '{
    "instagram": {"per_week": 7, "times": ["09:00"]},
    "tiktok": {"per_week": 7, "times": ["09:00"]}
  }'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Single-row settings table — seed the one row it'll ever need.
INSERT INTO content_settings (id) SELECT gen_random_uuid() WHERE NOT EXISTS (SELECT 1 FROM content_settings);

ALTER TABLE content_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "service content_settings" ON content_settings;
CREATE POLICY "service content_settings" ON content_settings FOR ALL USING (true) WITH CHECK (true);

-- Groups a bulk upload together and keeps the one-line note that produced each
-- caption, so a post can be regenerated/debugged without re-asking Asa for it.
ALTER TABLE scheduled_posts ADD COLUMN IF NOT EXISTS batch_id UUID;
ALTER TABLE scheduled_posts ADD COLUMN IF NOT EXISTS source_note TEXT;

CREATE INDEX IF NOT EXISTS idx_scheduled_posts_batch ON scheduled_posts(batch_id) WHERE batch_id IS NOT NULL;


-- ---------- posts: which Instagram account + reel/story/feed ----------
ALTER TABLE scheduled_posts ADD COLUMN IF NOT EXISTS account TEXT;      -- 'lyfeupfitness' | '_asaluke'
ALTER TABLE scheduled_posts ADD COLUMN IF NOT EXISTS ig_kind TEXT;      -- 'reel' | 'story' | 'feed'
ALTER TABLE scheduled_posts ADD COLUMN IF NOT EXISTS pillar TEXT;       -- workout | meal | myth | result | bts
ALTER TABLE scheduled_posts ADD COLUMN IF NOT EXISTS keyword TEXT;      -- READY | MEALS | WORKOUT
ALTER TABLE scheduled_posts ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ; -- when a run started posting it
CREATE INDEX IF NOT EXISTS idx_scheduled_posts_due ON scheduled_posts(status, scheduled_at);

-- ---------- social accounts: more than one Instagram ----------
ALTER TABLE social_accounts ADD COLUMN IF NOT EXISTS handle TEXT;      -- lower-case username
ALTER TABLE social_accounts ADD COLUMN IF NOT EXISTS api TEXT DEFAULT 'facebook'; -- 'facebook' | 'instagram'

-- ---------- leads ----------
CREATE TABLE IF NOT EXISTS mm_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account TEXT NOT NULL CHECK (account IN ('lyfeupfitness', '_asaluke')),
  handle TEXT NOT NULL,                 -- instagram username, no @, lower-case
  first_name TEXT,
  temperature TEXT NOT NULL DEFAULT 'warm' CHECK (temperature IN ('warm', 'cold')),
  source TEXT NOT NULL DEFAULT 'follower',
  context TEXT,                         -- her comment / why she is here
  opener TEXT,                          -- the exact first message (personalised)
  opener_key TEXT,                      -- which library message, for reply-rate tracking
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN
    ('new','contacted','replied','link_sent','signed_up','activated','nurture','dnc','skipped')),
  step TEXT,                            -- next thing due: opener | link | d1 | d3 | d7
  due_at TIMESTAMPTZ DEFAULT now(),     -- when it shows in the Send Queue
  touch_count INT NOT NULL DEFAULT 0,
  contacted_at TIMESTAMPTZ,
  replied_at TIMESTAMPTZ,
  last_message TEXT,
  last_reply TEXT,
  flag TEXT,                            -- 'health' | 'complaint' | … → needs Asa
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (account, handle)
);
CREATE INDEX IF NOT EXISTS idx_mm_leads_queue ON mm_leads(account, status, due_at);
ALTER TABLE mm_leads ENABLE ROW LEVEL SECURITY;  -- service role only

CREATE TABLE IF NOT EXISTS mm_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID REFERENCES mm_leads(id) ON DELETE CASCADE,
  account TEXT NOT NULL,
  kind TEXT NOT NULL,                   -- sent | reply | skip | yes | stop | signed_up | nurture
  step TEXT,
  message_key TEXT,
  temperature TEXT,
  body TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_mm_events_day ON mm_events(account, created_at);
ALTER TABLE mm_events ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS mm_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  cold_cap INT NOT NULL DEFAULT 15,     -- new cold DMs per account per day
  warm_cap INT NOT NULL DEFAULT 40,
  cold_paused BOOLEAN NOT NULL DEFAULT false,
  pause_reason TEXT,
  price_line TEXT NOT NULL DEFAULT 'It''s $10.99 a month. Less than a water bottle a day.',
  link TEXT NOT NULL DEFAULT 'https://www.asaluke.io',
  started_on DATE NOT NULL DEFAULT CURRENT_DATE,
  cap_manual BOOLEAN NOT NULL DEFAULT false,  -- Asa set the cap himself → no auto growth
  cap_grown_on DATE,                          -- last day the cap grew (+5 max once a day)
  resumed_at TIMESTAMPTZ,                     -- Asa turned cold back on; auto-pause only looks after this
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE mm_settings ADD COLUMN IF NOT EXISTS cap_manual BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE mm_settings ADD COLUMN IF NOT EXISTS cap_grown_on DATE;
ALTER TABLE mm_settings ADD COLUMN IF NOT EXISTS resumed_at TIMESTAMPTZ;
INSERT INTO mm_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE mm_settings ENABLE ROW LEVEL SECURITY;

-- ---------- video + photo storage for posts (must be public: Instagram fetches it) ----------
INSERT INTO storage.buckets (id, name, public)
VALUES ('content-videos', 'content-videos', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- ---------- SECURITY: lock social tables to coaches + server only ----------
-- 010 let ANY signed-in user (every guest has an anonymous session) read
-- social_accounts — which will hold Instagram access tokens — and insert posts
-- the publisher would push to Instagram. No browser code uses these tables;
-- the server uses the service role, which skips RLS.
DROP POLICY IF EXISTS "Authenticated can view social_accounts" ON social_accounts;
DROP POLICY IF EXISTS "Authenticated can insert social_accounts" ON social_accounts;
DROP POLICY IF EXISTS "Authenticated can update social_accounts" ON social_accounts;
DROP POLICY IF EXISTS "Authenticated can delete social_accounts" ON social_accounts;
DROP POLICY IF EXISTS "Authenticated can view scheduled_posts" ON scheduled_posts;
DROP POLICY IF EXISTS "Authenticated can insert scheduled_posts" ON scheduled_posts;
DROP POLICY IF EXISTS "Authenticated can update scheduled_posts" ON scheduled_posts;
DROP POLICY IF EXISTS "Authenticated can delete scheduled_posts" ON scheduled_posts;
DROP POLICY IF EXISTS "service content_settings" ON content_settings;  -- 028 opened it to everyone
DROP POLICY IF EXISTS "Coaches manage scheduled_posts" ON scheduled_posts;
CREATE POLICY "Coaches manage scheduled_posts" ON scheduled_posts FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin','support')))
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('admin','support')));
-- social_accounts: no policy at all → only the server (service role) can touch tokens.
