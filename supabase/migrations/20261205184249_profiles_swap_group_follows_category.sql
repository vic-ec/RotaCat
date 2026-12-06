-- profiles.swap_group always follows role and category.
--
-- A roster run failed with "'locum' is not a valid SwapGroup": a profile
-- created as a locum (swap_group = 'locum') was later changed to a doctor
-- with category Registrar, and nothing updated swap_group. The frontend now
-- sets it on a role/category change; this trigger makes the same true
-- however the row is written (SQL editor, an RPC, a future screen).
--
-- Mapping -- must match DEFAULT_SWAP_GROUP in src/lib/staffDefaults.js and
-- _SENIOR_CATEGORIES in RotaCatScheduler app/db/loader.py:
--   senior: MO, Registrar, Consultant
--   junior: every other category
-- (staffDefaults maps the category 'Locum' to 'locum'. On a row whose ROLE
-- is doctor that value is exactly what broke the run, so here it is junior.)
--
-- Deliberately narrow:
--   * Locum and clerk rows are left untouched (locums keep 'locum').
--   * A doctor with no category yet is left untouched.
--   * On an update it acts only when role or category actually changed, so
--     a group an admin set on purpose survives every unrelated save.

create or replace function public.profiles_swap_group_follows_category()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if new.role <> 'doctor' or new.category is null then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and new.role is not distinct from old.role
     and new.category is not distinct from old.category then
    return new;
  end if;

  new.swap_group := case
    when new.category::text in ('MO', 'Registrar', 'Consultant') then 'senior'
    else 'junior'
  end;
  return new;
end;
$$;

create trigger profiles_swap_group_follows_category
  before insert or update of role, category on public.profiles
  for each row execute function public.profiles_swap_group_follows_category();
