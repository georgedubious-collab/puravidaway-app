-- Busy-day pricing (Jorge, 2026-12-30: "can we use some sort of system where the prices go
-- higher or lower based off demand instead of just doing it by periods"; option 1 now, full
-- dynamic pricing later once there is data). docs/PRICING.md §4.6, docs/PROJECT.md §6.2.
--
-- 1. Settings, next to the other pricing settings and edited at /admin/pricing:
--      pricing_settings.demand_enabled          on / off. OFF by default: nothing changes
--                                               until Jorge switches it on;
--      pricing_settings.demand_daily_capacity   rides per day the team can handle (10);
--      pricing_settings.demand_step1_fill_pct   from this % full …            (70)
--      pricing_settings.demand_step1_bps        … a date costs this much more (1000 = +10%)
--      pricing_settings.demand_step2_fill_pct   from this % full …            (90)
--      pricing_settings.demand_step2_bps        … this much more              (2000 = +20%)
--      pricing_settings.demand_quiet_fill_pct   below this % full …           (0 = off)
--      pricing_settings.demand_quiet_bps        … a date costs this much less (0 = off)
--    The database refuses a surcharge above +30% and a discount above 15%.
--    pricing_settings stays public read / admin write (migration 0012): the new columns are
--    covered by the table's existing policies.
--
-- 2. busy_day_counts(from, to): rides per Costa Rica calendar day. Runs with the CALLER's
--    rights (no security definer), so row level security decides what is counted: a visitor
--    gets nothing, a traveller or driver only their own bookings, the team and the server
--    everything. The website's server turns the counts into multipliers
--    (src/lib/demandPricing.ts); the counts themselves are never sent to a browser or an app.
--
-- 3. quote_search_counts: for the later "full dynamic pricing" step, how many price quotes
--    were asked per day, town pair and travel date. Numbers only: no person, no IP, no place
--    name. Admins read; only the server writes (log_quote_search, caller's rights).
--
-- 4. Price level of 2026-12-30, so a database built from the migrations (tests, rebuilds)
--    matches the live one, where Jorge made these changes by hand at /admin/pricing:
--    minimum fare $60, no high-season or peak surcharge, La Fortuna <-> Monteverde pinned.
--    Each statement only touches a value that is still the old seeded one, so on the live
--    database (already changed) it does nothing.
--
-- Run after 0073. Safe to run once, in order (and harmless if run twice).

-- 1. Settings -----------------------------------------------------------------------------
alter table public.pricing_settings
  add column if not exists demand_enabled boolean not null default false,
  add column if not exists demand_daily_capacity integer not null default 10
    check (demand_daily_capacity between 0 and 1000),
  add column if not exists demand_step1_fill_pct integer not null default 70
    check (demand_step1_fill_pct between 1 and 200),
  add column if not exists demand_step1_bps integer not null default 1000
    check (demand_step1_bps between 0 and 3000),
  add column if not exists demand_step2_fill_pct integer not null default 90
    check (demand_step2_fill_pct between 1 and 200),
  add column if not exists demand_step2_bps integer not null default 2000
    check (demand_step2_bps between 0 and 3000),
  add column if not exists demand_quiet_fill_pct integer not null default 0
    check (demand_quiet_fill_pct between 0 and 100),
  add column if not exists demand_quiet_bps integer not null default 0
    check (demand_quiet_bps between 0 and 1500);

-- Step 2 is the higher step, and a "quiet" day is never also a busy one.
alter table public.pricing_settings drop constraint if exists pricing_settings_demand_steps_in_order;
alter table public.pricing_settings add constraint pricing_settings_demand_steps_in_order
  check (demand_step2_fill_pct >= demand_step1_fill_pct
     and demand_step2_bps >= demand_step1_bps
     and demand_quiet_fill_pct <= demand_step1_fill_pct);

comment on column public.pricing_settings.demand_enabled is
  'Busy-day pricing on / off. Off: every date costs the same.';
comment on column public.pricing_settings.demand_daily_capacity is
  'Rides per day the team can handle. A day''s fill level = rides booked for that Costa Rica day / this number. 0 = no busy-day pricing.';
comment on column public.pricing_settings.demand_step1_fill_pct is
  'Step 1: from this percentage full, a date costs demand_step1_bps more.';
comment on column public.pricing_settings.demand_step1_bps is
  'Step 1 surcharge in basis points (1000 = +10%). At most 3000.';
comment on column public.pricing_settings.demand_step2_fill_pct is
  'Step 2: from this percentage full, a date costs demand_step2_bps more.';
comment on column public.pricing_settings.demand_step2_bps is
  'Step 2 surcharge in basis points (2000 = +20%). At most 3000 (+30%).';
comment on column public.pricing_settings.demand_quiet_fill_pct is
  'Quiet-day discount: below this percentage full, a date costs demand_quiet_bps less. 0 = off.';
comment on column public.pricing_settings.demand_quiet_bps is
  'Quiet-day discount in basis points (1000 = -10%). At most 1500. 0 = off.';

-- 2. Rides per Costa Rica day ----------------------------------------------------------------
-- Counted: a ride or tour the team has accepted or that is paid, i.e. status pending_bids
-- (posted, waiting for a driver), confirmed, in_progress or completed, and pending_payment
-- once something has been paid (card charged, waiting for the team). Not counted: cancelled,
-- unpaid requests, and test bookings (a payment row with provider = 'test').
create or replace function public.busy_day_counts(p_from date, p_to date)
returns table (day date, rides integer)
language sql
stable
set search_path = public
as $$
  select (b.scheduled_at at time zone 'America/Costa_Rica')::date as day, count(*)::integer as rides
    from public.bookings b
   where b.scheduled_at is not null
     and b.scheduled_at >= (p_from::timestamp at time zone 'America/Costa_Rica')
     and b.scheduled_at <  ((p_to + 1)::timestamp at time zone 'America/Costa_Rica')
     and (b.status in ('pending_bids', 'confirmed', 'in_progress', 'completed')
          or (b.status = 'pending_payment' and coalesce(b.amount_paid, 0) > 0))
     and not exists (select 1 from public.payments p where p.booking_id = b.id and p.provider = 'test')
   group by 1
   order by 1;
$$;

comment on function public.busy_day_counts(date, date) is
  'Booked rides per Costa Rica calendar day (busy-day pricing). Caller''s rights: RLS on bookings decides what is counted. Counts stay on the server; only multipliers are published.';

revoke all on function public.busy_day_counts(date, date) from public, anon;
grant execute on function public.busy_day_counts(date, date) to authenticated, service_role;

-- 3. Quote counts, for later -------------------------------------------------------------------
create table if not exists public.quote_search_counts (
  searched_on     date not null,
  origin_hub      text not null check (char_length(origin_hub) between 1 and 40),
  destination_hub text not null check (char_length(destination_hub) between 1 and 40),
  travel_date     date not null,
  searches        integer not null default 1 check (searches >= 1),
  primary key (searched_on, origin_hub, destination_hub, travel_date)
);

comment on table public.quote_search_counts is
  'How many price quotes were asked per day (Costa Rica), town pair and travel date. Counts only: no person, no IP, no place name. For demand-based pricing later (docs/PRICING.md §4.6).';

alter table public.quote_search_counts enable row level security;

drop policy if exists quote_search_counts_admin_read on public.quote_search_counts;
create policy quote_search_counts_admin_read on public.quote_search_counts
  for select to authenticated using (public.is_admin());
-- No insert / update / delete policy: only the server (service role) writes.

revoke all on public.quote_search_counts from anon;
grant select on public.quote_search_counts to authenticated;
grant select, insert, update, delete on public.quote_search_counts to service_role;

-- One more quote for a town pair and travel date. Caller's rights: with no write policy on the
-- table, only the server's service role can count; anyone else is refused by RLS.
create or replace function public.log_quote_search(p_origin text, p_destination text, p_travel_date date)
returns void
language sql
set search_path = public
as $$
  insert into public.quote_search_counts (searched_on, origin_hub, destination_hub, travel_date)
  values ((now() at time zone 'America/Costa_Rica')::date, p_origin, p_destination, p_travel_date)
  on conflict (searched_on, origin_hub, destination_hub, travel_date)
  do update set searches = public.quote_search_counts.searches + 1;
$$;

revoke all on function public.log_quote_search(text, text, date) from public, anon, authenticated;
grant execute on function public.log_quote_search(text, text, date) to service_role;

-- 4. Price level of 2026-12-30 (already live; see the header) -----------------------------------
-- Minimum fare $60 (was $120): only if it is still the value migration 0016 set.
update public.pricing_settings set ride_minimum_fare = 60 where ride_minimum_fare = 120;

-- No season surcharge: only where the multiplier is still the seeded one.
update public.seasons set multiplier = 1.00 where id = 'high' and multiplier = 1.15;
update public.seasons set multiplier = 1.00 where id = 'peak' and multiplier = 1.25;

-- La Fortuna (Arenal) <-> Monteverde pinned, both ways. Skipped for a class that already has
-- a pinned price on this pair in either direction (the live database), and for a class that
-- no longer exists.
insert into public.pinned_route_prices (origin_hub, destination_hub, vehicle_class_id, price, both_ways)
select 'Arenal', 'Monteverde', p.class_id, p.price, true
  from (values ('economy', 187), ('sedan', 192), ('suv', 230), ('4x4', 250), ('van', 259)) as p(class_id, price)
 where exists (select 1 from public.vehicle_classes v where v.id = p.class_id)
   and not exists (
     select 1 from public.pinned_route_prices x
      where x.vehicle_class_id = p.class_id
        and ((x.origin_hub = 'Arenal' and x.destination_hub = 'Monteverde')
          or (x.origin_hub = 'Monteverde' and x.destination_hub = 'Arenal')))
on conflict (origin_hub, destination_hub, vehicle_class_id) do nothing;
