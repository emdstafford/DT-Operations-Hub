-- Admin-managed, dated supervisor assignments. Assignment rows remain historical;
-- overlapping supervisors are permitted for shared contracts.

alter table public.contract_assignment_periods
  add column if not exists created_by_email text,
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists updated_by_email text;

revoke insert, update, delete on public.contract_assignment_periods from anon, authenticated;
grant select on public.contract_assignment_periods to authenticated;

create or replace function public.assign_supervisor_contracts(
  p_contract_numbers text[],
  p_supervisor text,
  p_start_date date,
  p_end_date date default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  supervisor_name text := trim(coalesce(p_supervisor, ''));
  contract_key text;
  inserted_count integer := 0;
begin
  if not public.has_app_permission('can_admin_users') then
    raise exception 'DT Hub administrator access required' using errcode = '42501';
  end if;
  if supervisor_name = '' or length(supervisor_name) > 100
     or p_start_date is null
     or (p_end_date is not null and p_end_date < p_start_date)
     or coalesce(cardinality(p_contract_numbers), 0) < 1
     or cardinality(p_contract_numbers) > 100 then
    raise exception 'Enter a supervisor, one or more contracts, and a valid effective date range';
  end if;

  for contract_key in
    select distinct upper(trim(input.contract_number))
    from unnest(p_contract_numbers) as input(contract_number)
    where trim(coalesce(input.contract_number, '')) <> ''
  loop
    if not exists (
      select 1 from public.contract_master cm
      where upper(trim(cm.contract_number)) = contract_key
    ) then
      raise exception 'Contract % was not found in the contract list', contract_key;
    end if;
    if exists (
      select 1 from public.contract_assignment_periods a
      where upper(trim(a.contract_number)) = contract_key
        and lower(trim(a.supervisor)) = lower(supervisor_name)
        and a.start_date <= coalesce(p_end_date, 'infinity'::date)
        and coalesce(a.end_date, 'infinity'::date) >= p_start_date
    ) then
      raise exception 'An assignment for % already overlaps this supervisor and date range. End the existing assignment first or choose a later start date.', contract_key;
    end if;

    insert into public.contract_assignment_periods
      (contract_number, supervisor, start_date, end_date, created_by_email, updated_by_email)
    values
      (contract_key, supervisor_name, p_start_date, p_end_date,
       lower(coalesce(auth.jwt() ->> 'email', '')), lower(coalesce(auth.jwt() ->> 'email', '')));
    inserted_count := inserted_count + 1;

    -- Refresh only the derived supervisor list for this contract/date window.
    -- Load counts, source data, and payroll tables are untouched.
    update public.usps_loads l
    set supervisors = coalesce((
          select array_agg(distinct a.supervisor order by a.supervisor)
          from public.contract_assignment_periods a
          where upper(trim(a.contract_number)) = contract_key
            and l.operating_date >= a.start_date
            and (a.end_date is null or l.operating_date <= a.end_date)
        ), array[]::text[]),
        updated_at = now()
    where upper(trim(l.contract_number)) = contract_key
      and l.operating_date between p_start_date and coalesce(p_end_date, current_date);
  end loop;

  if inserted_count = 0 then
    raise exception 'Choose at least one valid contract';
  end if;
  return inserted_count;
end;
$$;

revoke all on function public.assign_supervisor_contracts(text[], text, date, date) from public;
grant execute on function public.assign_supervisor_contracts(text[], text, date, date) to authenticated;

create or replace function public.end_supervisor_contract_assignment(
  p_contract_number text,
  p_supervisor text,
  p_start_date date,
  p_end_date date
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  contract_key text := upper(trim(coalesce(p_contract_number, '')));
  assignment_end date;
begin
  if not public.has_app_permission('can_admin_users') then
    raise exception 'DT Hub administrator access required' using errcode = '42501';
  end if;
  if contract_key = '' or trim(coalesce(p_supervisor, '')) = ''
     or p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'Enter a valid assignment and end date';
  end if;

  update public.contract_assignment_periods a
  set end_date = p_end_date,
      updated_at = now(),
      updated_by_email = lower(coalesce(auth.jwt() ->> 'email', ''))
  where upper(trim(a.contract_number)) = contract_key
    and lower(trim(a.supervisor)) = lower(trim(p_supervisor))
    and a.start_date = p_start_date
    and (a.end_date is null or p_end_date < a.end_date)
  returning a.end_date into assignment_end;

  if not found then
    raise exception 'Open assignment not found, or the selected end date would extend an existing history record';
  end if;

  update public.usps_loads l
  set supervisors = coalesce((
        select array_agg(distinct a.supervisor order by a.supervisor)
        from public.contract_assignment_periods a
        where upper(trim(a.contract_number)) = contract_key
          and l.operating_date >= a.start_date
          and (a.end_date is null or l.operating_date <= a.end_date)
      ), array[]::text[]),
      updated_at = now()
  where upper(trim(l.contract_number)) = contract_key
    and l.operating_date between p_start_date and least(coalesce(assignment_end, current_date), current_date);
end;
$$;

revoke all on function public.end_supervisor_contract_assignment(text, text, date, date) from public;
grant execute on function public.end_supervisor_contract_assignment(text, text, date, date) to authenticated;

notify pgrst, 'reload schema';

-- Continue Jason Birchfield's 3773V assignment after its preserved 2026-11-13 end.
insert into public.contract_assignment_periods
  (contract_number, supervisor, start_date, end_date, created_by_email, updated_by_email)
select '3773V', 'Jason Birchfield', date '2026-12-11', null,
       'estafford@dtexpress.net', 'estafford@dtexpress.net'
where exists (
  select 1 from public.contract_master
  where upper(trim(contract_number)) = '3773V'
)
on conflict (contract_number, supervisor, start_date) do nothing;

update public.usps_loads l
set supervisors = (
      select array_agg(distinct a.supervisor order by a.supervisor)
      from public.contract_assignment_periods a
      where upper(trim(a.contract_number)) = '3773V'
        and l.operating_date >= a.start_date
        and (a.end_date is null or l.operating_date <= a.end_date)
    ), updated_at = now()
where upper(trim(l.contract_number)) = '3773V'
  and l.operating_date >= date '2026-12-11'
  and exists (
    select 1 from public.contract_assignment_periods a
    where upper(trim(a.contract_number)) = '3773V'
      and l.operating_date >= a.start_date
      and (a.end_date is null or l.operating_date <= a.end_date)
  );
