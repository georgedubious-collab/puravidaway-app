-- Driver sign-up requests and invitations (Jorge, 2026-12-01).
--
-- Drivers leave their details on the public page "Conduzca con nosotros" (/es/conduzca-con-nosotros,
-- /drive-with-us). The team sees them in /admin/drivers (Solicitudes) and presses "Invitar", which
-- emails the driver app's download links. An admin can also invite a driver who never filled the
-- form (source 'admin'). Code: src/lib/driverLeads.ts, src/app/drive-with-us/actions.ts,
-- src/app/admin/drivers/leadActions.ts.
--
-- "Signed up in the app" is not stored: the admin page matches the email against driver accounts.
-- One row per email (stored in lower case): sending the form again updates the same row.
-- Holds contact details, so only admins read it. The public form writes through the server
-- (service role). Run after 0062. Safe to run once, in order.

create table if not exists public.driver_leads (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  source        text not null default 'form' check (source in ('form', 'admin')),
  full_name     text not null check (char_length(full_name) between 1 and 100),
  email         text not null check (char_length(email) between 3 and 254 and email = lower(email)),
  phone         text check (char_length(phone) <= 40),
  home_area     text check (char_length(home_area) <= 40),
  vehicle       text check (vehicle in ('economy', 'sedan', 'suv', '4x4', 'van', 'van_4x4', 'none')),
  seats         smallint check (seats between 1 and 60),
  ict           text check (ict in ('yes', 'pending', 'no')),
  languages     text[] not null default '{}' check (cardinality(languages) <= 6),
  phone_os      text check (phone_os in ('ios', 'android')),
  lang          text not null default 'es' check (lang in ('es', 'en')),
  status        text not null default 'new' check (status in ('new', 'invited', 'dismissed')),
  invited_at    timestamptz,
  invite_count  integer not null default 0,
  invited_by    uuid references public.profiles (id) on delete set null,
  dismissed_at  timestamptz
);

create unique index if not exists driver_leads_email_key on public.driver_leads (email);
create index if not exists driver_leads_status_idx on public.driver_leads (status, created_at desc);

alter table public.driver_leads enable row level security;
revoke all on public.driver_leads from anon;
revoke all on public.driver_leads from authenticated;
grant select, insert, update on public.driver_leads to authenticated;
grant select, insert, update, delete on public.driver_leads to service_role;

drop policy if exists driver_leads_admin_read on public.driver_leads;
create policy driver_leads_admin_read on public.driver_leads
  for select to authenticated using (public.is_admin());
drop policy if exists driver_leads_admin_insert on public.driver_leads;
create policy driver_leads_admin_insert on public.driver_leads
  for insert to authenticated with check (public.is_admin());
drop policy if exists driver_leads_admin_update on public.driver_leads;
create policy driver_leads_admin_update on public.driver_leads
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

comment on table public.driver_leads is
  'Driver sign-up requests from the public page and admin invitations. Admins only.';

-- A new team alert, "Solicitud de conductor" (kind driver_lead), for each new request from the
-- public page. Both alert tables list the kinds they accept; add it to each.
alter table public.team_alerts drop constraint if exists team_alerts_kind_check;
alter table public.team_alerts add constraint team_alerts_kind_check
  check (kind in ('late_driver', 'no_location', 'no_driver', 'tonight', 'driver_removed', 'low_rating', 'new_request', 'driver_lead', 'test'));
alter table public.admin_alert_prefs drop constraint if exists admin_alert_prefs_muted_kinds_check;
alter table public.admin_alert_prefs add constraint admin_alert_prefs_muted_kinds_check
  check (muted_kinds <@ array['late_driver', 'no_location', 'no_driver', 'tonight', 'driver_removed', 'low_rating', 'new_request', 'driver_lead']::text[]);
