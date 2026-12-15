create table if not exists public.drug_test_reimbursement_period_settings (
  singleton boolean primary key default true check (singleton),
  period_start date not null,
  period_end date not null,
  pay_code text not null default 'DRG' check (length(trim(pay_code)) > 0),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  constraint drug_test_reimbursement_period_order check (period_end >= period_start)
);

create table if not exists public.drug_test_reimbursement_period_entries (
  period_start date not null,
  period_end date not null,
  company_code text not null check (length(trim(company_code)) > 0),
  file_number text not null check (length(trim(file_number)) > 0),
  employee_name text not null check (length(trim(employee_name)) > 0),
  hours numeric(8,2) not null default 1.00 check (hours >= 0),
  added_by uuid not null default auth.uid() references auth.users(id),
  updated_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (period_start, period_end, company_code, file_number),
  constraint drug_test_reimbursement_entry_period_order check (period_end >= period_start)
);

create index if not exists drug_test_reimbursement_period_entries_employee_idx
  on public.drug_test_reimbursement_period_entries (period_start, period_end, employee_name);

alter table public.drug_test_reimbursement_period_settings enable row level security;
alter table public.drug_test_reimbursement_period_entries enable row level security;

drop policy if exists "payroll users read drug test period settings" on public.drug_test_reimbursement_period_settings;
create policy "payroll users read drug test period settings"
  on public.drug_test_reimbursement_period_settings for select to authenticated
  using (public.is_payroll_tool_user());

drop policy if exists "payroll users set drug test period settings" on public.drug_test_reimbursement_period_settings;
create policy "payroll users set drug test period settings"
  on public.drug_test_reimbursement_period_settings for insert to authenticated
  with check (public.is_payroll_tool_user() and updated_by = auth.uid());

drop policy if exists "payroll users update drug test period settings" on public.drug_test_reimbursement_period_settings;
create policy "payroll users update drug test period settings"
  on public.drug_test_reimbursement_period_settings for update to authenticated
  using (public.is_payroll_tool_user())
  with check (public.is_payroll_tool_user() and updated_by = auth.uid());

drop policy if exists "payroll users read drug test period entries" on public.drug_test_reimbursement_period_entries;
create policy "payroll users read drug test period entries"
  on public.drug_test_reimbursement_period_entries for select to authenticated
  using (public.is_payroll_tool_user());

drop policy if exists "payroll users add drug test period entries" on public.drug_test_reimbursement_period_entries;
create policy "payroll users add drug test period entries"
  on public.drug_test_reimbursement_period_entries for insert to authenticated
  with check (public.is_payroll_tool_user() and added_by = auth.uid() and updated_by = auth.uid());

drop policy if exists "payroll users update drug test period entries" on public.drug_test_reimbursement_period_entries;
create policy "payroll users update drug test period entries"
  on public.drug_test_reimbursement_period_entries for update to authenticated
  using (public.is_payroll_tool_user())
  with check (public.is_payroll_tool_user() and updated_by = auth.uid());

drop policy if exists "payroll users remove drug test period entries" on public.drug_test_reimbursement_period_entries;
create policy "payroll users remove drug test period entries"
  on public.drug_test_reimbursement_period_entries for delete to authenticated
  using (public.is_payroll_tool_user());

revoke all on public.drug_test_reimbursement_period_settings from anon, authenticated;
revoke all on public.drug_test_reimbursement_period_entries from anon, authenticated;
grant select, insert, update on public.drug_test_reimbursement_period_settings to authenticated;
grant select, insert, update, delete on public.drug_test_reimbursement_period_entries to authenticated;

alter table public.drug_test_reimbursement_history
  add column if not exists period_start date,
  add column if not exists period_end date;

create index if not exists drug_test_reimbursement_history_period_idx
  on public.drug_test_reimbursement_history (period_start desc, period_end desc, saved_at desc);

insert into public.drug_test_reimbursement_period_settings (singleton, period_start, period_end, pay_code)
select true, period_start, period_end, 'DRG'
from public.timecard_summary_history
where archived_at is null
order by period_end desc, saved_at desc
limit 1
on conflict (singleton) do nothing;
