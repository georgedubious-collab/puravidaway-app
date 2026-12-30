-- 0072 — Driver access rules (Jorge's decisions, 2026-12-19; pre-launch review B1, B2, D2, D8).
--
-- 1. Suspended or rejected drivers lose access to their upcoming trips at once: my_trips() keeps
--    only their completed (and cancelled) trips, so settlement and cash stay visible; no tracking
--    window (report_location() refuses and erases their position) and no trip chat. "Approved"
--    here means drivers.kyc_status = 'approved' only, NOT is_approved_driver(): that one also
--    needs current documents, and a licence that expired yesterday must not hide a trip that is
--    already assigned. Nothing is unassigned: the team gets an alert listing the trips to
--    reassign (server side, src/app/admin/drivers/actions.ts).
-- 2. A trip left "in progress" stops sharing location 4 hours after its expected arrival
--    (trip_expected_end()). Among confirmed trips, the one marked "on my way" comes first, then
--    the pickup nearest to now (it used to be the oldest one, which kept a passed, never-started
--    trip ahead of the next pickup). claim_overdue_trips() (server only, every 5 minutes) erases
--    the stale position and claims each such trip once for the team alert
--    (bookings.overdue_alert_at). No trip is completed automatically.
-- 3. A newly assigned driver reads the trip chat only from the moment they were assigned:
--    bookings.driver_assigned_at, stamped by a trigger whenever assigned_driver_id changes (null
--    without a driver). Nobody writes it directly: the trigger keeps the stamped value on every
--    other update, for the team and the server too. Drivers can't write bookings at all
--    (bookings_admin_write is admins only).
--
-- Replaces (each copied from its latest definition, changing only what is described above):
--   tracking_window()      from 0029     my_trips()        from 0057
--   is_trip_participant()  from 0002     my_chat_unread()  from 0034
--   policy trip_chats_select from 0002
-- report_location() (0028) is unchanged: it follows tracking_window().
--
-- Data: driver_assigned_at is filled once for bookings that have a driver now, from the
-- history (the latest booking_events "assignment" row that gave the booking this driver), else
-- the later of claimed_at / confirmed_at, else now(). The update bumps those bookings'
-- updated_at (bookings_touch); nothing else fires on it.
-- Safe to run once, in order (after 0071).

-- ---------------------------------------------------------------------------
-- 1. New columns
-- ---------------------------------------------------------------------------
alter table public.bookings
  add column if not exists driver_assigned_at timestamptz,
  add column if not exists overdue_alert_at   timestamptz;
comment on column public.bookings.driver_assigned_at is
  'When the current driver was assigned (trigger bookings_stamp_driver_assigned; null without a driver). The driver reads the trip chat from this moment on.';
comment on column public.bookings.overdue_alert_at is
  'When the team was alerted that this trip was still "in progress" 4 hours after its expected arrival (once per booking).';

-- Backfill for bookings that have a driver today (before the trigger below exists).
update public.bookings b
   set driver_assigned_at = coalesce(
         (select max(e.at)
            from public.booking_events e
           where e.booking_id = b.id
             and e.action = 'assignment'
             and e.after ->> 'driver_id' = b.assigned_driver_id::text
             and (e.before ->> 'driver_id') is distinct from (e.after ->> 'driver_id')),
         greatest(b.claimed_at, b.confirmed_at),
         now())
 where b.assigned_driver_id is not null
   and b.driver_assigned_at is null;

-- ---------------------------------------------------------------------------
-- 2. driver_assigned_at follows assigned_driver_id; nobody sets it by hand
-- ---------------------------------------------------------------------------
create or replace function public.stamp_driver_assigned()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or new.assigned_driver_id is distinct from old.assigned_driver_id then
    new.driver_assigned_at := case when new.assigned_driver_id is null then null else now() end;
  else
    new.driver_assigned_at := old.driver_assigned_at;
  end if;
  return new;
end;
$$;
revoke all on function public.stamp_driver_assigned() from public, anon, authenticated;

drop trigger if exists bookings_stamp_driver_assigned on public.bookings;
create trigger bookings_stamp_driver_assigned
  before insert or update on public.bookings
  for each row execute function public.stamp_driver_assigned();

-- ---------------------------------------------------------------------------
-- 3. Expected end of a trip: the actual pickup (started_at) or the pickup time, plus
--    - a ride: the drive time it was priced with (bookings.drive_minutes; else the saved road
--      route; else 240 minutes, src/lib/dispatch.ts UNKNOWN_DRIVE_MINUTES) + catalog stops (time
--      there + detour) + minutes at own stops: the driver app's "Arrives approx." (my_trips());
--    - a day tour (or anything else): the tour's length in the catalog, else 8 hours
--      (DEFAULT_TOUR_MINUTES).
--    Null without a pickup time. Used by tracking_window() and claim_overdue_trips() only.
-- ---------------------------------------------------------------------------
create or replace function public.trip_expected_end(b public.bookings)
returns timestamptz
language sql
stable
set search_path = public
as $$
  select coalesce(b.started_at, b.scheduled_at) + make_interval(mins => (
    case
      when b.service_type = 'transfer' then
        coalesce(
          b.drive_minutes::numeric,
          case when jsonb_typeof(b.origin_coords -> 'route' -> 'totalMinutes') = 'number'
               then greatest(0, (b.origin_coords -> 'route' ->> 'totalMinutes')::numeric) end,
          240)
        + coalesce((
            select sum(s.duration_min + s.detour_min)
              from jsonb_array_elements(case when jsonb_typeof(b.sightseeing_stops) = 'array' then b.sightseeing_stops else '[]'::jsonb end) e
              join public.sightseeing_stops s on s.id = e ->> 'id'
          ), 0)
        + coalesce((
            select sum(least(1440, greatest(0, (e ->> 'minutes')::numeric)))
              from jsonb_array_elements(case when jsonb_typeof(b.sightseeing_stops) = 'array' then b.sightseeing_stops else '[]'::jsonb end) e
             where jsonb_typeof(e) = 'object'
               and e -> 'custom' = 'true'::jsonb
               and jsonb_typeof(e -> 'minutes') = 'number'
          ), 0)
      else
        coalesce((select t.duration_hours * 60 from public.day_tours t where t.id = b.catalog_item_id), 480)
    end)::int);
$$;
revoke all on function public.trip_expected_end(public.bookings) from public, anon, authenticated;
grant execute on function public.trip_expected_end(public.bookings) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Tracking window (from 0029): approved drivers only; "in progress" only until the expected
--    arrival + 4 hours; then "on my way", then the pickup nearest to now.
-- ---------------------------------------------------------------------------
create or replace function public.tracking_window()
returns table (booking_id uuid, booking_ref text, scheduled_at timestamptz, status text)
language sql
stable
security definer
set search_path = public
as $$
  select b.id, b.booking_ref, b.scheduled_at, b.status
    from public.bookings b
   where b.assigned_driver_id = auth.uid()
     and exists (select 1 from public.drivers d where d.id = auth.uid() and d.kyc_status = 'approved')
     and (
       (b.status = 'in_progress'
        and now() <= public.trip_expected_end(b) + interval '4 hours')
       or (b.status = 'confirmed'
           and (b.scheduled_at <= now() + interval '3 hours' or b.en_route_at is not null)
           and b.scheduled_at >= now() - interval '12 hours')
     )
   order by (b.status = 'in_progress') desc,
            (b.en_route_at is not null) desc,
            abs(extract(epoch from (b.scheduled_at - now())))
   limit 1;
$$;
revoke all on function public.tracking_window() from public, anon;
grant execute on function public.tracking_window() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Stale trips (server only, /api/cron/eta every 5 minutes): erase the last position still
--    attached to a trip past its window, and claim each such trip once for the team alert.
--    Only trips whose window closed in the last 2 days are alerted (older ones are cleaned up
--    quietly, so the first run doesn't send a pile of alerts about old test trips).
-- ---------------------------------------------------------------------------
create or replace function public.claim_overdue_trips()
returns table (
  id uuid, booking_ref text, service_type text, origin text, destination text,
  scheduled_at timestamptz, started_at timestamptz, expected_end timestamptz,
  trip_id uuid, assigned_driver_id uuid
)
language plpgsql
set search_path = public
as $$
begin
  delete from public.driver_locations l
   using public.bookings b
   where l.booking_id = b.id
     and b.status = 'in_progress'
     and now() > public.trip_expected_end(b) + interval '4 hours';
  return query
    update public.bookings b
       set overdue_alert_at = now()
     where b.status = 'in_progress'
       and b.overdue_alert_at is null
       and now() > public.trip_expected_end(b) + interval '4 hours'
       and now() < public.trip_expected_end(b) + interval '4 hours' + interval '2 days'
    returning b.id, b.booking_ref, b.service_type, b.origin, b.destination,
              b.scheduled_at, b.started_at, public.trip_expected_end(b),
              b.trip_id, b.assigned_driver_id;
end;
$$;
revoke all on function public.claim_overdue_trips() from public, anon, authenticated;
grant execute on function public.claim_overdue_trips() to service_role;

-- ---------------------------------------------------------------------------
-- 6. The driver's trips (from 0057): a driver who isn't approved (suspended, rejected, pending)
--    keeps only completed and cancelled trips.
-- ---------------------------------------------------------------------------
create or replace function public.my_trips()
returns table (
  id uuid, booking_ref text, trip_id uuid, service_type text, catalog_item_id text,
  origin text, destination text, origin_coords jsonb, destination_coords jsonb,
  sightseeing_stops jsonb, vehicle_class text, scheduled_at timestamptz, passenger_count int,
  flight_or_hotel_notes text, preferences jsonb, driver_notes text, status text,
  driver_payout numeric, payment_mode text, cash_fee numeric, assigned_vehicle_id uuid,
  claimed_at timestamptz, created_at timestamptz,
  cash_to_collect numeric, driver_settled_at timestamptz, completed_at timestamptz,
  en_route_at timestamptz,
  passenger_name text, luggage_count smallint, arrive_at timestamptz,
  carry_on_count smallint,
  sign_text text,
  pickup_place text
)
language sql
stable
security definer
set search_path = public
as $$
  select b.id, b.booking_ref, b.trip_id, b.service_type, b.catalog_item_id,
         b.origin, b.destination, b.origin_coords, b.destination_coords,
         public.stops_for_driver(b.sightseeing_stops), b.vehicle_class, b.scheduled_at, b.passenger_count,
         b.flight_or_hotel_notes, b.preferences, b.driver_notes, b.status,
         b.driver_payout, b.payment_mode, b.cash_fee, b.assigned_vehicle_id,
         b.claimed_at, b.created_at,
         case when b.payment_mode = 'cash_driver' then b.total_price + coalesce(b.cash_fee, 0) - coalesce(b.amount_paid, 0) end,
         b.driver_settled_at, b.completed_at, b.en_route_at,
         public.passenger_short_name(t.guest_name),
         b.luggage_count,
         case
           when b.service_type = 'transfer' and b.drive_minutes is not null and b.scheduled_at is not null then
             coalesce(b.started_at, b.scheduled_at) + make_interval(mins => (b.drive_minutes + coalesce((
               select sum(s.duration_min + s.detour_min)
                 from jsonb_array_elements(case when jsonb_typeof(b.sightseeing_stops) = 'array' then b.sightseeing_stops else '[]'::jsonb end) e
                 join public.sightseeing_stops s on s.id = e ->> 'id'
             ), 0) + coalesce((
               select sum(least(1440, greatest(0, (e ->> 'minutes')::numeric)))
                 from jsonb_array_elements(case when jsonb_typeof(b.sightseeing_stops) = 'array' then b.sightseeing_stops else '[]'::jsonb end) e
                where jsonb_typeof(e) = 'object'
                  and e -> 'custom' = 'true'::jsonb
                  and jsonb_typeof(e -> 'minutes') = 'number'
             ), 0))::int)
         end,
         b.carry_on_count,
         public.pickup_sign(b.sign_text, b.sign_hide_name, t.guest_name),
         b.pickup_place
    from public.bookings b
    left join public.trips t on t.id = b.trip_id
   where b.assigned_driver_id = auth.uid()
     and (b.status in ('completed', 'cancelled')
          or exists (select 1 from public.drivers d where d.id = auth.uid() and d.kyc_status = 'approved'))
   order by b.scheduled_at;
$$;
revoke all on function public.my_trips() from public, anon;
grant execute on function public.my_trips() to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Trip chat: the driver branch needs an approved driver, and reads only messages sent since
--    their assignment. Travellers (own account) and admins read as before.
-- ---------------------------------------------------------------------------
create or replace function public.is_trip_participant(b_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin() or exists (
    select 1 from public.bookings b
    where b.id = b_id
      and (b.client_id = auth.uid()
           or (b.assigned_driver_id = auth.uid()
               and exists (select 1 from public.drivers d where d.id = auth.uid() and d.kyc_status = 'approved')))
  );
$$;

create or replace function public.can_read_trip_chat(b_id uuid, p_sent_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin() or exists (
    select 1 from public.bookings b
    where b.id = b_id
      and (b.client_id = auth.uid()
           or (b.assigned_driver_id = auth.uid()
               and p_sent_at >= b.driver_assigned_at
               and exists (select 1 from public.drivers d where d.id = auth.uid() and d.kyc_status = 'approved')))
  );
$$;
revoke all on function public.can_read_trip_chat(uuid, timestamptz) from public, anon;
grant execute on function public.can_read_trip_chat(uuid, timestamptz) to authenticated;

drop policy if exists trip_chats_select on public.trip_chats;
create policy trip_chats_select on public.trip_chats
  for select to authenticated using (public.can_read_trip_chat(booking_id, sent_at));

-- Unread badges in the driver app (from 0034): only what the driver can read.
create or replace function public.my_chat_unread()
returns table (booking_id uuid, unread int)
language sql
stable
security definer
set search_path = public
as $$
  select c.booking_id, count(*)::int
    from public.trip_chats c
    join public.bookings b on b.id = c.booking_id
    left join public.chat_reads r on r.booking_id = c.booking_id and r.party = 'driver'
   where b.assigned_driver_id = auth.uid()
     and c.sender_role <> 'driver'
     and c.sent_at >= b.driver_assigned_at
     and exists (select 1 from public.drivers d where d.id = auth.uid() and d.kyc_status = 'approved')
     and (r.last_read_at is null or c.sent_at > r.last_read_at)
   group by c.booking_id;
$$;
revoke all on function public.my_chat_unread() from public, anon;
grant execute on function public.my_chat_unread() to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Two new team alerts: "driver_paused" (a driver with upcoming trips was suspended or
--    rejected: reassign them) and "trip_overdue" (a trip still "in progress" 4 hours after its
--    expected arrival). Same pattern as 0064.
-- ---------------------------------------------------------------------------
alter table public.team_alerts drop constraint if exists team_alerts_kind_check;
alter table public.team_alerts add constraint team_alerts_kind_check
  check (kind in ('late_driver', 'no_location', 'no_driver', 'tonight', 'driver_removed', 'low_rating', 'new_request', 'driver_lead', 'payment_problem', 'driver_paused', 'trip_overdue', 'test'));
alter table public.admin_alert_prefs drop constraint if exists admin_alert_prefs_muted_kinds_check;
alter table public.admin_alert_prefs add constraint admin_alert_prefs_muted_kinds_check
  check (muted_kinds <@ array['late_driver', 'no_location', 'no_driver', 'tonight', 'driver_removed', 'low_rating', 'new_request', 'driver_lead', 'payment_problem', 'driver_paused', 'trip_overdue']::text[]);
