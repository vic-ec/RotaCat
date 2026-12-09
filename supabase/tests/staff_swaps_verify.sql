-- Staff swaps: checks to run in the SQL editor after applying
--   20261209100000_swap_enum_values.sql
--   20261209100100_staff_swaps.sql
-- Part 1 only reads. Part 2 runs a real swap on two real shifts and then
-- throws everything away: it ends by raising an error ON PURPOSE, which
-- rolls the whole block back. Its result is the text of that error.

-- ── Part 1: structure ────────────────────────────────────────────────────
select jsonb_pretty(jsonb_build_object(
  -- Expect the 5 old values, then awaiting_admin, completed, admin_rejected, expired.
  'swap_status', (select jsonb_agg(enumlabel order by enumsortorder) from pg_enum where enumtypid = 'public.swap_status'::regtype),
  -- Expect 12 values starting swap_ (4 old, 8 new).
  'swap_notification_types', (select count(*) from pg_enum where enumtypid = 'public.notification_type'::regtype and enumlabel like 'swap\_%'),
  -- Expect YES for all three.
  'nullable', (select jsonb_object_agg(column_name, is_nullable) from information_schema.columns
               where table_schema = 'public' and table_name = 'swap_requests' and column_name in ('target_id', 'target_entry_id', 'requester_entry_id')),
  -- Expect 11 new columns.
  'new_columns', (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'swap_requests'
                  and column_name in ('kind', 'needs_admin', 'admin_reasons', 'expires_at', 'accepted_at', 'applied_at', 'applied_batch_id', 'cancelled_by', 'cancelled_at', 'cancel_reason', 'admin_reminded_at')),
  -- Expect exactly: swaps_admin_all (ALL), swaps_select_involved (SELECT),
  -- swap_targets_admin_all (ALL), swap_targets_select_involved (SELECT).
  -- No INSERT or UPDATE policy for non-admins.
  'policies', (select jsonb_agg(tablename || '.' || policyname || ':' || cmd order by 1) from pg_policies
               where schemaname = 'public' and tablename in ('swap_requests', 'swap_request_targets')),
  -- Expect true for both.
  'row_level_security', (select jsonb_object_agg(relname, relrowsecurity) from pg_class where relname in ('swap_requests', 'swap_request_targets') and relnamespace = 'public'::regnamespace),
  -- Expect only swap_request_is_mine, swap_request_asks_me and
  -- swap_request_target_count here: nothing that changes state.
  'callable_by_signed_in_users', (select jsonb_agg(proname order by proname) from pg_proc p
               where pronamespace = 'public'::regnamespace and proname like 'swap\_%' and has_function_privilege('authenticated', p.oid, 'execute')),
  -- Expect none.
  'callable_without_signing_in', (select coalesce(jsonb_agg(proname), '[]') from pg_proc p
               where pronamespace = 'public'::regnamespace and proname like 'swap\_%' and has_function_privilege('anon', p.oid, 'execute')),
  -- Expect swap_roster_entry_deleted, swap_roster_entry_updated, swap_undo_logged.
  'triggers', (select jsonb_agg(tgname order by tgname) from pg_trigger where tgname like 'swap\_%' and not tgisinternal),
  -- Expect "7 * * * *", active.
  'hourly_job', (select jsonb_agg(schedule || ' active=' || active) from cron.job where jobname = 'swap-requests-hourly'),
  -- Expect ON DELETE SET NULL on both.
  'entry_foreign_keys', (select jsonb_agg(pg_get_constraintdef(oid)) from pg_constraint where conrelid = 'public.swap_requests'::regclass and conname like '%entry_id_fkey'),
  -- Expect both names once email is set up; null until then (no email is sent).
  'vault_secrets', (select jsonb_agg(name) from vault.secrets where name in ('swap_requests_url', 'swap_requests_secret'))
)) as structure;

-- ── Part 2: behaviour, rolled back ───────────────────────────────────────
-- Expect an error whose text starts "VERIFY" and contains:
--   second_request_same_shift  refused (unique)
--   wrong_person_accept        not_yours
--   first_accept               completed      second_accept  filled      repeat_accept  already
--   a_now_held_by_b / b_now_held_by_a   true
--   log_rows                   2 rows: action assign, reason swap, note "Staff swap request"
--   targets                    winner accepted, other filled
--   after_undo                 status cancelled; undo_notices 2
--   cover_accept               awaiting_admin; cover_roster_unchanged true
--   approve                    completed; cover_applied true; approve_again already
--   edit_under_open_request    status cancelled; edit_notices 2
--   accept_after_expiry        expired; hourly_expired expired
--   delete_shift_ok            true
do $$
declare
  a record; b record; c record;
  v_req uuid; v_req2 uuid; v_req3 uuid; v_ty uuid; v_tz uuid; v_t2 uuid;
  res jsonb := '{}'::jsonb; j jsonb; v_batch uuid; v_dup text := 'no error';
begin
  select e.id, e.profile_id, e.date into a from roster_entries e join roster_months m on m.id = e.roster_month_id join profiles p on p.id = e.profile_id
    where m.status = 'published' and m.deleted_at is null and e.date > current_date + 5 and not e.is_locum and e.vacated_profile_id is null
      and p.category = 'MO' and p.role = 'doctor' order by e.date, e.id limit 1;
  select e.id, e.profile_id, e.date into b from roster_entries e join roster_months m on m.id = e.roster_month_id join profiles p on p.id = e.profile_id
    where m.status = 'published' and e.date > a.date + 3 and not e.is_locum and p.category in ('MO', 'Registrar') and p.role = 'doctor'
      and e.profile_id <> a.profile_id order by e.date, e.id limit 1;
  select e.id, e.profile_id, e.date into c from roster_entries e join roster_months m on m.id = e.roster_month_id join profiles p on p.id = e.profile_id
    where m.status = 'published' and e.date > b.date and not e.is_locum and p.category in ('MO', 'Registrar') and p.role = 'doctor'
      and e.profile_id not in (a.profile_id, b.profile_id) order by e.date, e.id limit 1;
  if a.id is null or b.id is null or c.id is null then
    raise exception 'VERIFY could not find three future shifts on a published roster to test with';
  end if;
  res := res || jsonb_build_object('label', swap_shift_label(a.id), 'start', swap_shift_start(a.id));

  v_req := swap_create(a.profile_id, a.id, 'swap', ' test ', now() + interval '1 day', jsonb_build_array(
    jsonb_build_object('target_id', b.profile_id, 'target_entry_id', b.id),
    jsonb_build_object('target_id', c.profile_id, 'target_entry_id', c.id)));
  begin
    perform swap_create(a.profile_id, a.id, 'swap', null, now() + interval '1 day',
      jsonb_build_array(jsonb_build_object('target_id', c.profile_id, 'target_entry_id', c.id)));
  exception when unique_violation then v_dup := 'refused (unique)';
  end;
  res := res || jsonb_build_object('second_request_same_shift', v_dup);
  select id into v_ty from swap_request_targets where swap_request_id = v_req and target_id = b.profile_id;
  select id into v_tz from swap_request_targets where swap_request_id = v_req and target_id = c.profile_id;

  res := res || jsonb_build_object('wrong_person_accept', swap_commit_accept(v_req, v_ty, c.profile_id, false, null, null) ->> 'result');
  j := swap_commit_accept(v_req, v_ty, b.profile_id, false, null, 'fine');
  v_batch := (j ->> 'batch_id')::uuid;
  res := res || jsonb_build_object(
    'first_accept', j ->> 'result',
    'second_accept', swap_commit_accept(v_req, v_tz, c.profile_id, false, null, null) ->> 'result',
    'repeat_accept', swap_commit_accept(v_req, v_ty, b.profile_id, false, null, null) ->> 'result',
    'a_now_held_by_b', (select profile_id = b.profile_id and is_manual_override from roster_entries where id = a.id),
    'b_now_held_by_a', (select profile_id = a.profile_id from roster_entries where id = b.id),
    'log_rows', (select jsonb_agg(jsonb_build_object('action', action, 'reason', reason, 'note', note, 'by_accepter', changed_by = b.profile_id))
                 from roster_entry_changes where batch_id = v_batch),
    'request', (select jsonb_build_object('status', status, 'batch', applied_batch_id = v_batch, 'reason', requester_notes, 'reply', target_response_notes) from swap_requests where id = v_req),
    'targets', (select jsonb_object_agg(case when target_id = b.profile_id then 'winner' else 'other' end, status) from swap_request_targets where swap_request_id = v_req));

  -- An administrator's undo, as lib/rosterUndo.js logs it.
  insert into roster_entry_changes (roster_month_id, roster_entry_id, entry_date, shift_code, action, changed_by, batch_id, side_effects)
    select roster_month_id, a.id, a.date, 'WD_08', 'undo', c.profile_id, gen_random_uuid(), jsonb_build_object('reverses_batch_id', v_batch)
    from roster_entries where id = a.id;
  res := res || jsonb_build_object(
    'after_undo', (select jsonb_build_object('status', status, 'why', cancel_reason) from swap_requests where id = v_req),
    'undo_notices', (select count(*) from notifications where link = '/swaps?request=' || v_req and title = 'Swap undone'));

  -- Cover only: waits for an administrator and leaves the roster alone.
  v_req2 := swap_create(c.profile_id, c.id, 'cover', 'need cover', now() + interval '1 day',
    jsonb_build_array(jsonb_build_object('target_id', a.profile_id, 'target_entry_id', null)));
  select id into v_t2 from swap_request_targets where swap_request_id = v_req2;
  j := swap_commit_accept(v_req2, v_t2, a.profile_id, true, '[{"code":"cover_only"}]'::jsonb, null);
  res := res || jsonb_build_object('cover_accept', j ->> 'result',
    'cover_roster_unchanged', (select profile_id = c.profile_id from roster_entries where id = c.id));
  begin
    j := swap_commit_approve(v_req2, b.profile_id, 'ok by me');
    res := res || jsonb_build_object('approve', j ->> 'result',
      'cover_applied', (select profile_id = a.profile_id from roster_entries where id = c.id),
      'approve_again', swap_commit_approve(v_req2, b.profile_id, null) ->> 'result');
    raise exception 'ROLLBACK_INNER';
  exception when others then
    if sqlerrm <> 'ROLLBACK_INNER' then raise; end if;
  end;

  -- An administrator edits the shift while the request is still open.
  update roster_entries set profile_id = b.profile_id where id = c.id;
  res := res || jsonb_build_object(
    'edit_under_open_request', (select jsonb_build_object('status', status, 'why', cancel_reason) from swap_requests where id = v_req2),
    'edit_notices', (select count(*) from notifications where link = '/swaps?request=' || v_req2 and type = 'swap_cancelled'));

  -- Expiry.
  v_req3 := swap_create(b.profile_id, c.id, 'cover', 'x', now() - interval '1 hour',
    jsonb_build_array(jsonb_build_object('target_id', a.profile_id, 'target_entry_id', null)));
  res := res || jsonb_build_object('accept_after_expiry',
    swap_commit_accept(v_req3, (select id from swap_request_targets where swap_request_id = v_req3), a.profile_id, true, null, null) ->> 'result');
  perform swap_requests_hourly();
  res := res || jsonb_build_object('hourly_expired', (select status from swap_requests where id = v_req3));

  -- A shift an old request points at can still be deleted.
  delete from roster_entries where id = a.id;
  res := res || jsonb_build_object('delete_shift_ok', (select requester_entry_id is null from swap_requests where id = v_req));

  raise exception 'VERIFY %', jsonb_pretty(res);
end $$;

-- ── Part 3: nothing was left behind ──────────────────────────────────────
-- Run straight after part 2, before anyone has used swaps. Expect all 0.
select
  (select count(*) from swap_requests) as requests,
  (select count(*) from swap_request_targets) as targets,
  (select count(*) from notifications where link like '/swaps?request=%') as swap_notifications,
  (select count(*) from roster_entry_changes where note = 'Staff swap request') as swap_log_rows;
