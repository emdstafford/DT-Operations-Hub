-- 2909T source archive and schedule detail.
-- Private PDFs are readable only by authenticated users with financial access.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'contract-source-documents',
  'contract-source-documents',
  false,
  52428800,
  array['application/pdf']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Financial users can read private contract source PDFs" on storage.objects;
create policy "Financial users can read private contract source PDFs"
on storage.objects for select to authenticated
using (
  bucket_id = 'contract-source-documents'
  and public.has_app_permission('can_view_rates')
);

alter table public.usps_contract_trip_snapshots
  add column if not exists regular_annual_miles numeric,
  add column if not exists regular_annual_hours numeric,
  add column if not exists regular_annual_payment numeric,
  add column if not exists temporary_peak_miles numeric,
  add column if not exists temporary_peak_hours numeric,
  add column if not exists temporary_peak_payment numeric,
  add column if not exists peak_effective_from date,
  add column if not exists peak_effective_to date;

create table if not exists public.contract_trip_stop_details (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid not null references public.usps_contract_trip_snapshots(id) on delete cascade,
  contract_number text not null,
  trip_number text not null,
  stop_sequence integer not null check (stop_sequence > 0),
  nass_code text not null,
  facility text not null,
  arrival_time time without time zone,
  load_unload_minutes integer check (load_unload_minutes is null or load_unload_minutes >= 0),
  departure_time time without time zone,
  frequency_code text,
  frequency_days numeric(8,2),
  vehicle_type text,
  effective_from date not null,
  effective_to date,
  rate_group text not null default 'regular' check (rate_group in ('regular','temporary_peak')),
  source_document_id uuid references public.contract_source_documents(id),
  created_at timestamptz not null default now(),
  constraint contract_trip_stop_details_dates check (effective_to is null or effective_to >= effective_from),
  constraint contract_trip_stop_details_unique unique (snapshot_id, trip_number, stop_sequence)
);

create index if not exists contract_trip_stop_details_lookup_idx
  on public.contract_trip_stop_details (contract_number, snapshot_id, trip_number, stop_sequence);

alter table public.contract_trip_stop_details enable row level security;
drop policy if exists "Financial users can view contract trip stop details" on public.contract_trip_stop_details;
create policy "Financial users can view contract trip stop details"
on public.contract_trip_stop_details for select to authenticated
using (public.has_app_permission('can_view_rates'));

grant select on public.contract_trip_stop_details to authenticated;

