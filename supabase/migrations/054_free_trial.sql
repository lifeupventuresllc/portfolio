-- 054: 3-day free trial, then $10.99/month (2026-12-04, Asa).
-- trial_started_at: set the first time she opens the app (guests too). People
--   already in the app get it set on their next visit = 3 fresh days from launch.
-- app_sub_status: Stripe's subscription status for the $10.99 plan
--   (active / trialing / past_due / canceled / unpaid …), kept in sync by
--   app/api/webhooks/stripe. Null = never subscribed.
alter table profiles add column if not exists trial_started_at timestamptz;
alter table profiles add column if not exists app_sub_status text;
alter table profiles add column if not exists app_sub_id text;
create index if not exists idx_profiles_app_sub_id on profiles(app_sub_id);
