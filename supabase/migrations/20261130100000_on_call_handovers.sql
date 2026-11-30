-- Consultant on call: who holds the call right now, and manual handovers.
--
-- Additive only: one new table and three functions. Nothing existing is
-- renamed, altered or dropped. Safe to apply before the frontend that uses
-- it deploys.
--
-- The roster names a consultant on call per date
-- (roster_entries.consultant_profile_id). The call changes hands at 07:30
-- South African time, and only when the roster names a DIFFERENT consultant
-- for the new day: a day with no name changes nothing. In between, the
-- consultant holding the call can hand it to another consultant, and any
-- consultant can take it. A manual handover stands until the next 07:30
-- change of rostered name, or the next manual handover.

create table if not exists public.on_call_handovers (
  id uuid primary key default gen_random_uuid(),
  from_profile_id uuid references public.profiles(id) on delete set null,
  to_profile_id uuid not null references public.profiles(id) on delete cascade,
  effective_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.on_call_handovers is
  'Manual handovers of the consultant call. Written only by hand_over_call(); read by on_call_now(). Admins can read the rows as an audit trail.';

create index if not exists on_call_handovers_effective_at on public.on_call_handovers (effective_at desc);

alter table public.on_call_handovers enable row level security;

drop policy if exists on_call_handovers_admin_select on public.on_call_handovers;
create policy on_call_handovers_admin_select on public.on_call_handovers
  for select using (is_admin());
-- No insert, update or delete policy: rows are written by hand_over_call().

-- ── on_call_now ────────────────────────────────────────────────────────
-- Who holds the call at this moment. No row when the roster has named
-- nobody in the last 90 days and nobody has taken the call.
--   since   when they came on (the 07:30 changeover, or the handover)
--   source  'roster' or 'handover'
create or replace function public.on_call_now()
returns table (profile_id uuid, name text, surname text, since timestamptz, source text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  -- The "call day" runs 07:30 to 07:30, South African time.
  v_call_date date := ((now() at time zone 'Africa/Johannesburg') - interval '7 hours 30 minutes')::date;
  v_roster_id uuid;
  v_roster_since timestamptz;
  v_hand_id uuid;
  v_hand_at timestamptz;
  v_id uuid;
  v_since timestamptz;
  v_source text;
begin
  if auth.uid() is not null and not exists (
    select 1 from profiles p where p.id = auth.uid() and p.is_approved = true
  ) then
    return;
  end if;

  -- The latest day on which the rostered name changed: its consultant holds
  -- the call by the roster, from 07:30 that day. Days with no name are
  -- skipped, so they change nothing.
  with days as (
    select re.date, (array_agg(re.consultant_profile_id order by re.consultant_profile_id))[1] as cid
    from roster_entries re
    join roster_months rm on rm.id = re.roster_month_id
    where re.consultant_profile_id is not null
      and rm.status in ('published', 'archived')
      and re.date <= v_call_date
      and re.date > v_call_date - 90
    group by re.date
  ), marked as (
    select d.date, d.cid, lag(d.cid) over (order by d.date) as prev from days d
  )
  select m.cid, ((m.date + time '07:30') at time zone 'Africa/Johannesburg')
    into v_roster_id, v_roster_since
  from marked m
  where m.prev is distinct from m.cid
  order by m.date desc
  limit 1;

  select h.to_profile_id, h.effective_at into v_hand_id, v_hand_at
  from on_call_handovers h
  where h.effective_at <= now()
  order by h.effective_at desc
  limit 1;

  if v_hand_id is not null and (v_roster_since is null or v_hand_at > v_roster_since) then
    v_id := v_hand_id; v_since := v_hand_at; v_source := 'handover';
  else
    v_id := v_roster_id; v_since := v_roster_since; v_source := 'roster';
  end if;

  if v_id is null then
    return;
  end if;

  return query
    select p.id, p.name, p.surname, v_since, v_source
    from profiles p where p.id = v_id;
end;
$$;

-- ── on_call_candidates ─────────────────────────────────────────────────
-- The consultants a call can be handed to: approved consultants, each with
-- whether they are on approved leave today (South African date). The
-- handover form leaves out those on leave.
create or replace function public.on_call_candidates()
returns table (profile_id uuid, name text, surname text, on_leave boolean)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.name, p.surname,
    exists (
      select 1 from leave_requests lr
      where lr.profile_id = p.id
        and lr.status = 'approved'
        and (now() at time zone 'Africa/Johannesburg')::date between lr.date_from and lr.date_to
    )
  from profiles p
  where p.category = 'Consultant'
    and p.is_approved = true
    and exists (select 1 from profiles me where me.id = auth.uid() and me.is_approved = true)
  order by p.surname, p.name;
$$;

-- ── hand_over_call ─────────────────────────────────────────────────────
-- Hand the call to another consultant (only the consultant holding it can),
-- or take it yourself (any consultant can: p_to = your own id). Being an
-- admin grants nothing here; only consultants move the call.
create or replace function public.hand_over_call(p_to uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_holder uuid;
begin
  if v_me is null or not exists (
    select 1 from profiles p where p.id = v_me and p.is_approved = true and p.category = 'Consultant'
  ) then
    raise exception 'Only consultants can hand over or take the call.';
  end if;
  if not exists (
    select 1 from profiles p where p.id = p_to and p.is_approved = true and p.category = 'Consultant'
  ) then
    raise exception 'The call can only go to a consultant.';
  end if;

  select o.profile_id into v_holder from on_call_now() o;

  if p_to = v_me then
    if v_holder = v_me then
      raise exception 'You are already on call.';
    end if;
  else
    if v_holder is distinct from v_me then
      raise exception 'Only the consultant on call can hand over.';
    end if;
    if exists (
      select 1 from leave_requests lr
      where lr.profile_id = p_to
        and lr.status = 'approved'
        and (now() at time zone 'Africa/Johannesburg')::date between lr.date_from and lr.date_to
    ) then
      raise exception 'That consultant is on leave today.';
    end if;
  end if;

  insert into on_call_handovers (from_profile_id, to_profile_id, created_by)
  values (v_holder, p_to, v_me);
end;
$$;

revoke all on function public.on_call_now() from public, anon;
revoke all on function public.on_call_candidates() from public, anon;
revoke all on function public.hand_over_call(uuid) from public, anon;
grant execute on function public.on_call_now() to authenticated;
grant execute on function public.on_call_candidates() to authenticated;
grant execute on function public.hand_over_call(uuid) to authenticated;
