-- 056: workout history + "Do this workout again" (2026-12-13, Asa approved:
-- "make it simple to use and access").
--
-- Before this, a finished workout left only a yes/no per day
-- (challenge_progress '__daily__') and loose set rows (workout_set_logs):
-- no workout name, no time, no reps, nothing to replay. One row here per
-- finished workout: what it was called, how long it took, the exact moves
-- (so she can do it again) and every set she logged (reps + weight).
--
-- The app works before this is run: history falls back to the done days +
-- set rows, and saving a session just fails quietly (lib/workout-history.ts).

create table if not exists workout_sessions (
  id            uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references challenge_enrollments(id) on delete cascade,
  user_id       uuid references auth.users(id) on delete set null,
  done_on       date not null,                 -- her local day
  title         text not null,
  minutes       integer,
  move_count    integer not null default 0,
  blocks        jsonb not null default '[]',   -- the moves as played (lib/workout-blocks.ts Block[])
  sets          jsonb not null default '[]',   -- [{name, set, reps, lb}] what she logged
  replay_of     uuid references workout_sessions(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists idx_workout_sessions_enrollment on workout_sessions(enrollment_id, done_on desc, created_at desc);

-- She reads and writes only her own rows (guests too: anonymous sessions
-- have a real auth.uid()). The server routes use the service role.
alter table workout_sessions enable row level security;
drop policy if exists "own read workout_sessions" on workout_sessions;
create policy "own read workout_sessions" on workout_sessions for select using (auth.uid() = user_id);
drop policy if exists "own insert workout_sessions" on workout_sessions;
create policy "own insert workout_sessions" on workout_sessions for insert with check (auth.uid() = user_id);
drop policy if exists "own update workout_sessions" on workout_sessions;
create policy "own update workout_sessions" on workout_sessions for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "own delete workout_sessions" on workout_sessions;
create policy "own delete workout_sessions" on workout_sessions for delete using (auth.uid() = user_id);
