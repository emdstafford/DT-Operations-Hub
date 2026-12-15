-- Shared employee names and ADP file numbers for payroll tools.
-- Access is limited to approved payroll users; the list is refreshed from payroll imports.

create table if not exists public.payroll_employee_directory (
  company_code text not null,
  file_number text not null,
  employee_name text not null check (length(trim(employee_name)) > 0),
  last_seen_at timestamptz not null default now(),
  source text not null default 'roster_upload',
  source_file text,
  updated_at timestamptz not null default now(),
  primary key (company_code, file_number)
);

create index if not exists payroll_employee_directory_name_idx
  on public.payroll_employee_directory (lower(employee_name));

alter table public.payroll_employee_directory enable row level security;

drop policy if exists "payroll users read reimbursement employee directory" on public.payroll_employee_directory;
create policy "payroll users read reimbursement employee directory"
  on public.payroll_employee_directory for select to authenticated
  using (public.is_payroll_tool_user());

drop policy if exists "payroll users add reimbursement employees" on public.payroll_employee_directory;
create policy "payroll users add reimbursement employees"
  on public.payroll_employee_directory for insert to authenticated
  with check (public.is_payroll_tool_user());

drop policy if exists "payroll users update reimbursement employees" on public.payroll_employee_directory;
create policy "payroll users update reimbursement employees"
  on public.payroll_employee_directory for update to authenticated
  using (public.is_payroll_tool_user())
  with check (public.is_payroll_tool_user());

revoke all on public.payroll_employee_directory from anon;
revoke all on public.payroll_employee_directory from authenticated;
grant select, insert, update on public.payroll_employee_directory to authenticated;

-- Backfill the persistent directory from existing Holiday Hours and timecard history.
with source_rows as (
  select
    coalesce(nullif(trim(employee.person->>'companyCode'), ''), 'HNE') as company_code,
    nullif(trim(employee.person->>'fileNumber'), '') as file_number,
    nullif(trim(employee.person->>'employeeName'), '') as employee_name,
    history.created_at as last_seen_at,
    'holiday_history'::text as source,
    history.source_file
  from public.holiday_import_history history
  cross join lateral jsonb_array_elements(case when jsonb_typeof(history.employee_details) = 'array' then history.employee_details else '[]'::jsonb end) as employee(person)

  union all

  select
    coalesce(nullif(trim(timecard.detail->>'companyCode'), ''), 'HNE') as company_code,
    nullif(trim(timecard.detail->>'fileNumber'), '') as file_number,
    nullif(trim(concat_ws(' ', nullif(trim(timecard.detail->>'first'), ''), nullif(trim(timecard.detail->>'last'), ''))), '') as employee_name,
    history.saved_at as last_seen_at,
    'timecard_history'::text as source,
    history.source_file
  from public.timecard_summary_history history
  cross join lateral jsonb_array_elements(case when jsonb_typeof(history.detail_rows) = 'array' then history.detail_rows else '[]'::jsonb end) as timecard(detail)
  where nullif(trim(timecard.detail->>'fileNumber'), '') is not null
), latest_rows as (
  select distinct on (company_code, file_number)
    company_code, file_number, employee_name, last_seen_at, source, source_file
  from source_rows
  where company_code is not null and file_number is not null and employee_name is not null
  order by company_code, file_number, last_seen_at desc
)
insert into public.payroll_employee_directory (company_code, file_number, employee_name, last_seen_at, source, source_file)
select company_code, file_number, employee_name, last_seen_at, source, source_file
from latest_rows
on conflict (company_code, file_number) do update set
  employee_name = excluded.employee_name,
  last_seen_at = greatest(public.payroll_employee_directory.last_seen_at, excluded.last_seen_at),
  source = excluded.source,
  source_file = excluded.source_file,
  updated_at = now();
