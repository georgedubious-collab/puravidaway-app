-- Fixed driver payout: no more bidding (Jorge, 2026-12-19).
--
-- 1. Drivers no longer propose their own amount. "Lo quiero" says they want the job at the
--    payout it is listed at, and the team still picks among the drivers who said yes. offer_job()
--    keeps its four inputs so older app versions keep working, but ignores the amount: the offer
--    always records the booking's current driver_payout. Nothing is refused because of an amount,
--    so the old "Offers must be between $X and $Y" error (whose top could be the client's price)
--    is gone.
-- 2. accept_offer() pays the booking's current payout (normally the same figure the driver said
--    yes to; if the team changed the payout in between, the new one), and records it on the
--    accepted offer. Offers sent with a custom amount before this change are paid the payout too.
--    Everything else is as in migration 0070 (on top of 0068).
-- 3. A driver swapped directly for another after an accepted offer: the new driver is paid the
--    payout the job was listed at, not the first driver's amount (claimed_at cleared, as the new
--    driver didn't come from an offer). Extends restore_listed_payout() from migration 0068; a save
--    that sets a new payout at the same time keeps the team's figure.
-- 4. A driver could not remove a vehicle that had ever been on a decided (accepted, declined or
--    withdrawn) offer: removing it clears the offer's vehicle, and guard_bid_status() refused any
--    change to a closed offer. Now clearing the vehicle, and nothing else, is let through. Removing
--    a vehicle on an active trip or an open offer is still refused (migration 0070).
--
-- Safe to run once, in order: replaces four functions, no table changes.

-- 1 -----------------------------------------------------------------------------------------
-- offer_job() as in migration 0069, without the amount range: the offer is the listed payout.
create or replace function public.offer_job(p_booking uuid, p_vehicle uuid, p_amount numeric, p_note text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.bookings%rowtype;
  v public.driver_vehicles%rowtype;
begin
  if not public.is_approved_driver() then
    raise exception 'Your driver account is not approved for trips yet.';
  end if;
  if exists (select 1 from public.drivers d where d.id = auth.uid() and d.review_hold) then
    raise exception 'Your new documents are being checked. You can send offers again once our team approves them.';
  end if;
  select * into v from public.driver_vehicles
   where id = p_vehicle and driver_id = auth.uid() and status = 'approved';
  if not found or not public.vehicle_documents_current(v) then
    raise exception 'Pick one of your approved vehicles with current documents.';
  end if;
  if v.review_hold then
    raise exception 'That vehicle''s new documents are being checked. Pick another vehicle, or wait for our team to approve them.';
  end if;
  select * into b from public.bookings where id = p_booking;
  if not found or b.status <> 'pending_bids' or b.driver_payout is null
     or b.posting_closes_at is null or b.posting_closes_at <= now() then
    raise exception 'This job is no longer open.';
  end if;
  if b.scheduled_at <= now() then
    raise exception 'This job is in the past.';
  end if;
  if exists (select 1 from public.driver_unavailable u
              where u.driver_id = auth.uid() and u.day = (b.scheduled_at at time zone 'America/Costa_Rica')::date) then
    raise exception 'You marked that day as unavailable. Unblock it in your calendar to offer on this job.';
  end if;
  if b.passenger_count is not null and coalesce(v.passenger_capacity, 0) < b.passenger_count then
    raise exception 'That vehicle has % seats; this group needs %.', coalesce(v.passenger_capacity, 0), b.passenger_count;
  end if;
  if not public.vehicle_can_serve(v.vehicle_class, b.vehicle_class) then
    raise exception 'That vehicle''s category can''t take this job. Pick another of your vehicles.';
  end if;
  -- No bidding (2026-12-19): p_amount is ignored (older apps still send one); the offer is
  -- always the job's listed payout.
  if p_note is not null and not public.no_contact_details(p_note) then
    raise exception 'Please keep phone numbers, emails and links out of the note.';
  end if;

  -- Tells guard_bid_status() that this change comes from here, after all the checks above: a
  -- driver who withdrew (or whose offer was closed when the job came back) may offer again.
  perform set_config('app.bid_from_offer_job', 'on', true);
  insert into public.bids (booking_id, driver_id, bid_amount, vehicle_id, note, status, vehicle_snapshot)
  values (b.id, auth.uid(), b.driver_payout, v.id, nullif(trim(p_note), ''), 'submitted',
          jsonb_build_object('make_model', v.make_model, 'plate', v.plate, 'seats', v.passenger_capacity))
  on conflict (booking_id, driver_id) do update
     set bid_amount = excluded.bid_amount, vehicle_id = excluded.vehicle_id, note = excluded.note,
         status = 'submitted', vehicle_snapshot = excluded.vehicle_snapshot, updated_at = now();
  perform set_config('app.bid_from_offer_job', 'off', true);
  return b.booking_ref;
end;
$$;
revoke all on function public.offer_job(uuid, uuid, numeric, text) from public, anon;
grant execute on function public.offer_job(uuid, uuid, numeric, text) to authenticated;

-- 2 -----------------------------------------------------------------------------------------
-- accept_offer() as in migration 0070, paying the booking's current payout instead of the
-- offer's own amount.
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
  if b.driver_payout is null then
    raise exception 'The booking has no driver payout. Set the payout before accepting.';
  end if;
  if b.driver_payout > b.total_price then
    raise exception 'The payout is higher than the client''s price.';
  end if;

  update public.bookings
     set assigned_driver_id = o.driver_id,
         assigned_vehicle_id = o.vehicle_id,
         status = 'confirmed',
         listed_payout = coalesce(b.listed_payout, b.driver_payout),
         driver_payout = b.driver_payout,
         platform_fee = total_price - b.driver_payout,
         claimed_at = now()
   where id = b.id;
  update public.bids set status = 'accepted', bid_amount = b.driver_payout, updated_at = now() where id = o.id;
  update public.bids set status = 'declined', updated_at = now()
   where booking_id = b.id and id <> o.id and status = 'submitted';
  return b.booking_ref;
end;
$$;
revoke all on function public.accept_offer(uuid) from public, anon;
grant execute on function public.accept_offer(uuid) to authenticated;

-- 3 -----------------------------------------------------------------------------------------
-- restore_listed_payout() as in migration 0068, plus the direct driver swap.
create or replace function public.restore_listed_payout()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.assigned_driver_id is not null and new.assigned_driver_id is null
     and new.status = 'pending_bids' and old.status is distinct from 'pending_bids'
     and old.listed_payout is not null then
    new.driver_payout := old.listed_payout;
    new.platform_fee := new.total_price - old.listed_payout;
    new.claimed_at := null;
  -- The team swaps the driver of an accepted offer for another driver directly: the new driver
  -- gets the listed payout, not the first driver's offer. A save that also sets a new payout keeps
  -- the team's figure.
  elsif old.assigned_driver_id is not null and new.assigned_driver_id is not null
     and new.assigned_driver_id is distinct from old.assigned_driver_id
     and old.claimed_at is not null and old.listed_payout is not null
     and new.driver_payout is not distinct from old.driver_payout then
    new.driver_payout := old.listed_payout;
    new.platform_fee := new.total_price - old.listed_payout;
    new.claimed_at := null;
  end if;
  return new;
end;
$$;

-- 4 -----------------------------------------------------------------------------------------
-- guard_bid_status() as in migration 0066, plus: removing a vehicle may clear it from the
-- driver's closed offers (the foreign key sets bids.vehicle_id to null). Only that column may
-- change; drivers still can't write closed offers themselves (bids_driver_withdraw only allows
-- open offers), and vehicles on open offers can't be removed (migration 0070).
create or replace function public.guard_bid_status()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- The database's own housekeeping (offer_job after its checks, or closing offers when the
  -- team assigns or cancels) is not a driver editing the table.
  if coalesce(current_setting('app.bid_from_offer_job', true), '') = 'on'
     or coalesce(current_setting('app.bid_housekeeping', true), '') = 'on' then
    return new;
  end if;
  if old.vehicle_id is not null and new.vehicle_id is null
     and (to_jsonb(new) - 'vehicle_id') = (to_jsonb(old) - 'vehicle_id') then
    return new;
  end if;
  if auth.uid() is not null and not public.is_admin() then
    if new.booking_id <> old.booking_id or new.driver_id <> old.driver_id then
      raise exception 'A bid cannot be moved to another booking or driver';
    end if;
    if new.status is distinct from old.status and new.status <> 'withdrawn' then
      raise exception 'Drivers can only withdraw a bid';
    end if;
    if old.status <> 'submitted' then
      raise exception 'This bid can no longer be changed';
    end if;
    if new.status = 'submitted'
       and (not public.is_approved_driver() or not public.is_open_request(new.booking_id)) then
      raise exception 'This request is closed';
    end if;
  end if;
  return new;
end;
$$;
