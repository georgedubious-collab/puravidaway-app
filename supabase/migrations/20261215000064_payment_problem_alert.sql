-- 0064 — A new team alert, "Problema con un pago con tarjeta" (kind payment_problem): a card hold
-- that expired before it was charged (src/lib/stripePayments.ts). Without it the booking quietly
-- went back to "to pay" and nobody was told. Both alert tables list the kinds they accept; add it
-- to each. Same pattern as migration 0063. Safe to run once, in order (after 0063).

alter table public.team_alerts drop constraint if exists team_alerts_kind_check;
alter table public.team_alerts add constraint team_alerts_kind_check
  check (kind in ('late_driver', 'no_location', 'no_driver', 'tonight', 'driver_removed', 'low_rating', 'new_request', 'driver_lead', 'payment_problem', 'test'));
alter table public.admin_alert_prefs drop constraint if exists admin_alert_prefs_muted_kinds_check;
alter table public.admin_alert_prefs add constraint admin_alert_prefs_muted_kinds_check
  check (muted_kinds <@ array['late_driver', 'no_location', 'no_driver', 'tonight', 'driver_removed', 'low_rating', 'new_request', 'driver_lead', 'payment_problem']::text[]);
