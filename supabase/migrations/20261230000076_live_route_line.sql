-- The live map's road line (Jorge, 2026-12-30): the map on /admin/live and on the traveller's
-- trip page draws the road the car will take, not only the car and the pins.
--
-- 1. driver_locations.eta_route: the road from the driver's position to the pickup, from the
--    arrival check the server already asks Google for every 5–10 minutes (src/lib/eta.ts; same
--    request, same price). { polyline, to }: Google's encoded polyline and the pickup it leads to.
-- 2. bookings.road_route: the road from the pickup to the drop-off, looked up once per booking at
--    Google's cheapest rate (src/lib/liveRoute.ts). { polyline, from, to }, or { failed_at, from,
--    to } when Google gave no road (retried after 6 hours). A changed pickup or drop-off makes it
--    stale; the server looks it up again.
--
-- Who can write them: only the server (service role). Drivers can read their own driver_locations
-- row (existing policy, unchanged) and so their own line to the pickup; nobody but the team writes
-- bookings (bookings_admin_write, unchanged). Neither column holds anyone's contact details.
-- Nothing else changes. Runs once, after every earlier file.

alter table public.driver_locations
  add column if not exists eta_route jsonb;
comment on column public.driver_locations.eta_route is
  'Road from the driver''s position to the pickup at the last arrival check: { polyline, to }. Written by the server only (src/lib/eta.ts).';

alter table public.bookings
  add column if not exists road_route jsonb;
comment on column public.bookings.road_route is
  'Road from the pickup to the drop-off for the live map: { polyline, from, to }, or { failed_at, from, to }. Written by the server only (src/lib/liveRoute.ts).';
