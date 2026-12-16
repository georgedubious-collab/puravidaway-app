-- Offers: three loose ends found by the launch test sweep (2026-12-15, e2e/full/sweep-*.spec.ts).
--
-- 1. A driver who withdrew an offer could never offer again on that job: offer_job() reopens the
--    driver's existing row (one offer per driver per job), but guard_bid_status() refused any
--    status change other than "withdrawn". The driver only saw "We couldn't send your offer".
--    The same hit a driver who blocked a day and unblocked it (set_unavailable withdraws offers).
--    Now offer_job() marks its own change, after all its checks (approved driver and vehicle,
--    seats, category, amount range, open job), and the guard lets exactly that through.
--    A driver still cannot switch an offer back on by writing to the table directly.
-- 2. When the team assigned a driver by hand, the other drivers' offers stayed "submitted"
--    forever (accepting an offer already declines the rest, migration 0017).
-- 3. When a booking was cancelled, its offers stayed "submitted" on a dead job.
--    Both now close: other drivers' open offers become "declined" (what drivers already see when
--    someone else's offer is chosen), whichever path changed the booking.
--
-- Safe to run once, in order: replaces two functions and adds one trigger.

-- 1 -----------------------------------------------------------------------------------------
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

-- offer_job() as in migration 0054, plus the marker around its insert.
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
  if p_amount is null or p_amount < round(b.driver_payout * 0.70) or p_amount > round(b.driver_payout * 1.30) then
    raise exception 'Offers must be between $% and $%.', round(b.driver_payout * 0.70), round(b.driver_payout * 1.30);
  end if;
  if p_note is not null and not public.no_contact_details(p_note) then
    raise exception 'Please keep phone numbers, emails and links out of the note.';
  end if;

  -- Tells guard_bid_status() that this change comes from here, after all the checks above: a
  -- driver who withdrew (or whose offer was closed when the job came back) may offer again.
  perform set_config('app.bid_from_offer_job', 'on', true);
  insert into public.bids (booking_id, driver_id, bid_amount, vehicle_id, note, status, vehicle_snapshot)
  values (b.id, auth.uid(), round(p_amount, 2), v.id, nullif(trim(p_note), ''), 'submitted',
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

-- 2 and 3 ------------------------------------------------------------------------------------
create or replace function public.close_offers_on_booking_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    perform set_config('app.bid_housekeeping', 'on', true);
    update public.bids set status = 'declined', updated_at = now()
     where booking_id = new.id and status = 'submitted';
    perform set_config('app.bid_housekeeping', 'off', true);
  elsif new.assigned_driver_id is not null and new.assigned_driver_id is distinct from old.assigned_driver_id then
    perform set_config('app.bid_housekeeping', 'on', true);
    update public.bids set status = 'declined', updated_at = now()
     where booking_id = new.id and status = 'submitted' and driver_id <> new.assigned_driver_id;
    perform set_config('app.bid_housekeeping', 'off', true);
  end if;
  return null;
end;
$$;
revoke all on function public.close_offers_on_booking_change() from public, anon, authenticated;

drop trigger if exists bookings_close_offers on public.bookings;
create trigger bookings_close_offers
  after update of status, assigned_driver_id on public.bookings
  for each row execute function public.close_offers_on_booking_change();
