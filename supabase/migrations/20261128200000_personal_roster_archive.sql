-- Personal roster archive: a non-admin's Archive tab is their own view.
--
-- set_roster_months_archived became admin-only (20260815100000, audit 1.4)
-- because it changes roster_months.status for everyone. A doctor archiving
-- a month to tidy their own Roster list hit "not authorized". This table
-- records "I've archived this month" per person instead: it changes
-- nothing for anyone else, and nothing on the roster itself.
--
-- An admin's Archive stays the shared one (status = 'archived').

create table if not exists public.roster_month_personal_archives (
  profile_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  roster_month_id uuid not null references public.roster_months(id) on delete cascade,
  archived_at timestamptz not null default now(),
  primary key (profile_id, roster_month_id)
);

alter table public.roster_month_personal_archives enable row level security;

-- Each person reads and writes only their own rows.
create policy roster_month_personal_archives_select on public.roster_month_personal_archives
  for select to authenticated using (profile_id = auth.uid());
create policy roster_month_personal_archives_insert on public.roster_month_personal_archives
  for insert to authenticated with check (profile_id = auth.uid() and public.is_approved());
create policy roster_month_personal_archives_delete on public.roster_month_personal_archives
  for delete to authenticated using (profile_id = auth.uid());

grant select, insert, delete on public.roster_month_personal_archives to authenticated;
