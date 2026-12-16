-- 0065 — Two gaps found in the pre-launch review (2026-12-15).
--
-- 1. Contact details in what travellers see. A driver could put a phone number in their car's
--    make and model, colour or plate ("Hiace WhatsApp 8888-7777"), or in their own name (the trip
--    page shows its first word), and the traveller saw it on their trip page straight away. Only
--    the bio was checked. Now the same no_contact_details() rule (migration 0009) refuses those
--    fields when a driver (or anyone but the team) writes them. The server and the team are not
--    limited. The website and the driver app also check first and explain it in the driver's
--    language (src/app/driver/actions.ts).
--
-- 2. The ICT permit badge. Travellers saw "ICT permit" as soon as a driver typed anything in
--    ict_permit_number. The badge is a legal claim (PROJECT.md §10: per-driver badge), so it now
--    shows only once the team has checked it: drivers.ict_verified is set by the team's review
--    (approving the driver, or "checked" on their changes, with a permit number on file) and goes
--    back to false whenever the driver changes the number. A driver can never set it.
--
-- No existing data is touched except the backfill below (approved, reviewed drivers with a permit
-- keep their badge; on 2026-12-15 there were none). Run after 0064. Safe to run once, in order.

-- 1. Contact details ---------------------------------------------------------------------------
create or replace function public.guard_vehicle_contact()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() and not (
       public.no_contact_details(new.make_model)
       and public.no_contact_details(new.color)
       and public.no_contact_details(new.plate)
     ) then
    raise exception 'Please keep phone numbers, emails and links out of the vehicle details';
  end if;
  return new;
end;
$$;

drop trigger if exists driver_vehicles_guard_contact on public.driver_vehicles;
create trigger driver_vehicles_guard_contact
  before insert or update on public.driver_vehicles
  for each row execute function public.guard_vehicle_contact();

create or replace function public.guard_profile_name_contact()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin()
     and (tg_op = 'INSERT' or new.full_name is distinct from old.full_name)
     and not public.no_contact_details(new.full_name) then
    raise exception 'Please keep phone numbers, emails and links out of your name';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_name_contact on public.profiles;
create trigger profiles_guard_name_contact
  before insert or update on public.profiles
  for each row execute function public.guard_profile_name_contact();

-- 2. ICT badge ---------------------------------------------------------------------------------
alter table public.drivers add column if not exists ict_verified boolean not null default false;
comment on column public.drivers.ict_verified is
  'The team checked the ICT permit number (set by the review, cleared when the driver changes it). Travellers see the ICT badge only when true.';

create or replace function public.guard_driver_ict()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    -- A driver (or anyone but the team) never sets it; changing the number clears it.
    if tg_op = 'INSERT' then
      new.ict_verified := false;
    else
      new.ict_verified := old.ict_verified;
      if new.ict_permit_number is distinct from old.ict_permit_number then
        new.ict_verified := false;
      end if;
    end if;
  elsif tg_op = 'UPDATE'
     and ((old.needs_review and not new.needs_review) or new.kyc_status is distinct from old.kyc_status) then
    -- The team's review (approve / reject / suspend, or "checked" on the driver's changes).
    new.ict_verified := new.kyc_status = 'approved' and nullif(btrim(coalesce(new.ict_permit_number, '')), '') is not null;
  end if;
  return new;
end;
$$;

drop trigger if exists drivers_guard_ict on public.drivers;
create trigger drivers_guard_ict
  before insert or update on public.drivers
  for each row execute function public.guard_driver_ict();

update public.drivers
   set ict_verified = true
 where kyc_status = 'approved'
   and not needs_review
   and nullif(btrim(coalesce(ict_permit_number, '')), '') is not null;
