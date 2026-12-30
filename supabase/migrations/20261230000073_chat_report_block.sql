-- 0073 — Report and block in the trip chat (Google Play rule for 1:1 chat, Jorge 2026-12-29).
--
-- 1. chat_reports: a traveller or driver reports the chat (a reason from a fixed list and an
--    optional note of up to 500 characters). Admins read them on /admin/flagged ("Mensajes
--    marcados") and mark them handled. Written only by the server, after it has checked that
--    the person is a party to that booking (src/app/chat/actions.ts).
-- 2. chat_blocks: a traveller or driver blocks the chat. While a block is active (not lifted,
--    and its driver is still the booking's driver) neither of them can write; our team always
--    can. Admins lift it ("Desbloquear"). Written by the server; lifted by an admin.
-- 3. chat_rules_acceptances: who accepted the chat rules before their first message. Drivers
--    once per account; travellers once per trip (they use a private trip link, often without
--    an account). Server only; admins can read.
-- 4. post_chat_message() refuses a traveller's or driver's message while a block is active,
--    as a backstop behind the server's own check (nobody inserts into trip_chats directly,
--    migration 0034).
-- 5. A new team alert, "Chat reportado o bloqueado" (kind chat_report).
--
-- Safe to run once, in order (after 0072): new tables are "if not exists", policies are
-- dropped before they are created, the function is create-or-replace with the same signature.

-- 1 -----------------------------------------------------------------------------------------
create table if not exists public.chat_reports (
  id             uuid primary key default gen_random_uuid(),
  booking_id     uuid not null references public.bookings (id) on delete cascade,
  reporter_role  text not null check (reporter_role in ('client', 'driver')),
  -- The driver's account; null for a traveller (they use their private trip link).
  reporter_id    uuid references public.profiles (id) on delete set null,
  -- The booking's driver when the report was made (the other side for a traveller).
  driver_id      uuid references public.profiles (id) on delete set null,
  reason         text not null check (reason in ('harassment', 'threats', 'inappropriate', 'off_platform', 'other')),
  note           text check (note is null or char_length(note) <= 500),
  created_at     timestamptz not null default now(),
  handled_at     timestamptz,
  handled_by     uuid references public.profiles (id) on delete set null
);
create index if not exists chat_reports_open_idx on public.chat_reports (handled_at, created_at desc);
create index if not exists chat_reports_booking_idx on public.chat_reports (booking_id, created_at desc);
comment on table public.chat_reports is
  'Trip chat reports from travellers and drivers. Written by the server; admins read and mark them handled.';

alter table public.chat_reports enable row level security;
revoke all on public.chat_reports from anon, authenticated;
grant select, update on public.chat_reports to authenticated;
grant select, insert, update, delete on public.chat_reports to service_role;
drop policy if exists chat_reports_admin_read on public.chat_reports;
create policy chat_reports_admin_read on public.chat_reports
  for select to authenticated using (public.is_admin());
drop policy if exists chat_reports_admin_handle on public.chat_reports;
create policy chat_reports_admin_handle on public.chat_reports
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- 2 -----------------------------------------------------------------------------------------
create table if not exists public.chat_blocks (
  id               uuid primary key default gen_random_uuid(),
  booking_id       uuid not null references public.bookings (id) on delete cascade,
  -- The driver on the other side. A block only counts while this is still the booking's driver:
  -- a new driver starts with an open chat.
  driver_id        uuid references public.profiles (id) on delete set null,
  blocked_by_role  text not null check (blocked_by_role in ('client', 'driver')),
  blocked_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  lifted_at        timestamptz,
  lifted_by        uuid references public.profiles (id) on delete set null
);
-- One active block per booking and driver.
create unique index if not exists chat_blocks_active_idx on public.chat_blocks (booking_id, driver_id) where lifted_at is null;
create index if not exists chat_blocks_booking_idx on public.chat_blocks (booking_id, created_at desc);
comment on table public.chat_blocks is
  'Blocked trip chats (traveller and driver can no longer write; our team can). Written by the server; admins read and lift them.';

alter table public.chat_blocks enable row level security;
revoke all on public.chat_blocks from anon, authenticated;
grant select, update on public.chat_blocks to authenticated;
grant select, insert, update, delete on public.chat_blocks to service_role;
drop policy if exists chat_blocks_admin_read on public.chat_blocks;
create policy chat_blocks_admin_read on public.chat_blocks
  for select to authenticated using (public.is_admin());
drop policy if exists chat_blocks_admin_lift on public.chat_blocks;
create policy chat_blocks_admin_lift on public.chat_blocks
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- 3 -----------------------------------------------------------------------------------------
create table if not exists public.chat_rules_acceptances (
  id           uuid primary key default gen_random_uuid(),
  party        text not null check (party in ('client', 'driver')),
  user_id      uuid references public.profiles (id) on delete cascade,
  trip_id      uuid references public.trips (id) on delete cascade,
  -- Which wording was accepted (src/lib/chatSafety.ts CHAT_RULES_VERSION).
  version      text not null,
  accepted_at  timestamptz not null default now(),
  check ((party = 'driver' and user_id is not null) or (party = 'client' and trip_id is not null))
);
create unique index if not exists chat_rules_driver_idx on public.chat_rules_acceptances (user_id, version) where party = 'driver';
create unique index if not exists chat_rules_trip_idx on public.chat_rules_acceptances (trip_id, version) where party = 'client';
comment on table public.chat_rules_acceptances is
  'Chat rules accepted before the first message: drivers per account, travellers per trip. Server only; admins read.';

alter table public.chat_rules_acceptances enable row level security;
revoke all on public.chat_rules_acceptances from anon, authenticated;
grant select on public.chat_rules_acceptances to authenticated;
grant select, insert, update, delete on public.chat_rules_acceptances to service_role;
drop policy if exists chat_rules_admin_read on public.chat_rules_acceptances;
create policy chat_rules_admin_read on public.chat_rules_acceptances
  for select to authenticated using (public.is_admin());

-- 4 -----------------------------------------------------------------------------------------
-- Same as migration 0034, plus the block check for travellers and drivers.
create or replace function public.post_chat_message(
  p_booking uuid, p_sender uuid, p_role text, p_message text, p_original text, p_kinds text[]
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  new_id uuid;
  v_msg text := p_message;
begin
  if p_role in ('client', 'driver') and exists (
    select 1 from public.chat_blocks k
      join public.bookings b on b.id = k.booking_id
     where k.booking_id = p_booking and k.lifted_at is null and k.driver_id is not distinct from b.assigned_driver_id
  ) then
    raise exception 'This chat is blocked';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_booking::text || p_role));
  if (select count(*) from public.trip_chats
       where booking_id = p_booking and sender_role = p_role and sent_at > now() - interval '1 minute') >= 8 then
    raise exception 'Too many messages, please wait a moment';
  end if;
  if p_role in ('client', 'driver') then
    v_msg := public.hide_contact_details(p_message);
  end if;
  insert into public.trip_chats (booking_id, sender_id, sender_role, message, flagged)
  values (p_booking, p_sender, p_role, v_msg, p_original is not null or v_msg is distinct from p_message)
  returning id into new_id;
  if p_original is not null or v_msg is distinct from p_message then
    insert into public.contact_flags (booking_id, chat_id, source, sender_role, sender_id, original, shown, kinds)
    values (p_booking, new_id, 'chat', p_role, p_sender, coalesce(p_original, p_message), v_msg, coalesce(p_kinds, '{}'));
  end if;
  return new_id;
end;
$$;
revoke all on function public.post_chat_message(uuid, uuid, text, text, text, text[]) from public, anon, authenticated;
grant execute on function public.post_chat_message(uuid, uuid, text, text, text, text[]) to service_role;

-- 5 -----------------------------------------------------------------------------------------
alter table public.team_alerts drop constraint if exists team_alerts_kind_check;
alter table public.team_alerts add constraint team_alerts_kind_check
  check (kind in ('late_driver', 'no_location', 'no_driver', 'tonight', 'driver_removed', 'low_rating', 'new_request', 'driver_lead', 'payment_problem', 'driver_paused', 'trip_overdue', 'chat_report', 'test'));
alter table public.admin_alert_prefs drop constraint if exists admin_alert_prefs_muted_kinds_check;
alter table public.admin_alert_prefs add constraint admin_alert_prefs_muted_kinds_check
  check (muted_kinds <@ array['late_driver', 'no_location', 'no_driver', 'tonight', 'driver_removed', 'low_rating', 'new_request', 'driver_lead', 'payment_problem', 'driver_paused', 'trip_overdue', 'chat_report']::text[]);
