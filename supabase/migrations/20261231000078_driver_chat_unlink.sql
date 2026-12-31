-- A driver who deletes their account keeps their chat messages on the bookings (launch
-- rehearsal, 2026-12-31).
--
-- "Delete my account" in the driver app (POST /api/v1/driver/delete-account) keeps the driver's
-- chat messages on their past bookings and only clears the link to the account
-- (trip_chats.sender_id), like a traveller's deletion does. But the rule from migration 0009
-- allowed an empty sender only on a traveller's message, so that step was refused for every
-- driver who had ever written in a trip chat and the deletion failed.
--
-- Now a driver's message may also lose its sender. Nobody can post one that way: browsers and
-- apps cannot write this table at all (migration 0034), and the server always passes the
-- signed-in driver to post_chat_message(). A team message still always needs its sender.
--
-- Safe to run once, in order: every existing row already passes the stricter old rule.
alter table public.trip_chats drop constraint if exists trip_chats_sender_check;
alter table public.trip_chats add constraint trip_chats_sender_check
  check (sender_id is not null or sender_role in ('client', 'driver'));
