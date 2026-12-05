-- 053: real daily active users + where each person came from (2026-12-04, Asa:
-- "the admin is to see how many active daily users the app has and this is
-- my benchmark measuring stick").
--
-- Guest accounts were NOT a real people count: 99 guests on 2026-11-21 did
-- zero actions, 70 of them in two one-hour bursts (bots / link previews).
-- So a person only lands here after a real tap inside the app
-- (components/TrackAppOpen.tsx → /api/track/active), once per person per
-- day (Los Angeles day). Read by /admin/users.

create table if not exists daily_active (
  user_id   uuid not null references auth.users(id) on delete cascade,
  day       date not null,
  is_guest  boolean not null default true,
  src       text,
  first_at  timestamptz not null default now(),
  primary key (user_id, day)
);
create index if not exists idx_daily_active_day on daily_active(day);

-- First place each person came from (the ?src= tag on the link, or the site
-- that sent them). Set once, never overwritten by a later visit.
create table if not exists user_source (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  src       text,
  referrer  text,
  first_at  timestamptz not null default now()
);

-- Server-only tables: RLS on with no policies, so only the service role
-- (the API route + admin page) can read or write them.
alter table daily_active enable row level security;
alter table user_source enable row level security;
