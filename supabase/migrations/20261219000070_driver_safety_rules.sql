-- Driver safety rules (pre-launch review, 2026-12-19).
--
-- 1. KYC files can no longer be overwritten. Drivers could replace a file in their own folder
--    of the private document store (policy kyc_docs_driver_replace, migration 0004). Swapping
--    the file behind an already-approved document keeps the same stored path, so the "changed
--    since last review" hold (migration 0031) never fired. The website and the driver app always
--    upload to a new file name with upsert off, so nothing uses the replace permission.
-- 2. A vehicle can't be deleted while it is on a confirmed or on-the-road trip, or on an offer
--    that is still open. Deleting it used to clear the vehicle from those trips and offers
--    silently (the traveller's driver card disappeared, and the team could accept an offer with
--    no vehicle). accept_offer() now also refuses an offer whose vehicle is missing, no longer
--    approved, or on hold while new documents are checked.
-- 3. "Trip ended" needs the trip to have plausibly happened: not earlier than 30 minutes before
--    the pickup time, and at least 10 minutes after "Client picked up" (bookings.started_at;
--    trips started before that column was filled only get the first rule).
--
-- Safe to run once, in order: drops one policy, adds one trigger, replaces two functions.

-- 1 -----------------------------------------------------------------------------------------
drop policy if exists kyc_docs_driver_replace on storage.objects;

-- 2 -----------------------------------------------------------------------------------------
create or replace function public.guard_vehicle_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.bookings b
              where b.assigned_vehicle_id = old.id and b.status in ('confirmed', 'in_progress'))
     or exists (select 1 from public.bids o
                 where o.vehicle_id = old.id and o.status = 'submitted') then
    raise exception 'This vehicle is on an active trip or offer. Ask our team to move it before removing the vehicle.';
  end if;
  return old;
end;
$$;
revoke all on function public.guard_vehicle_delete() from public, anon, authenticated;

drop trigger if exists driver_vehicles_guard_delete on public.driver_vehicles;
create trigger driver_vehicles_guard_delete
  before delete on public.driver_vehicles
  for each row execute function public.guard_vehicle_delete();

-- accept_offer() as in migration 0068, plus the vehicle check.
create or replace function public.accept_offer(p_bid uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.bids%rowtype;
  b public.bookings%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Only the team can accept offers.';
  end if;
  select * into o from public.bids where id = p_bid for update;
  if not found or o.status <> 'submitted' then
    raise exception 'That offer is no longer open.';
  end if;
  if o.vehicle_id is null or not exists (
       select 1 from public.driver_vehicles v
        where v.id = o.vehicle_id and v.driver_id = o.driver_id
          and v.status = 'approved' and not v.review_hold) then
    raise exception 'That offer''s vehicle is no longer approved (removed, suspended or documents being checked). Ask the driver to offer again with another vehicle.';
  end if;
  select * into b from public.bookings where id = o.booking_id for update;
  if not found or b.status <> 'pending_bids' then
    raise exception 'This booking is no longer open for drivers.';
  end if;
  if o.bid_amount > b.total_price then
    raise exception 'The offer is higher than the client''s price.';
  end if;

  update public.bookings
     set assigned_driver_id = o.driver_id,
         assigned_vehicle_id = o.vehicle_id,
         status = 'confirmed',
         listed_payout = coalesce(b.listed_payout, b.driver_payout),
         driver_payout = o.bid_amount,
         platform_fee = total_price - o.bid_amount,
         claimed_at = now()
   where id = b.id;
  update public.bids set status = 'accepted', updated_at = now() where id = o.id;
  update public.bids set status = 'declined', updated_at = now()
   where booking_id = b.id and id <> o.id and status = 'submitted';
  return b.booking_ref;
end;
$$;
revoke all on function public.accept_offer(uuid) from public, anon;
grant execute on function public.accept_offer(uuid) to authenticated;

-- 3 -----------------------------------------------------------------------------------------
-- driver_set_trip_status() as in migration 0029, plus the two "Trip ended" time checks.
create or replace function public.driver_set_trip_status(p_booking uuid, p_status text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.bookings%rowtype;
begin
  if not public.is_approved_driver() then
    raise exception 'Your driver account is not approved for trips.';
  end if;
  select * into b from public.bookings where id = p_booking and assigned_driver_id = auth.uid() for update;
  if not found then
    raise exception 'This trip is not assigned to you.';
  end if;
  if p_status = 'en_route' then
    if b.status <> 'confirmed' then
      raise exception 'This trip can''t be started (it is %).', replace(b.status, '_', ' ');
    end if;
    if b.scheduled_at is null or b.scheduled_at > now() + interval '6 hours' then
      raise exception 'You can start heading to the pickup from 6 hours before the pickup time.';
    end if;
    update public.bookings set en_route_at = coalesce(en_route_at, now()) where id = b.id;
  elsif p_status = 'in_progress' then
    if b.status <> 'confirmed' then
      raise exception 'This trip can''t be started (it is %).', replace(b.status, '_', ' ');
    end if;
    if b.scheduled_at is null or b.scheduled_at > now() + interval '3 hours' then
      raise exception 'You can start the trip from 3 hours before the pickup time.';
    end if;
    update public.bookings set status = 'in_progress', started_at = now() where id = b.id;
    -- The pickup has happened: the arrival estimate no longer applies.
    update public.driver_locations set eta_at = null, late_min = null where driver_id = auth.uid();
  elsif p_status = 'completed' then
    if b.status <> 'in_progress' then
      raise exception 'Start the trip before completing it.';
    end if;
    if b.scheduled_at is not null and b.scheduled_at > now() + interval '30 minutes' then
      raise exception 'You can end the trip from 30 minutes before the pickup time.';
    end if;
    if b.started_at is not null and b.started_at > now() - interval '10 minutes' then
      raise exception 'You can end the trip from 10 minutes after the client was picked up.';
    end if;
    update public.bookings set status = 'completed', completed_at = now() where id = b.id;
    -- Trip ended: stop showing where the driver is.
    delete from public.driver_locations where driver_id = auth.uid() and booking_id = b.id;
  else
    raise exception 'Unknown step.';
  end if;
  return b.booking_ref;
end;
$$;
revoke all on function public.driver_set_trip_status(uuid, text) from public, anon;
grant execute on function public.driver_set_trip_status(uuid, text) to authenticated;
