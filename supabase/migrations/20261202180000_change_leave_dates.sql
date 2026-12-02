-- Change leave dates: an admin shortens approved leave (end early, start
-- later) or takes days out of the middle (the leave splits in two).
-- Only ever removes days; extra days are a new request, so capacity is
-- checked as usual. The original dates, who changed them, when and why
-- stay on the request.

alter table public.leave_requests
  add column if not exists original_date_from date,
  add column if not exists original_date_to date,
  add column if not exists dates_changed_at timestamptz,
  add column if not exists dates_changed_by uuid references public.profiles(id) on delete set null,
  add column if not exists dates_change_reason text,
  add column if not exists split_from_id uuid references public.leave_requests(id) on delete set null;

-- p_parts: [{ "date_from", "date_to", "annual_leave_days" | null }], one or
-- two parts, in order, inside the leave's current dates, covering fewer
-- days than it does now. The first part stays on this request; a second
-- becomes a new approved request (split_from_id), and roster shifts the
-- doctor was taken off inside it follow it.
create or replace function public.change_leave_dates(p_request_id uuid, p_parts jsonb, p_reason text)
returns setof public.leave_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_req    public.leave_requests;
  v_new    public.leave_requests;
  v_n      int := coalesce(jsonb_array_length(p_parts), 0);
  v_f1 date; v_t1 date; v_f2 date; v_t2 date;
  v_d1 numeric; v_d2 numeric;
  v_actor  text;
  v_period text;
begin
  if v_caller is null or not public.is_admin() then
    raise exception 'Only an admin can change leave dates.';
  end if;
  if v_reason is null or length(v_reason) < 3 then
    raise exception 'Please give a reason for changing these leave dates.';
  end if;
  if v_n < 1 or v_n > 2 then
    raise exception 'Leave can be kept as one period or split into two.';
  end if;

  select * into v_req from public.leave_requests where id = p_request_id for update;
  if not found then raise exception 'This leave request no longer exists.'; end if;
  if v_req.status <> 'approved' then
    raise exception 'Only approved leave can have its dates changed.';
  end if;

  v_f1 := (p_parts->0->>'date_from')::date;
  v_t1 := (p_parts->0->>'date_to')::date;
  v_d1 := nullif(p_parts->0->>'annual_leave_days', '')::numeric;
  if v_f1 is null or v_t1 is null or v_t1 < v_f1 or v_f1 < v_req.date_from or v_t1 > v_req.date_to then
    raise exception 'The new dates must fall inside the current leave.';
  end if;
  if v_n = 2 then
    v_f2 := (p_parts->1->>'date_from')::date;
    v_t2 := (p_parts->1->>'date_to')::date;
    v_d2 := nullif(p_parts->1->>'annual_leave_days', '')::numeric;
    if v_f2 is null or v_t2 is null or v_t2 < v_f2 or v_f2 <= v_t1 + 1 or v_t2 > v_req.date_to then
      raise exception 'The two periods must fall inside the current leave, with at least one day between them.';
    end if;
  elsif v_f1 = v_req.date_from and v_t1 = v_req.date_to then
    raise exception 'Nothing to change: these are the current dates.';
  end if;
  if coalesce(v_d1, 0) < 0 or coalesce(v_d2, 0) < 0 then
    raise exception 'Leave days cannot be negative.';
  end if;

  update public.leave_requests
     set original_date_from  = coalesce(original_date_from, date_from),
         original_date_to    = coalesce(original_date_to, date_to),
         date_from           = v_f1,
         date_to             = v_t1,
         annual_leave_days   = case when leave_type = 'annual' then coalesce(v_d1, annual_leave_days) else annual_leave_days end,
         dates_changed_at    = now(),
         dates_changed_by    = v_caller,
         dates_change_reason = v_reason
   where id = p_request_id
  returning * into v_req;
  return next v_req;

  if v_n = 2 then
    insert into public.leave_requests (
      profile_id, date_from, date_to, leave_type, status, notes, admin_notes, reviewed_by, reviewed_at,
      is_special_leave_day, includes_public_holiday, overlaps_rostered_weekend, annual_leave_days,
      over_capacity, capacity_breach, submitted_by,
      original_date_from, original_date_to, dates_changed_at, dates_changed_by, dates_change_reason, split_from_id
    ) values (
      v_req.profile_id, v_f2, v_t2, v_req.leave_type, 'approved', v_req.notes, v_req.admin_notes, v_req.reviewed_by, v_req.reviewed_at,
      v_req.is_special_leave_day, v_req.includes_public_holiday, v_req.overlaps_rostered_weekend,
      case when v_req.leave_type = 'annual' then v_d2 else null end,
      v_req.over_capacity, v_req.capacity_breach, v_req.submitted_by,
      v_req.original_date_from, v_req.original_date_to, now(), v_caller, v_reason, v_req.id
    ) returning * into v_new;
    -- Shifts the doctor came off inside the second period follow it.
    update public.roster_entries
       set vacated_leave_request_id = v_new.id
     where vacated_leave_request_id = v_req.id and date between v_f2 and v_t2;
    return next v_new;
  end if;

  if v_caller <> v_req.profile_id then
    select btrim(coalesce(name, '') || ' ' || coalesce(surname, '')) into v_actor from public.profiles where id = v_caller;
    v_period := to_char(v_f1, 'DD Mon YYYY') || case when v_t1 <> v_f1 then ' to ' || to_char(v_t1, 'DD Mon YYYY') else '' end
      || case when v_n = 2 then ' and ' || to_char(v_f2, 'DD Mon YYYY') || case when v_t2 <> v_f2 then ' to ' || to_char(v_t2, 'DD Mon YYYY') else '' end else '' end;
    insert into public.notifications (profile_id, type, title, body, link)
    values (
      v_req.profile_id, 'general', 'Your leave dates were changed',
      format('Your %s leave is now %s (was %s to %s). Changed by %s. Reason: %s',
             replace(v_req.leave_type::text, '_', ' '), v_period,
             to_char(v_req.original_date_from, 'DD Mon YYYY'), to_char(v_req.original_date_to, 'DD Mon YYYY'),
             coalesce(nullif(v_actor, ''), 'an admin'), v_reason),
      '/leave'
    );
  end if;
  return;
end;
$$;

revoke execute on function public.change_leave_dates(uuid, jsonb, text) from public, anon;
grant execute on function public.change_leave_dates(uuid, jsonb, text) to authenticated;
