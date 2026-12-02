-- Approval-time merge: a doctor who already has a staff account that was
-- set up for the roster before they had a login (never signed in to)
-- registers a second account of their own. Approving the registration as
-- "the same person" folds the existing account into it, so their shifts,
-- leave, weekend picks and roster settings carry on under the login they
-- actually use, and the unused account goes away.
--
-- The registration is the account that survives (it holds the person's own
-- email, password and session); the existing account's data moves onto it.
--
-- Two functions, both admin-only:
--   staff_merge_candidates(surname, exclude)  what the review screen offers
--   merge_staff_account(from, into)           the merge itself, one transaction

-- Existing accounts a registration could be the same person as: approved,
-- same surname, and never signed in to. "Never signed in" is the guard that
-- matters — an account somebody uses can never be offered, let alone
-- absorbed. The counts tell the admin what would move.
create or replace function public.staff_merge_candidates(p_surname text, p_exclude uuid default null)
returns table (
  id uuid, name text, surname text, role text, category text, email text,
  shift_count bigint, leave_count bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.name, p.surname, p.role::text, p.category::text, u.email::text,
         (select count(*) from public.roster_entries re
           where re.profile_id = p.id or re.consultant_profile_id = p.id),
         (select count(*) from public.leave_requests lr where lr.profile_id = p.id)
    from public.profiles p
    join auth.users u on u.id = p.id
   where public.is_admin()
     and p.is_approved = true
     and coalesce(p.is_rejected, false) = false
     and coalesce(p.is_super_admin, false) = false
     and u.last_sign_in_at is null
     and p.id is distinct from p_exclude
     and btrim(coalesce(p_surname, '')) <> ''
     and lower(btrim(p.surname)) = lower(btrim(p_surname))
   order by p.name
$$;

revoke all on function public.staff_merge_candidates(text, uuid) from public, anon;
grant execute on function public.staff_merge_candidates(text, uuid) to authenticated;

-- Fold p_from (the existing, never-used account) into p_into (the pending
-- registration) and approve it.
--
-- Every column in the public schema that references profiles is repointed,
-- found from the catalog rather than listed here, so a table added later is
-- covered without touching this function. p_from's roster settings are
-- copied across; the person's own name, mobile, login and admin flags stay
-- as they are on p_into. p_from's login is then deleted, which cascades its
-- now-empty profile.
--
-- The login is deleted here in SQL, not through the Auth admin API the
-- admin-staff-credentials function uses, so that the whole merge is one
-- transaction: any failure (a unique-key clash while moving rows, say)
-- rolls everything back and leaves both accounts exactly as they were.
create or replace function public.merge_staff_account(p_from uuid, p_into uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_from public.profiles%rowtype;
  v_into public.profiles%rowtype;
  v_from_email text;
  v_signed_in timestamptz;
  r record;
begin
  if not public.is_admin() then
    raise exception 'Only an admin can merge accounts';
  end if;
  if p_from is null or p_into is null or p_from = p_into then
    raise exception 'Two different accounts are needed to merge';
  end if;

  select * into v_from from public.profiles where id = p_from for update;
  select * into v_into from public.profiles where id = p_into for update;
  if v_from.id is null or v_into.id is null then
    raise exception 'Account not found';
  end if;
  if v_into.is_approved or coalesce(v_into.is_rejected, false) then
    raise exception 'The registration has already been approved or rejected';
  end if;
  if not v_from.is_approved then
    raise exception 'The existing account is not an approved staff account';
  end if;
  if coalesce(v_from.is_super_admin, false) then
    raise exception 'The super-admin account cannot be merged away';
  end if;

  select email, last_sign_in_at into v_from_email, v_signed_in from auth.users where id = p_from;
  if v_signed_in is not null then
    raise exception 'The existing account has been signed in to, so it cannot be merged away';
  end if;

  -- Move everything that points at the old account.
  for r in
    select c.conrelid::regclass as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.contype = 'f'
       and c.confrelid = 'public.profiles'::regclass
       and c.connamespace = 'public'::regnamespace
  loop
    execute format('update %s set %I = $1 where %I = $2', r.tbl, r.col, r.col) using p_into, p_from;
  end loop;

  -- The permanent record of a removed account (see migration
  -- 20261115120000_account_deletion_log).
  insert into public.account_deletion_log (deleted_profile_id, name, surname, email, role, category, deleted_by)
  values (p_from, v_from.name, v_from.surname, v_from_email, v_from.role::text, v_from.category::text, auth.uid());

  delete from auth.users where id = p_from;

  update public.profiles set
    role                      = v_from.role,
    category                  = v_from.category,
    contract_type             = v_from.contract_type,
    psych_subcategory         = v_from.psych_subcategory,
    swap_group                = v_from.swap_group,
    min_hours                 = v_from.min_hours,
    max_hours                 = v_from.max_hours,
    weekend_day_saturday_only = v_from.weekend_day_saturday_only,
    no_weekend_nights         = v_from.no_weekend_nights,
    color_code                = v_from.color_code,
    pattern_dot_color         = v_from.pattern_dot_color,
    has_pattern               = v_from.has_pattern,
    pattern_type              = v_from.pattern_type,
    locum_agency              = v_from.locum_agency,
    locum_notes               = v_from.locum_notes,
    ec_start_date             = v_from.ec_start_date,
    scheduled_active_date     = v_from.scheduled_active_date,
    scheduled_inactive_date   = v_from.scheduled_inactive_date,
    is_active                 = v_from.is_active,
    birthday                  = coalesce(v_into.birthday, v_from.birthday),
    avatar_url                = coalesce(v_into.avatar_url, v_from.avatar_url),
    is_approved               = true,
    approved_by               = auth.uid(),
    approved_at               = now()
  where id = p_into;
end;
$$;

revoke all on function public.merge_staff_account(uuid, uuid) from public, anon;
grant execute on function public.merge_staff_account(uuid, uuid) to authenticated;
