alter table public.contract_trip_versions
  add column if not exists per_trip_rate numeric(12,2),
  add column if not exists frequency_days numeric(8,2),
  add column if not exists rate_group text not null default 'regular'
    check (rate_group in ('regular','temporary_peak'));

comment on column public.contract_trip_versions.per_trip_rate is
  'Per-run USPS line-haul rate effective for this trip version; temporary peak payments are stored per run and reconciled separately from annual regular revenue.';
comment on column public.contract_trip_versions.frequency_days is
  'Runs specified by the source schedule for this version, used with frequency_code to reconcile scheduled mileage, hours, and payment.';

notify pgrst, 'reload schema';
