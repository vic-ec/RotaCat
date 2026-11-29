-- Public holidays: let admins maintain the list from the app.
--
-- public_holidays is read by the roster grid, the scheduler, leave-day
-- counting and days in lieu, but until now it could only be changed with
-- SQL: the table had a SELECT policy and nothing else. Each new year (and
-- every one-off declared holiday, such as an election day) therefore needed
-- someone with database access. These policies give admins insert, update
-- and delete; everyone else keeps read-only access.

create policy public_holidays_admin_insert on public.public_holidays
  for insert to authenticated with check (public.is_admin());

create policy public_holidays_admin_update on public.public_holidays
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy public_holidays_admin_delete on public.public_holidays
  for delete to authenticated using (public.is_admin());
