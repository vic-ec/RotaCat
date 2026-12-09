-- Staff swaps, part 1 of 2: the new status and notification values.
--
-- On its own because Postgres will not let a new enum value be used in the
-- transaction that adds it; part 2 (20261209100100_staff_swaps.sql) uses
-- them. Additive only: nothing is renamed or removed. `admin_approved` and
-- `rejected` stay in swap_status, though the new flow does not write them.

alter type public.swap_status add value if not exists 'awaiting_admin';
alter type public.swap_status add value if not exists 'completed';
alter type public.swap_status add value if not exists 'admin_rejected';
alter type public.swap_status add value if not exists 'expired';

alter type public.notification_type add value if not exists 'swap_requested';
-- 'swap_accepted' is already there.
alter type public.notification_type add value if not exists 'swap_declined';
alter type public.notification_type add value if not exists 'swap_filled';
alter type public.notification_type add value if not exists 'swap_cancelled';
alter type public.notification_type add value if not exists 'swap_expired';
alter type public.notification_type add value if not exists 'swap_needs_admin';
alter type public.notification_type add value if not exists 'swap_approved';
-- 'swap_rejected' is already there.
alter type public.notification_type add value if not exists 'swap_applied';
