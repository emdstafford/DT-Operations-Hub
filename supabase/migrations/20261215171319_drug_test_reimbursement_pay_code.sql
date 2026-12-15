alter table public.drug_test_reimbursement_history
  add column if not exists pay_code text not null default 'DRG'
  check (length(trim(pay_code)) > 0);
