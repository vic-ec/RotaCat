-- When the requester last changed their own request while it was still
-- pending (type, dates, days or motivation). Null if never edited. Shown as
-- "Edited on ..." to the requester and to the admin reviewing it.
alter table public.leave_requests add column if not exists edited_at timestamptz;
comment on column public.leave_requests.edited_at is
  'When the requester last changed this request while it was still pending. Null if never edited.';
