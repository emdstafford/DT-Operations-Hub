-- Payroll-restricted history for submitted drug test reimbursement batches.
-- Employee details stay in this database table; no payroll output is emailed or uploaded.

create table if not exists public.drug_test_reimbursement_history (
  id uuid primary key default gen_random_uuid(),
  saved_by uuid not null default auth.uid() references auth.users(id),
  saved_at timestamptz not null default now(),
  source_file text,
  employee_count integer not null check (employee_count >= 0),
  total_hours numeric(12,2) not null check (total_hours >= 0),
  employee_details jsonb not null default '[]'::jsonb check (jsonb_typeof(employee_details) = 'array')
);

create index if not exists drug_test_reimbursement_history_saved_idx
  on public.drug_test_reimbursement_history (saved_at desc);

alter table public.drug_test_reimbursement_history enable row level security;

drop policy if exists "payroll users read drug test reimbursement history" on public.drug_test_reimbursement_history;
create policy "payroll users read drug test reimbursement history"
  on public.drug_test_reimbursement_history for select to authenticated
  using (public.is_payroll_tool_user());

drop policy if exists "payroll users save drug test reimbursements" on public.drug_test_reimbursement_history;
create policy "payroll users save drug test reimbursements"
  on public.drug_test_reimbursement_history for insert to authenticated
  with check (public.is_payroll_tool_user() and saved_by = auth.uid());

revoke all on public.drug_test_reimbursement_history from anon;
revoke all on public.drug_test_reimbursement_history from authenticated;
grant select, insert on public.drug_test_reimbursement_history to authenticated;
