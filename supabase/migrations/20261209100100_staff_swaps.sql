-- Staff swaps, part 2 of 2: tables, access, and the server-side functions.
--
-- A doctor asks one or more colleagues to swap a shift (or to cover it).
-- The first to accept gets it. If no rule is broken the roster changes at
-- once; otherwise an administrator approves or rejects.
--
-- A doctor cannot write to roster_entries, cannot notify another user, and
-- after this migration cannot write to swap_requests either. Every state
-- change goes through the swap-requests Edge Function, which runs the rule
-- check (supabase/functions/_shared/swapRules.js) and then calls the
-- functions below with the service role. They exist because an Edge
-- Function cannot hold a transaction: the row lock in swap_commit_accept is
-- what makes exactly one colleague win when two accept at the same moment.
--
-- Additive: no column, enum value or constraint key is renamed or removed.
-- swap_requests had 0 rows when this was written. The Dashboard's old
-- "incoming swaps" widget keeps reading (an empty list); its direct status
-- update is no longer allowed, and is replaced by the Swaps page.
--
-- Email: the trigger and the hourly job below ask the Edge Function to send
-- email through pg_net, the same way account-status-email is called. Until
-- the two Vault secrets (swap_requests_url, swap_requests_secret) are set
-- they send nothing and say so in the Postgres log; nothing else changes.

create extension if not exists pg_net with schema extensions;

-- ── swap_requests: one row per request ───────────────────────────────────
alter table public.swap_requests
  -- The winning colleague and their shift, filled in when someone accepts.
  alter column target_id drop not null,
  alter column target_entry_id drop not null,
  -- Only so that deleting a roster shift (or purging a binned roster) is
  -- not refused because an old swap request still points at it; see the
  -- foreign keys below.
  alter column requester_entry_id drop not null,
  add column if not exists kind text not null default 'swap',
  add column if not exists needs_admin boolean not null default false,
  add column if not exists admin_reasons jsonb,
  add column if not exists expires_at timestamptz,
  add column if not exists accepted_at timestamptz,
  add column if not exists applied_at timestamptz,
  add column if not exists applied_batch_id uuid,
  add column if not exists cancelled_by uuid references public.profiles(id) on delete set null,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancel_reason text,
  add column if not exists admin_reminded_at timestamptz;

alter table public.swap_requests drop constraint if exists swap_requests_kind_check;
alter table public.swap_requests add constraint swap_requests_kind_check check (kind in ('swap', 'cover'));

comment on column public.swap_requests.requester_notes is 'The requester''s reason. Required when the request will need admin approval.';
comment on column public.swap_requests.admin_notes is 'The administrator''s suggestion to both doctors, on approve or reject.';
comment on column public.swap_requests.admin_reasons is 'The rule findings shown to the administrator, as returned by checkSwap.';
comment on column public.swap_requests.applied_batch_id is 'roster_entry_changes.batch_id of the roster change this request made.';
comment on column public.swap_requests.cancel_reason is 'Why the system or an administrator closed the request (roster changed, swap undone).';

-- Same names as before (the app embeds roster_entries through them); they
-- now let a roster shift be deleted, leaving the request without it.
alter table public.swap_requests drop constraint swap_requests_requester_entry_id_fkey;
alter table public.swap_requests add constraint swap_requests_requester_entry_id_fkey
  foreign key (requester_entry_id) references public.roster_entries(id) on delete set null;
alter table public.swap_requests drop constraint swap_requests_target_entry_id_fkey;
alter table public.swap_requests add constraint swap_requests_target_entry_id_fkey
  foreign key (target_entry_id) references public.roster_entries(id) on delete set null;

-- A shift can be the requester's shift in only one open request.
create unique index if not exists swap_requests_one_open_per_shift
  on public.swap_requests (requester_entry_id)
  where status in ('pending', 'awaiting_admin');
create index if not exists swap_requests_requester_idx on public.swap_requests (requester_id);
create index if not exists swap_requests_target_idx on public.swap_requests (target_id);
create index if not exists swap_requests_target_entry_idx on public.swap_requests (target_entry_id);
create index if not exists swap_requests_applied_batch_idx on public.swap_requests (applied_batch_id);

-- ── swap_request_targets: one row per colleague asked ────────────────────
create table if not exists public.swap_request_targets (
  id uuid primary key default gen_random_uuid(),
  swap_request_id uuid not null references public.swap_requests(id) on delete cascade,
  target_id uuid not null references public.profiles(id),
  -- Null for cover only: the colleague gives nothing back.
  target_entry_id uuid references public.roster_entries(id) on delete set null,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'filled', 'withdrawn', 'expired')),
  response_note text,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  constraint swap_request_targets_unique unique nulls not distinct (swap_request_id, target_id, target_entry_id)
);
create index if not exists swap_request_targets_target_idx on public.swap_request_targets (target_id, status);
create index if not exists swap_request_targets_entry_idx on public.swap_request_targets (target_entry_id);

alter table public.swap_request_targets enable row level security;

-- ── Access ───────────────────────────────────────────────────────────────
-- The two tables' policies would otherwise have to read each other, which
-- Postgres refuses as infinite recursion; these read past RLS instead.
create or replace function public.swap_request_is_mine(p_request_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.swap_requests where id = p_request_id and requester_id = auth.uid())
$$;

create or replace function public.swap_request_asks_me(p_request_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.swap_request_targets where swap_request_id = p_request_id and target_id = auth.uid())
$$;

-- "Sent to n people", for a colleague who can only see their own row.
create or replace function public.swap_request_target_count(p_request_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  select case
    when public.is_admin() or public.swap_request_is_mine(p_request_id) or public.swap_request_asks_me(p_request_id)
    then (select count(distinct target_id)::int from public.swap_request_targets
          where swap_request_id = p_request_id and status <> 'withdrawn')
  end
$$;

revoke all on function public.swap_request_is_mine(uuid) from public, anon;
revoke all on function public.swap_request_asks_me(uuid) from public, anon;
revoke all on function public.swap_request_target_count(uuid) from public, anon;
grant execute on function public.swap_request_is_mine(uuid) to authenticated, service_role;
grant execute on function public.swap_request_asks_me(uuid) to authenticated, service_role;
grant execute on function public.swap_request_target_count(uuid) to authenticated, service_role;

-- Non-admins read only. (swaps_admin_all stays as it is.)
drop policy if exists swaps_insert_own on public.swap_requests;
drop policy if exists swaps_update_target on public.swap_requests;
drop policy if exists swaps_select_involved on public.swap_requests;
create policy swaps_select_involved on public.swap_requests for select
  using (requester_id = auth.uid() or target_id = auth.uid() or public.is_admin() or public.swap_request_asks_me(id));

drop policy if exists swap_targets_select_involved on public.swap_request_targets;
create policy swap_targets_select_involved on public.swap_request_targets for select
  using (target_id = auth.uid() or public.is_admin() or public.swap_request_is_mine(swap_request_id));
drop policy if exists swap_targets_admin_all on public.swap_request_targets;
create policy swap_targets_admin_all on public.swap_request_targets for all
  using (public.is_admin()) with check (public.is_admin());

-- ── Small helpers ────────────────────────────────────────────────────────
-- "Sat 19 Dec 08:00–20:00"
create or replace function public.swap_shift_label(p_entry_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((
    select trim(to_char(e.date, 'Dy')) || ' ' || to_char(e.date, 'FMDD Mon') || ' '
        || to_char(coalesce(e.start_time_override, st.start_time), 'HH24:MI') || '–'
        || to_char(coalesce(e.end_time_override, st.end_time), 'HH24:MI')
    from public.roster_entries e join public.shift_types st on st.id = e.shift_type_id
    where e.id = p_entry_id), 'a shift')
$$;

-- When a shift starts. The roster is in South African time.
create or replace function public.swap_shift_start(p_entry_id uuid)
returns timestamptz language sql stable security definer set search_path = public as $$
  select (e.date + coalesce(e.start_time_override, st.start_time)) at time zone 'Africa/Johannesburg'
  from public.roster_entries e join public.shift_types st on st.id = e.shift_type_id
  where e.id = p_entry_id
$$;

create or replace function public.swap_notify(p_profile_id uuid, p_type public.notification_type, p_title text, p_body text, p_request_id uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (profile_id, type, title, body, link)
  select p_profile_id, p_type, p_title, p_body, '/swaps?request=' || p_request_id
  where p_profile_id is not null
$$;

-- Asks the swap-requests Edge Function to email the people named. Never
-- raises: a mail problem must not undo or block a roster change.
create or replace function public.swap_send_email(p_event text, p_request_id uuid, p_recipients uuid[])
returns void language plpgsql security definer set search_path = public, extensions, vault as $$
declare
  v_url text;
  v_secret text;
begin
  if p_recipients is null or cardinality(p_recipients) = 0 then return; end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'swap_requests_url' limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'swap_requests_secret' limit 1;
  if v_url is null or v_secret is null then
    raise warning 'swap-requests: Vault secrets swap_requests_url / swap_requests_secret are not set; no % email sent for request %', p_event, p_request_id;
    return;
  end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-rotacat-webhook-secret', v_secret),
    body := jsonb_build_object('action', 'system_email', 'event', p_event, 'request_id', p_request_id, 'recipients', to_jsonb(p_recipients)),
    timeout_milliseconds := 15000
  );
exception when others then
  raise warning 'swap-requests: could not queue % email for request %: %', p_event, p_request_id, sqlerrm;
end;
$$;

-- ── A shift in an open request changed under it ──────────────────────────
-- Cancels every open request that depends on the shift and tells the
-- people involved. p_except is the request doing the changing (its own
-- swap being applied must not cancel it).
create or replace function public.swap_entry_changed(p_entry_id uuid, p_except uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.swap_requests;
  v_label text;
  v_people uuid[];
begin
  for r in
    select * from public.swap_requests
    where status in ('pending', 'awaiting_admin')
      and id is distinct from p_except
      and (requester_entry_id = p_entry_id or (status = 'awaiting_admin' and target_entry_id = p_entry_id))
    for update
  loop
    v_label := public.swap_shift_label(r.requester_entry_id);
    select array_agg(distinct target_id) into v_people
      from public.swap_request_targets where swap_request_id = r.id and status in ('pending', 'accepted');
    update public.swap_requests
      set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason
      where id = r.id;
    update public.swap_request_targets set status = 'withdrawn' where swap_request_id = r.id and status = 'pending';
    perform public.swap_notify(r.requester_id, 'swap_cancelled', 'Swap request cancelled',
      format('Your swap request for %s was cancelled. %s', v_label, p_reason), r.id);
    perform public.swap_notify(p, 'swap_cancelled', 'Swap request cancelled',
      format('The swap request for %s was cancelled. %s', v_label, p_reason), r.id)
      from unnest(coalesce(v_people, '{}')) as p;
    perform public.swap_send_email('roster_changed', r.id, array[r.requester_id] || coalesce(v_people, '{}'));
  end loop;

  -- Where the shift was only one of several offers in someone else's
  -- request, that offer goes and the request carries on.
  update public.swap_request_targets t
    set status = 'withdrawn'
    from public.swap_requests s
    where s.id = t.swap_request_id and s.status = 'pending' and s.id is distinct from p_except
      and t.target_entry_id = p_entry_id and t.status = 'pending';
end;
$$;

-- ── Applying a swap to the roster ────────────────────────────────────────
-- One transaction, one batch_id, the same roster_entry_changes rows the
-- admin Edit-mode swap writes (rosterEdits.swapEntries), so History and
-- Undo work unchanged. Raises SWAP_STALE when either shift is no longer
-- held by the doctor the request names.
create or replace function public.swap_apply(p_request_id uuid, p_changed_by uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  r public.swap_requests;
  re public.roster_entries;
  te public.roster_entries;
  re_after public.roster_entries;
  te_after public.roster_entries;
  v_batch uuid := gen_random_uuid();
  v_effects jsonb := jsonb_build_object(
    'leave_request_captured', null, 'leave_request_cancelled', null, 'leave_request_reapproved', null,
    'advert_created', null, 'adverts_cancelled', '[]'::jsonb, 'adverts_reopened', '[]'::jsonb,
    'reverses_batch_id', null);
begin
  select * into r from public.swap_requests where id = p_request_id for update;
  if not found or r.target_id is null then raise exception 'SWAP_STALE'; end if;

  -- Both rows locked in one order, so two swaps cannot deadlock.
  perform 1 from public.roster_entries
    where id in (r.requester_entry_id, r.target_entry_id) order by id for update;

  select * into re from public.roster_entries where id = r.requester_entry_id;
  if not found or re.profile_id is distinct from r.requester_id then raise exception 'SWAP_STALE'; end if;
  if r.kind = 'swap' then
    select * into te from public.roster_entries where id = r.target_entry_id;
    if not found or te.profile_id is distinct from r.target_id then raise exception 'SWAP_STALE'; end if;
  end if;

  -- Tells the roster_entries trigger this change is the swap itself.
  perform set_config('rotacat.swap_apply', '1', true);

  update public.roster_entries set profile_id = r.target_id, is_manual_override = true
    where id = re.id returning * into re_after;
  insert into public.roster_entry_changes
    (roster_month_id, roster_entry_id, entry_date, shift_code, action, profile_id_before, profile_id_after,
     advertised, changed_by, reason, note, batch_id, entry_before, entry_after, side_effects)
  values
    (re.roster_month_id, re.id, re.date, (select code from public.shift_types where id = re.shift_type_id),
     'assign', re.profile_id, re_after.profile_id, false, p_changed_by, 'swap', 'Staff swap request', v_batch,
     to_jsonb(re) - 'updated_at', to_jsonb(re_after) - 'updated_at', v_effects);

  if r.kind = 'swap' then
    update public.roster_entries set profile_id = r.requester_id, is_manual_override = true
      where id = te.id returning * into te_after;
    insert into public.roster_entry_changes
      (roster_month_id, roster_entry_id, entry_date, shift_code, action, profile_id_before, profile_id_after,
       advertised, changed_by, reason, note, batch_id, entry_before, entry_after, side_effects)
    values
      (te.roster_month_id, te.id, te.date, (select code from public.shift_types where id = te.shift_type_id),
       'assign', te.profile_id, te_after.profile_id, false, p_changed_by, 'swap', 'Staff swap request', v_batch,
       to_jsonb(te) - 'updated_at', to_jsonb(te_after) - 'updated_at', v_effects);
  end if;

  perform set_config('rotacat.swap_apply', '', true);

  update public.swap_requests
    set status = 'completed', applied_at = now(), applied_batch_id = v_batch
    where id = r.id;

  -- Any other open request that counted on either shift is now out of date.
  perform public.swap_entry_changed(re.id, r.id, 'One of the shifts has since been swapped.');
  if r.kind = 'swap' then
    perform public.swap_entry_changed(te.id, r.id, 'One of the shifts has since been swapped.');
  end if;

  return v_batch;
end;
$$;

-- ── Create ───────────────────────────────────────────────────────────────
-- p_targets: [{ "target_id": uuid, "target_entry_id": uuid | null }]
-- Raises a unique violation when the shift is already in an open request.
create or replace function public.swap_create(
  p_requester_id uuid, p_entry_id uuid, p_kind text, p_reason text, p_expires_at timestamptz, p_targets jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if p_targets is null or jsonb_array_length(p_targets) = 0 then raise exception 'SWAP_NO_TARGETS'; end if;
  insert into public.swap_requests (requester_id, requester_entry_id, kind, requester_notes, expires_at, status)
  values (p_requester_id, p_entry_id, p_kind, nullif(trim(p_reason), ''), p_expires_at, 'pending')
  returning id into v_id;
  insert into public.swap_request_targets (swap_request_id, target_id, target_entry_id)
  select v_id, t.target_id, t.target_entry_id
  from jsonb_to_recordset(p_targets) as t(target_id uuid, target_entry_id uuid);
  return v_id;
end;
$$;

-- ── Accept ───────────────────────────────────────────────────────────────
-- Called after the Edge Function's rule check said "clean" or "admin".
-- Locks the request, so of two colleagues accepting together exactly one
-- gets it and the other is answered 'filled'. Safe to repeat: the winner
-- calling again is answered 'already'.
create or replace function public.swap_commit_accept(
  p_request_id uuid, p_target_row_id uuid, p_actor_id uuid,
  p_needs_admin boolean, p_admin_reasons jsonb, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.swap_requests;
  t public.swap_request_targets;
  v_batch uuid;
begin
  select * into r from public.swap_requests where id = p_request_id for update;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  select * into t from public.swap_request_targets where id = p_target_row_id and swap_request_id = p_request_id;
  if not found or t.target_id is distinct from p_actor_id then return jsonb_build_object('result', 'not_yours'); end if;

  if t.status = 'accepted' then return jsonb_build_object('result', 'already', 'status', r.status); end if;
  if r.status <> 'pending' or t.status <> 'pending' then
    return jsonb_build_object('result', case when r.status = 'pending' then 'closed' else 'filled' end, 'status', r.status);
  end if;
  if r.expires_at is not null and r.expires_at <= now() then return jsonb_build_object('result', 'expired'); end if;

  update public.swap_request_targets
    set status = 'accepted', response_note = nullif(trim(p_note), ''), responded_at = now()
    where id = t.id;
  update public.swap_request_targets
    set status = 'filled'
    where swap_request_id = r.id and id <> t.id and status = 'pending';
  update public.swap_requests
    set target_id = t.target_id, target_entry_id = t.target_entry_id,
        target_response_notes = nullif(trim(p_note), ''), accepted_at = now(),
        needs_admin = coalesce(p_needs_admin, false),
        admin_reasons = p_admin_reasons,
        status = case when coalesce(p_needs_admin, false) then 'awaiting_admin'::public.swap_status else status end
    where id = r.id;

  if coalesce(p_needs_admin, false) then
    return jsonb_build_object('result', 'awaiting_admin');
  end if;
  v_batch := public.swap_apply(r.id, p_actor_id);
  return jsonb_build_object('result', 'completed', 'batch_id', v_batch);
end;
$$;

-- ── Admin approve ────────────────────────────────────────────────────────
create or replace function public.swap_commit_approve(p_request_id uuid, p_admin_id uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.swap_requests;
  v_batch uuid;
begin
  select * into r from public.swap_requests where id = p_request_id for update;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  if r.status = 'completed' then return jsonb_build_object('result', 'already', 'status', r.status); end if;
  if r.status <> 'awaiting_admin' then return jsonb_build_object('result', 'closed', 'status', r.status); end if;
  update public.swap_requests
    set admin_approved_by = p_admin_id, admin_approved_at = now(), admin_notes = nullif(trim(p_note), '')
    where id = r.id;
  v_batch := public.swap_apply(r.id, p_admin_id);
  return jsonb_build_object('result', 'completed', 'batch_id', v_batch);
end;
$$;

-- ── Roster edits under an open request ───────────────────────────────────
-- Whoever changes the shift (Edit mode, a vacancy, leave capture, undo, a
-- locum conversion, a deleted roster): the open request is cancelled and
-- the people in it are told. Never blocks the roster change itself.
create or replace function public.swap_roster_entry_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if current_setting('rotacat.swap_apply', true) = '1' then return coalesce(new, old); end if;
  begin
    perform public.swap_entry_changed(old.id, null,
      case when tg_op = 'DELETE' then 'The shift was removed from the roster.' else 'The shift was changed on the roster.' end);
  exception when others then
    raise warning 'swap_roster_entry_trigger: % (entry %)', sqlerrm, old.id;
  end;
  return coalesce(new, old);
end;
$$;

drop trigger if exists swap_roster_entry_updated on public.roster_entries;
create trigger swap_roster_entry_updated
  after update on public.roster_entries
  for each row
  when (old.profile_id is distinct from new.profile_id
     or old.date is distinct from new.date
     or old.shift_type_id is distinct from new.shift_type_id
     or old.is_locum is distinct from new.is_locum
     or old.counts_toward_contract_hours is distinct from new.counts_toward_contract_hours
     or old.vacated_profile_id is distinct from new.vacated_profile_id)
  execute function public.swap_roster_entry_trigger();

drop trigger if exists swap_roster_entry_deleted on public.roster_entries;
create trigger swap_roster_entry_deleted
  before delete on public.roster_entries
  for each row
  execute function public.swap_roster_entry_trigger();

-- ── An administrator undoes an applied swap from roster History ──────────
-- lib/rosterUndo.js logs each reversed row as action 'undo' carrying the
-- batch it reverses. When that batch is a staff swap's, the request is
-- closed and both doctors are told.
create or replace function public.swap_undo_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r public.swap_requests;
  v_batch uuid;
  v_label text;
begin
  begin
    v_batch := nullif(new.side_effects ->> 'reverses_batch_id', '')::uuid;
    if v_batch is null then return new; end if;
    update public.swap_requests
      set status = 'cancelled', cancelled_by = new.changed_by, cancelled_at = now(),
          cancel_reason = 'An administrator undid this swap on the roster.'
      where applied_batch_id = v_batch and status = 'completed'
      returning * into r;
    if not found then return new; end if;
    v_label := public.swap_shift_label(r.requester_entry_id);
    perform public.swap_notify(r.requester_id, 'swap_cancelled', 'Swap undone',
      format('An administrator undid your swap for %s. The roster is back as it was.', v_label), r.id);
    perform public.swap_notify(r.target_id, 'swap_cancelled', 'Swap undone',
      format('An administrator undid the swap for %s. The roster is back as it was.', v_label), r.id);
    perform public.swap_send_email('undone', r.id, array[r.requester_id, r.target_id]);
  exception when others then
    raise warning 'swap_undo_trigger: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists swap_undo_logged on public.roster_entry_changes;
create trigger swap_undo_logged
  after insert on public.roster_entry_changes
  for each row
  when (new.action = 'undo')
  execute function public.swap_undo_trigger();

-- ── Hourly: expiry and the admin reminder ────────────────────────────────
create or replace function public.swap_requests_hourly()
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.swap_requests;
  v_label text;
  v_people uuid[];
  v_admins uuid[];
begin
  -- 1. Nobody answered in time.
  for r in
    select * from public.swap_requests
    where status = 'pending' and expires_at is not null and expires_at <= now()
    for update skip locked
  loop
    v_label := public.swap_shift_label(r.requester_entry_id);
    select array_agg(distinct target_id) into v_people
      from public.swap_request_targets where swap_request_id = r.id and status = 'pending';
    update public.swap_requests set status = 'expired' where id = r.id;
    update public.swap_request_targets set status = 'expired' where swap_request_id = r.id and status = 'pending';
    perform public.swap_notify(r.requester_id, 'swap_expired', 'Swap request expired',
      format('Nobody accepted your swap request for %s in time. If you still need to swap, ask an administrator.', v_label), r.id);
    perform public.swap_notify(p, 'swap_expired', 'Swap request expired',
      format('The swap request for %s has expired. You do not need to reply.', v_label), r.id)
      from unnest(coalesce(v_people, '{}')) as p;
  end loop;

  -- 2. Accepted, but no decision before the shift started.
  for r in
    select * from public.swap_requests s
    where s.status = 'awaiting_admin'
      and least(public.swap_shift_start(s.requester_entry_id),
                coalesce(public.swap_shift_start(s.target_entry_id), 'infinity'::timestamptz)) <= now()
    for update skip locked
  loop
    v_label := public.swap_shift_label(r.requester_entry_id);
    update public.swap_requests set status = 'expired' where id = r.id;
    perform public.swap_notify(p, 'swap_expired', 'Swap request expired',
      format('The swap request for %s was not decided before the shift started. The roster has not changed.', v_label), r.id)
      from unnest(array[r.requester_id, r.target_id]) as p;
  end loop;

  -- 3. One reminder to administrators when a shift waiting for their
  --    decision starts within 24 hours.
  select array_agg(id) into v_admins
    from public.profiles where is_admin = true and is_active = true and is_approved = true;
  for r in
    select * from public.swap_requests s
    where s.status = 'awaiting_admin' and s.admin_reminded_at is null
      and least(public.swap_shift_start(s.requester_entry_id),
                coalesce(public.swap_shift_start(s.target_entry_id), 'infinity'::timestamptz)) <= now() + interval '24 hours'
    for update skip locked
  loop
    v_label := public.swap_shift_label(r.requester_entry_id);
    update public.swap_requests set admin_reminded_at = now() where id = r.id;
    perform public.swap_notify(p, 'swap_needs_admin', 'Swap still needs a decision',
      format('A swap for %s is waiting for approval and a shift in it starts within 24 hours.', v_label), r.id)
      from unnest(coalesce(v_admins, '{}')) as p;
    perform public.swap_send_email('admin_reminder', r.id, v_admins);
  end loop;
end;
$$;

-- ── Who may call what ────────────────────────────────────────────────────
-- Everything that changes state is for the Edge Function (service role)
-- and the database's own triggers and job only.
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.swap_shift_label(uuid)',
    'public.swap_shift_start(uuid)',
    'public.swap_notify(uuid, public.notification_type, text, text, uuid)',
    'public.swap_send_email(text, uuid, uuid[])',
    'public.swap_entry_changed(uuid, uuid, text)',
    'public.swap_apply(uuid, uuid)',
    'public.swap_create(uuid, uuid, text, text, timestamptz, jsonb)',
    'public.swap_commit_accept(uuid, uuid, uuid, boolean, jsonb, text)',
    'public.swap_commit_approve(uuid, uuid, text)',
    'public.swap_roster_entry_trigger()',
    'public.swap_undo_trigger()',
    'public.swap_requests_hourly()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

-- ── Schedule ─────────────────────────────────────────────────────────────
select cron.unschedule('swap-requests-hourly') where exists (select 1 from cron.job where jobname = 'swap-requests-hourly');
select cron.schedule('swap-requests-hourly', '7 * * * *', $$select public.swap_requests_hourly();$$);
