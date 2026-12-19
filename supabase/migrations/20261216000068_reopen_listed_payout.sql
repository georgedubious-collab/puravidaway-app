-- A job reopened after its driver is removed goes back to the payout it was listed at
-- (launch test sweep, 2026-12-16).
--
-- Accepting an offer writes the offer into bookings.driver_payout (and the rest into
-- platform_fee) and stamps claimed_at. When the team then removed that driver, the booking went
-- back on the job board still carrying the removed driver's own amount and claimed_at: other
-- drivers were shown that amount as the suggested payout, and the trip edit treated the booking
-- as having an accepted offer.
--
-- Now accept_offer() keeps the payout the job was listed at (listed_payout, the first time an
-- offer is accepted), and reopening the booking (driver removed, back to pending_bids) restores
-- it, with platform_fee = total_price - listed_payout and claimed_at cleared. Bookings accepted
-- before this change have no listed_payout and keep today's behaviour.
-- Safe to run once: one new column, one replaced function, one new trigger.

alter table public.bookings add column if not exists listed_payout numeric(10,2);
comment on column public.bookings.listed_payout is
  'The driver payout the job was listed at before an offer was accepted (migration 0068); restored when the job reopens.';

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
  end if;
  return new;
end;
$$;

drop trigger if exists bookings_restore_listed_payout on public.bookings;
create trigger bookings_restore_listed_payout
  before update of assigned_driver_id, status on public.bookings
  for each row execute function public.restore_listed_payout();
