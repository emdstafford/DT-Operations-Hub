-- OPTIONAL, review and test in a non-production database before applying.
-- No existing tables or policies are modified. No company documents are seeded here.
begin;
create table if not exists public.help_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 3 and 160),
  category text not null check (category in ('IT & computers','ADP Workforce Now','DT Intelligence Hub','Company procedures')),
  audience text not null check (audience in ('all','payroll','operations','fuel','admin')),
  body text not null check (char_length(trim(body)) between 10 and 20000),
  source text not null check (char_length(trim(source)) between 2 and 240),
  published boolean not null default false,
  allow_ai boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.help_documents enable row level security;
revoke all on public.help_documents from public, anon, authenticated;
grant select, insert, update on public.help_documents to authenticated;
-- Invoker rights: existing access tables' RLS remains in force.
create or replace function public.help_has_access(required_audience text)
returns boolean language sql stable security invoker set search_path = ''
as $$
 select auth.uid() is not null and case required_audience
  when 'admin' then exists(select 1 from public.approved_users u where u.active and u.email=lower(auth.jwt()->>'email') and u.role='admin')
  when 'operations' then exists(select 1 from public.approved_users u where u.active and u.email=lower(auth.jwt()->>'email') and u.role in ('admin','uploader','viewer'))
  when 'payroll' then exists(select 1 from public.payroll_tool_users u where u.active and u.email=lower(auth.jwt()->>'email'))
    and not exists(select 1 from public.approved_users u where u.active and u.email=lower(auth.jwt()->>'email') and u.role='dashboard_contracts_fuel_viewer')
  when 'fuel' then exists(select 1 from public.fuel_tool_users u where u.active and u.email=lower(auth.jwt()->>'email'))
  when 'all' then exists(select 1 from public.approved_users u where u.active and u.email=lower(auth.jwt()->>'email'))
    or exists(select 1 from public.payroll_tool_users u where u.active and u.email=lower(auth.jwt()->>'email'))
    or exists(select 1 from public.fuel_tool_users u where u.active and u.email=lower(auth.jwt()->>'email'))
    or exists(select 1 from public.tech_invoice_tool_users u where u.active and u.email=lower(auth.jwt()->>'email'))
  else false end;
$$;
revoke all on function public.help_has_access(text) from public, anon;
grant execute on function public.help_has_access(text) to authenticated;
drop policy if exists "help read permitted documents" on public.help_documents;
create policy "help read permitted documents" on public.help_documents for select to authenticated
using ((published and (select public.help_has_access(audience))) or (select public.help_has_access('admin')));
drop policy if exists "help admin insert" on public.help_documents;
create policy "help admin insert" on public.help_documents for insert to authenticated
with check ((select public.help_has_access('admin')));
drop policy if exists "help admin update" on public.help_documents;
create policy "help admin update" on public.help_documents for update to authenticated
using ((select public.help_has_access('admin'))) with check ((select public.help_has_access('admin')));
commit;
