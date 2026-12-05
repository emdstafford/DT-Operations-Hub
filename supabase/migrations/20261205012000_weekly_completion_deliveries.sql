create table public.weekly_completion_deliveries (
  period_end date primary key,
  claim_token uuid not null unique default gen_random_uuid(),
  claimed_at timestamptz not null default now(),
  sent_at timestamptz
);

alter table public.weekly_completion_deliveries enable row level security;
revoke all on public.weekly_completion_deliveries from public, anon, authenticated;
grant select, insert, update on public.weekly_completion_deliveries to service_role;
