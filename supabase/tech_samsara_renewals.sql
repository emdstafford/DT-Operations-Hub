-- Samsara contract register and asset snapshots. No customer billing or device data belongs in source control.
-- Retains the existing Tech Invoices authorization boundary.
create table if not exists public.tech_samsara_contracts (
  order_ref text primary key check (length(trim(order_ref)) > 0),
  label text not null check (length(trim(label)) > 0),
  quote_number text,
  kind text not null check (kind in ('renewal','add_on')),
  state text not null default 'review' check (state in ('active','review','historical')),
  issued_on date,
  starts_on date,
  renews_on date,
  date_confirmed boolean not null default false,
  term_months integer check (term_months > 0),
  recurring_invoice numeric(12,2) check (recurring_invoice >= 0),
  first_invoice numeric(12,2) check (first_invoice >= 0),
  previous_order_ref text,
  source_file text,
  notes text,
  lines jsonb not null default '[]'::jsonb check (jsonb_typeof(lines) = 'array'),
  updated_at timestamptz not null default now(),
  check (renews_on is null or starts_on is null or renews_on > starts_on),
  check (previous_order_ref is null or previous_order_ref <> order_ref)
);
create table if not exists public.tech_samsara_assets (
  serial text primary key check (length(trim(serial)) > 0),
  model text not null,
  category text not null check (category in ('vehicle_gateway','camera','asset_gateway')),
  asset_name text,
  activation_status text,
  last_connected date,
  observed_on date,
  order_ref text,
  source_file text,
  updated_at timestamptz not null default now()
);
create index if not exists tech_samsara_contracts_renewal_idx on public.tech_samsara_contracts (renews_on);
alter table public.tech_invoices add column if not exists samsara_contract_ref text references public.tech_samsara_contracts(order_ref);
grant insert (samsara_contract_ref) on public.tech_invoices to authenticated;
grant update (samsara_contract_ref) on public.tech_invoices to authenticated;
alter table public.tech_samsara_contracts enable row level security;
alter table public.tech_samsara_assets enable row level security;
revoke all on public.tech_samsara_contracts, public.tech_samsara_assets from anon, authenticated;
grant select, insert, update on public.tech_samsara_contracts, public.tech_samsara_assets to authenticated;
drop policy if exists "Tech invoice team reads contracts" on public.tech_samsara_contracts;
create policy "Tech invoice team reads contracts" on public.tech_samsara_contracts for select to authenticated using (lower(coalesce((select auth.jwt()) ->> 'email', '')) in ('estafford@dtexpress.net','ccochran@dtexpress.net'));
drop policy if exists "Tech invoice team inserts contracts" on public.tech_samsara_contracts;
create policy "Tech invoice team inserts contracts" on public.tech_samsara_contracts for insert to authenticated with check (lower(coalesce((select auth.jwt()) ->> 'email', '')) in ('estafford@dtexpress.net','ccochran@dtexpress.net'));
drop policy if exists "Tech invoice team updates contracts" on public.tech_samsara_contracts;
create policy "Tech invoice team updates contracts" on public.tech_samsara_contracts for update to authenticated using (lower(coalesce((select auth.jwt()) ->> 'email', '')) in ('estafford@dtexpress.net','ccochran@dtexpress.net')) with check (lower(coalesce((select auth.jwt()) ->> 'email', '')) in ('estafford@dtexpress.net','ccochran@dtexpress.net'));
drop policy if exists "Tech invoice team reads assets" on public.tech_samsara_assets;
create policy "Tech invoice team reads assets" on public.tech_samsara_assets for select to authenticated using (lower(coalesce((select auth.jwt()) ->> 'email', '')) in ('estafford@dtexpress.net','ccochran@dtexpress.net'));
drop policy if exists "Tech invoice team inserts assets" on public.tech_samsara_assets;
create policy "Tech invoice team inserts assets" on public.tech_samsara_assets for insert to authenticated with check (lower(coalesce((select auth.jwt()) ->> 'email', '')) in ('estafford@dtexpress.net','ccochran@dtexpress.net'));
drop policy if exists "Tech invoice team updates assets" on public.tech_samsara_assets;
create policy "Tech invoice team updates assets" on public.tech_samsara_assets for update to authenticated using (lower(coalesce((select auth.jwt()) ->> 'email', '')) in ('estafford@dtexpress.net','ccochran@dtexpress.net')) with check (lower(coalesce((select auth.jwt()) ->> 'email', '')) in ('estafford@dtexpress.net','ccochran@dtexpress.net'));
