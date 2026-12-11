-- 3773V is already assigned to Jason Birchfield through 2026-11-13 and from
-- 2026-12-11 onward. Fill the intervening dates so existing payroll reports
-- for 2026-11-14 through 2026-12-10 resolve the supervisor as well.

insert into public.contract_assignment_periods
  (contract_number, supervisor, start_date, end_date, created_by_email, updated_by_email)
values
  ('3773V', 'Jason Birchfield', date '2026-11-14', date '2026-12-10',
   'estafford@dtexpress.net', 'estafford@dtexpress.net')
on conflict (contract_number, supervisor, start_date) do nothing;

-- Refresh only the derived supervisor labels for any operational load rows in
-- this gap. The source load values and all payroll records remain unchanged.
update public.usps_loads l
set supervisors = (
      select array_agg(distinct a.supervisor order by a.supervisor)
      from public.contract_assignment_periods a
      where upper(trim(a.contract_number)) = '3773V'
        and l.operating_date >= a.start_date
        and (a.end_date is null or l.operating_date <= a.end_date)
    ),
    updated_at = now()
where upper(trim(l.contract_number)) = '3773V'
  and l.operating_date between date '2026-11-14' and date '2026-12-10'
  and exists (
    select 1 from public.contract_assignment_periods a
    where upper(trim(a.contract_number)) = '3773V'
      and l.operating_date >= a.start_date
      and (a.end_date is null or l.operating_date <= a.end_date)
  );
