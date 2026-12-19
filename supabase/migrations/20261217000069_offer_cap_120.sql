-- Driver offers top out at 120% of the suggested payout (was 130%), and never above the client's
-- price (Jorge, 2026-12-17; found by the launch test sweep).
--
-- With 130% a driver could send an offer above what the traveller pays (the payout is about 80%
-- of the price, so roughly anything over 125%). accept_offer() refuses those, so the offer could
-- never be chosen and the driver was never told. 120% of the payout stays under the price on
-- every ordinary ride, so the range drivers see gives nothing away; on the rare ride where the
-- ferry or boat share makes 120% reach the price, the top is the price itself.
-- Safe to run once: replaces offer_job() (as in migration 0066, with the new top).

create or replace function public.offer_job(p_booking uuid, p_vehicle uuid, p_amount numeric, p_note text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.bookings%rowtype;
  v public.driver_vehicles%rowtype;
  top numeric;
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
  -- 70% to 120% of the payout, and never above the client's price (the team could never accept
  -- that). The cap at the price only bites on rides with a large ferry or boat share.
  top := least(round(b.driver_payout * 1.20), floor(b.total_price));
  if p_amount is null or p_amount < round(b.driver_payout * 0.70) or p_amount > top then
    raise exception 'Offers must be between $% and $%.', round(b.driver_payout * 0.70), top;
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
