-- Staff swaps: the "swapped" marker on the roster.
--
-- A doctor can read only the swap requests they are part of, but the small
-- marker on a swapped shift is for everyone who can see the roster. This
-- function gives just what the marker says: for each shift on one roster
-- month that changed hands through a completed swap and is still held by
-- whoever took it, the surname of the other doctor and the date of the
-- other shift (null for cover only). Nothing about reasons or replies.
--
-- Additive: one new function, no table or policy changed.
create or replace function public.swapped_entries(p_roster_month_id uuid)
returns table (entry_id uuid, other_surname text, other_date date, kind text)
language sql stable security definer set search_path = public as $$
  with month as (
    select id from public.roster_months
    where id = p_roster_month_id and deleted_at is null
      and (status in ('published', 'archived') or public.is_admin())
  ), done as (
    select r.kind, r.requester_id, r.target_id,
           a.id as a_id, a.date as a_date, a.profile_id as a_holder, a.roster_month_id as a_month,
           b.id as b_id, b.date as b_date, b.profile_id as b_holder, b.roster_month_id as b_month
    from public.swap_requests r
    join public.roster_entries a on a.id = r.requester_entry_id
    left join public.roster_entries b on b.id = r.target_entry_id
    where r.status = 'completed' and r.target_id is not null
  )
  -- The requester's old shift, now worked by the colleague who accepted.
  select d.a_id, coalesce(nullif(p.surname, ''), p.name), d.b_date, d.kind
  from done d join public.profiles p on p.id = d.requester_id
  where d.a_month in (select id from month) and d.a_holder = d.target_id
  union all
  -- The colleague's old shift, now worked by the requester.
  select d.b_id, coalesce(nullif(p.surname, ''), p.name), d.a_date, d.kind
  from done d join public.profiles p on p.id = d.target_id
  where d.b_id is not null and d.b_month in (select id from month) and d.b_holder = d.requester_id
$$;

revoke all on function public.swapped_entries(uuid) from public, anon;
grant execute on function public.swapped_entries(uuid) to authenticated, service_role;
