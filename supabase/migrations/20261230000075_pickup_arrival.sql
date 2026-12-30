-- Arrival at the pickup (Jorge, 2026-12-30, first live test): a driver picked up his travellers
-- and drove off without tapping "Voy en camino" or "Cliente recogido". The lateness check kept
-- measuring the drive from his moving position BACK to the hotel and alerted the team that he was
-- 40 minutes late, while his phone showed he had been at the pickup all along.
--
-- 1. bookings.arrived_at: stamped once, by report_location() only, when the assigned driver's
--    position for that trip is within 300 m of the pickup point (bookings.origin_coords) while
--    the trip is confirmed (not yet started), from one hour before the pickup time. Positions
--    with a stated accuracy worse than 200 m don't count. Trips without a pickup point are skipped.
--    From then on the driver is not late (src/lib/eta.ts, src/lib/pickupArrival.ts).
-- 2. bookings.pickup_nudge_at: when the driver was reminded, once, to tap "Cliente recogido"
--    (he had arrived, the trip is not started and the car is more than 1 km from the pickup).
-- 3. Both are cleared when the driver, the pickup time or the pickup place changes.
--
-- Who can write them: drivers and travellers cannot update bookings at all (bookings_admin_write
-- is the only write policy); report_location() is security definer and stamps only the calling
-- driver's own trip, picked by tracking_window().
--
-- report_location() is the definition from 0028 with the arrival step added; nothing else changes
-- (same signature, same grants). Independent of 0074 (busy-day pricing), which touches none of this.
-- Runs once, after every earlier file.

alter table public.bookings
  add column if not exists arrived_at      timestamptz,
  add column if not exists pickup_nudge_at timestamptz;
comment on column public.bookings.arrived_at is
  'When the assigned driver''s reported position was first within 300 m of the pickup point, before the trip started. Stamped only by report_location(); cleared when the driver, pickup time or pickup place changes.';
comment on column public.bookings.pickup_nudge_at is
  'When the driver was reminded to tap "Cliente recogido" (arrived, trip not started, car more than 1 km from the pickup). Once per arrival.';

-- Metres between two points (haversine, mean Earth radius). No PostGIS needed at these distances.
create or replace function public.distance_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision
language sql
immutable
set search_path = public
as $$
  select 2 * 6371008.8 * asin(least(1, sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))));
$$;
revoke all on function public.distance_m(double precision, double precision, double precision, double precision) from public, anon;
grant execute on function public.distance_m(double precision, double precision, double precision, double precision) to authenticated, service_role;

-- The app reports a position. Returns false (and stores nothing) when sharing is not allowed
-- right now, which tells the app to stop.
create or replace function public.report_location(
  p_lat double precision, p_lng double precision,
  p_accuracy real default null, p_speed real default null, p_heading real default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  w record;
begin
  if not exists (select 1 from public.drivers d where d.id = auth.uid() and d.location_consent_at is not null) then
    return false;
  end if;
  select * into w from public.tracking_window();
  if not found then
    delete from public.driver_locations where driver_id = auth.uid();
    return false;
  end if;
  insert into public.driver_locations (driver_id, lat, lng, accuracy_m, speed_mps, heading, booking_id, recorded_at)
  values (auth.uid(), p_lat, p_lng, p_accuracy, p_speed, p_heading, w.booking_id, now())
  on conflict (driver_id) do update
     set lat = excluded.lat, lng = excluded.lng, accuracy_m = excluded.accuracy_m, speed_mps = excluded.speed_mps,
         heading = excluded.heading, booking_id = excluded.booking_id, recorded_at = now();
  -- Arrival at the pickup (0075): once per trip, before it starts, from one hour before the pickup.
  if w.status = 'confirmed' and (p_accuracy is null or p_accuracy <= 200) then
    update public.bookings b
       set arrived_at = now()
     where b.id = w.booking_id
       and b.assigned_driver_id = auth.uid()
       and b.status = 'confirmed'
       and b.arrived_at is null
       and b.scheduled_at <= now() + interval '1 hour'
       and jsonb_typeof(b.origin_coords -> 'lat') = 'number'
       and jsonb_typeof(b.origin_coords -> 'lng') = 'number'
       and public.distance_m(p_lat, p_lng, (b.origin_coords ->> 'lat')::double precision, (b.origin_coords ->> 'lng')::double precision) <= 300;
    if found then
      -- The driver is there: the arrival estimate no longer applies.
      update public.driver_locations set eta_at = null, late_min = null where driver_id = auth.uid();
    end if;
  end if;
  return true;
end;
$$;
revoke all on function public.report_location(double precision, double precision, real, real, real) from public, anon;
grant execute on function public.report_location(double precision, double precision, real, real, real) to authenticated;

-- A new driver, pickup time or pickup place: the recorded arrival (and its reminder) no longer apply.
-- Only the pickup point's lat/lng count as "the place" in origin_coords (a saved road route there is not a move).
create or replace function public.bookings_reset_arrival()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.assigned_driver_id is distinct from old.assigned_driver_id
     or new.scheduled_at is distinct from old.scheduled_at
     or new.origin is distinct from old.origin
     or (new.origin_coords -> 'lat') is distinct from (old.origin_coords -> 'lat')
     or (new.origin_coords -> 'lng') is distinct from (old.origin_coords -> 'lng') then
    new.arrived_at := null;
    new.pickup_nudge_at := null;
  end if;
  return new;
end;
$$;
revoke all on function public.bookings_reset_arrival() from public, anon, authenticated;

drop trigger if exists bookings_reset_arrival on public.bookings;
create trigger bookings_reset_arrival
  before update on public.bookings
  for each row execute function public.bookings_reset_arrival();
