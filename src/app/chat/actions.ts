"use server";

import { after } from "next/server";
import { getCurrentProfile } from "@/lib/auth";
import { TRIP_TOKEN } from "@/lib/bookings";
import { RETIRED_EXPEDITIONS, WHATSAPP_NUMBER } from "@/lib/catalog";
import { chatClosesAt, notifyDriver, type ChatParty } from "@/lib/chatRules";
import {
  CHAT_RULES_VERSION,
  REPORT_REASON_LABELS,
  REPORTS_PER_DAY,
  SAFETY_MESSAGES,
  activeBlock,
  blockedNote,
  canBlock,
  cleanReport,
  sendRefusal,
} from "@/lib/chatSafety";
import { displayHidden, hiddenNotice, hideContactDetails } from "@/lib/contactFilter";
import { ADMIN_EMAIL, SITE_URL, sendEmail } from "@/lib/email";
import { parsePublicLang, type PublicLang } from "@/lib/publicLang";
import { sendPush, sendPushToEmail } from "@/lib/push";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { sendTeamAlert } from "@/lib/teamAlerts";
import { alertText } from "@/lib/teamAlertRules";
import { getTeamLang } from "@/lib/teamLangServer";
import { chatMessagePush } from "@/lib/travellerMessages";

/**
 * Trip chat: one thread per booking between the traveller and the assigned driver,
 * with our team able to read and step in (docs/PROJECT.md §4.2, §7.7).
 *
 * - Travellers prove who they are with their private trip link; drivers and admins
 *   with their sign-in. Everything is read and written by the server after that
 *   check: nobody can insert into trip_chats directly (migration 0034).
 * - "Hide and flag": phone numbers, emails, links and social handles from travellers
 *   and drivers are replaced with "[hidden]" before storing (src/lib/contactFilter.ts);
 *   the original goes to contact_flags (admins only) and the sender gets a notice.
 * - Open from the request (traveller ↔ team) and from the driver's assignment
 *   (traveller ↔ driver) until 48 hours after the trip ends; read-only after that.
 *   The team can always write.
 * - Each new message pushes the other side in their language. Travellers without
 *   the app get one email once messages stay unread for 10 minutes (src/lib/chatEmails.ts).
 * - Report and block (Google Play, 2026-12-29, migration 0073, src/lib/chatSafety.ts): the
 *   traveller and the driver can report the chat (our team is alerted, /admin/flagged) or block
 *   it (neither of them can write until an admin lifts it; our team always can). Before their
 *   first message they accept the chat rules: drivers once per account, travellers once per trip.
 */

/** Travellers prove who they are with the code in their private trip link. */
export type ChatViewer = { kind: "traveller"; token: string } | { kind: "staff" };
export type Party = ChatParty;

export interface ChatMessage {
  id: string;
  party: Party;
  name: string;
  text: string;
  at: string;
  mine: boolean;
}

export type ChatResult =
  | {
      ok: true;
      messages: ChatMessage[];
      /** False once the chat is read-only for this viewer (48 h after the trip, or cancelled). */
      open: boolean;
      /** Why it's read-only, in the viewer's language. */
      closedNote?: string;
      /** Set when contact details were hidden from the message just sent. */
      notice?: string;
      /** The team's WhatsApp / phone number (digits), for "Call our team". */
      support: string;
      /** A block is active: the traveller and the driver can't write (our team can). */
      blocked?: boolean;
      /** False until this traveller / driver accepted the chat rules (always true for the team). */
      rulesAccepted?: boolean;
      /** Whether "Block" is offered (travellers once a driver is assigned; drivers always). */
      canBlock?: boolean;
      /** Whether "Report" is offered (travellers and drivers). */
      canReport?: boolean;
      /** Team only: the active block, to lift it. */
      block?: { id: string; by: "client" | "driver"; at: string } | null;
    }
  | { ok: false; error: string; code?: "rules" | "blocked" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LEN = 2000;

interface Ctx {
  db: NonNullable<ReturnType<typeof createSupabaseAdminClient>>;
  party: Party;
  userId: string | null;
  /** The language this viewer reads in. */
  lang: PublicLang;
  booking: {
    id: string;
    trip_id: string | null;
    booking_ref: string;
    status: string;
    assigned_driver_id: string | null;
    service_type: string;
    catalog_item_id: string | null;
    scheduled_at: string | null;
    completed_at: string | null;
  };
  /** Server-only traveller details (never from the booking row, which the driver can read). */
  trip: { access_token: string; guest_name: string | null; guest_email: string | null; language?: string | null } | null;
  /**
   * Driver only: they read the chat from the moment they were assigned (bookings.driver_assigned_at,
   * migration 0072), never what the traveller and the team (or a previous driver) said before.
   */
  driverSince?: string | null;
  /** The active block (migration 0073), if any. */
  block: { id: string; blocked_by_role: "client" | "driver"; created_at: string } | null;
  /** Travellers and drivers: accepted the chat rules (the team needs not). */
  rulesAccepted: boolean;
}

/** The table isn't there yet (the minutes between a deploy and its migration): behave as before. */
function missingTable(e: { code?: string; message?: string } | null | undefined): boolean {
  return Boolean(e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|Could not find the table/i.test(e.message ?? "")));
}

type Db = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

/** The block that applies to this booking now (lifted ones and a previous driver's don't count). */
async function loadBlock(db: Db, bookingId: string, assignedDriverId: string | null): Promise<Ctx["block"]> {
  const { data, error } = await db
    .from("chat_blocks")
    .select("id, driver_id, blocked_by_role, created_at, lifted_at")
    .eq("booking_id", bookingId)
    .is("lifted_at", null);
  if (error) {
    if (!missingTable(error)) console.error("[chat] blocks", error.message);
    return null;
  }
  const k = activeBlock(data ?? [], assignedDriverId);
  return k ? { id: k.id as string, blocked_by_role: k.blocked_by_role as "client" | "driver", created_at: k.created_at as string } : null;
}

/** Drivers accept once per account, travellers once per trip (their private link). */
async function loadRulesAccepted(db: Db, party: Party, userId: string | null, tripId: string | null): Promise<boolean> {
  if (party === "admin") return true;
  let q = db.from("chat_rules_acceptances").select("id").eq("party", party).eq("version", CHAT_RULES_VERSION);
  if (party === "driver") q = q.eq("user_id", userId ?? "");
  else q = q.eq("trip_id", tripId ?? "");
  const { data, error } = await q.limit(1);
  if (error) {
    // Before migration 0073 there's nothing to accept yet.
    if (missingTable(error)) return true;
    console.error("[chat] rules", error.message);
    return false;
  }
  return (data?.length ?? 0) > 0;
}

const tr = (lang: PublicLang, en: string, es: string) => (lang === "es" ? es : en);

async function authorize(bookingId: string, viewer: ChatViewer, asked?: unknown): Promise<Ctx | string> {
  if (!UUID.test(bookingId)) return "Chat not found.";
  const db = createSupabaseAdminClient();
  if (!db) return "Chat isn't switched on yet.";
  const { data: booking } = await db
    .from("bookings")
    .select("id, trip_id, booking_ref, status, assigned_driver_id, service_type, catalog_item_id, scheduled_at, completed_at")
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking) return "Chat not found.";
  const { data: trip } = booking.trip_id
    ? await db.from("trips").select("access_token, guest_name, guest_email, language").eq("id", booking.trip_id).maybeSingle()
    : { data: null };

  if (viewer.kind === "traveller") {
    if (!TRIP_TOKEN.test(viewer.token) || !trip || trip.access_token !== viewer.token) return "Chat not found.";
    // The page or app says which language it is showing; otherwise the trip's.
    const lang = asked === "en" || asked === "es" ? asked : parsePublicLang(trip.language);
    const [block, rulesAccepted] = await Promise.all([
      loadBlock(db, booking.id, booking.assigned_driver_id),
      loadRulesAccepted(db, "client", null, booking.trip_id),
    ]);
    return { db, party: "client", userId: null, lang, booking, trip, block, rulesAccepted };
  }
  const me = await getCurrentProfile();
  if (!me) return "Please sign in again.";
  const lang = await getTeamLang();
  if (me.role === "admin") {
    const block = await loadBlock(db, booking.id, booking.assigned_driver_id);
    return { db, party: "admin", userId: me.id, lang, booking, trip, block, rulesAccepted: true };
  }
  if (me.role === "driver" && booking.assigned_driver_id === me.id) {
    const { data: d } = await db.from("drivers").select("kyc_status").eq("id", me.id).maybeSingle();
    if (d?.kyc_status !== "approved") return "Your driver account is paused. Please contact our team.";
    const stamp = await db.from("bookings").select("driver_assigned_at").eq("id", booking.id).maybeSingle();
    // The column arrives with migration 0072; in the minutes between a deploy and the migration
    // the driver reads as before (undefined = no filter). Once it exists, a missing stamp shows nothing.
    const driverSince = stamp.error ? undefined : ((stamp.data?.driver_assigned_at as string | null | undefined) ?? null);
    // Remember the driver's language so chat pushes to them follow it.
    await db.from("profiles").update({ app_lang: lang }).eq("id", me.id).or(`app_lang.is.null,app_lang.neq.${lang}`);
    const [block, rulesAccepted] = await Promise.all([
      loadBlock(db, booking.id, booking.assigned_driver_id),
      loadRulesAccepted(db, "driver", me.id, null),
    ]);
    return { db, party: "driver", userId: me.id, lang, booking, trip, driverSince, block, rulesAccepted };
  }
  return "You don't have access to this chat.";
}

/** Whether this viewer may still write, and if not, why (in their language). */
async function writable(ctx: Ctx): Promise<{ open: boolean; note?: string }> {
  if (ctx.party === "admin") return { open: true };
  // Blocked: the traveller and the driver are sent to our team instead.
  if (ctx.block) return { open: false, note: blockedNote(ctx.lang, ctx.party) };
  const b = ctx.booking;
  if (b.status === "cancelled") {
    return { open: false, note: tr(ctx.lang, "This booking was cancelled. Contact our team if you need help.", "Esta reserva fue cancelada. Contacte a nuestro equipo si necesita ayuda.") };
  }
  // Multi-day trips were retired on 2026-11-11; a booking made before then keeps its length.
  const days =
    b.service_type === "expedition" ? (RETIRED_EXPEDITIONS.find((x) => x.id === b.catalog_item_id)?.days ?? 1) : undefined;
  const closes = chatClosesAt({ scheduledAt: b.scheduled_at, completedAt: b.completed_at, serviceType: b.service_type, expeditionDays: days });
  if (closes && Date.now() > closes.getTime()) {
    return {
      open: false,
      note: tr(ctx.lang, "This chat closed 48 hours after the trip. Need anything? Contact our team.", "Este chat se cerró 48 horas después del viaje. ¿Necesita algo? Contacte a nuestro equipo."),
    };
  }
  return { open: true };
}

async function load(ctx: Ctx): Promise<ChatMessage[]> {
  if (ctx.party === "driver" && ctx.driverSince === null) return [];
  let q = ctx.db.from("trip_chats").select("id, sender_id, sender_role, message, sent_at").eq("booking_id", ctx.booking.id);
  if (ctx.party === "driver" && ctx.driverSince) q = q.gte("sent_at", ctx.driverSince);
  const { data: rows } = await q.order("sent_at").limit(500);
  const senderIds = [...new Set((rows ?? []).map((r) => r.sender_id).filter((x): x is string => Boolean(x)))];
  const driverWord = tr(ctx.lang, "Driver", "Conductor");
  const names: Record<string, string> = {};
  if (senderIds.length) {
    const { data: profiles } = await ctx.db.from("profiles").select("id, full_name").in("id", senderIds);
    for (const p of profiles ?? []) names[p.id] = (p.full_name ?? "").split(" ")[0] || driverWord;
  }
  const clientName = (ctx.trip?.guest_name ?? "").split(" ")[0] || tr(ctx.lang, "Traveller", "Viajero");
  return (rows ?? []).map((r) => ({
    id: r.id,
    party: r.sender_role as Party,
    name:
      r.sender_role === "admin" ? tr(ctx.lang, "Our team", "Nuestro equipo") : r.sender_role === "client" ? clientName : (names[r.sender_id] ?? driverWord),
    text: displayHidden(r.message, ctx.lang),
    at: r.sent_at,
    mine: r.sender_role === ctx.party && (ctx.party === "client" || r.sender_id === ctx.userId),
  }));
}

async function markRead(ctx: Ctx) {
  await ctx.db
    .from("chat_reads")
    .upsert({ booking_id: ctx.booking.id, party: ctx.party, last_read_at: new Date().toISOString() }, { onConflict: "booking_id,party" });
}

/**
 * The chat for one booking. `lang` ("en" | "es") is the language the traveller's page
 * or app is showing; staff get their team language (cookie or x-team-lang header).
 */
export async function getChat(bookingId: string, viewer: ChatViewer, lang?: string): Promise<ChatResult> {
  try {
    const ctx = await authorize(bookingId, viewer, lang);
    if (typeof ctx === "string") return { ok: false, error: ctx };
    const [messages, w] = await Promise.all([load(ctx), writable(ctx)]);
    await markRead(ctx);
    return { ok: true, messages, open: w.open, closedNote: w.note, support: WHATSAPP_NUMBER, ...safetyFor(ctx) };
  } catch (e) {
    console.error("[chat] load", e);
    return { ok: false, error: "Couldn't load the chat. Please reload the page." };
  }
}

export async function sendChat(bookingId: string, viewer: ChatViewer, raw: string, lang?: string): Promise<ChatResult> {
  try {
    const ctx = await authorize(bookingId, viewer, lang);
    if (typeof ctx === "string") return { ok: false, error: ctx };
    const text = String(raw ?? "").trim();
    if (!text) return { ok: false, error: "Write a message first." };
    if (text.length > MAX_LEN) return { ok: false, error: `Messages can be up to ${MAX_LEN} characters.` };
    const refusal = sendRefusal({ party: ctx.party, blocked: Boolean(ctx.block), rulesAccepted: ctx.rulesAccepted });
    if (refusal === "blocked") return { ok: false, error: blockedNote(ctx.lang, ctx.party), code: "blocked" };
    const w = await writable(ctx);
    if (!w.open) return { ok: false, error: w.note ?? "This chat is closed." };
    if (refusal === "rules") return { ok: false, error: SAFETY_MESSAGES.rules, code: "rules" };

    // Hide and flag: the team may share contact details; travellers and drivers may not.
    const filtered = ctx.party === "admin" ? { text, kinds: [] } : hideContactDetails(text);
    const hidden = filtered.kinds.length > 0;

    // Flood guard (8 a minute per side), the database's own backstop filter, the message
    // and the admin-only original are one database step.
    let res = await ctx.db.rpc("post_chat_message", {
      p_booking: ctx.booking.id,
      p_sender: ctx.userId,
      p_role: ctx.party,
      p_message: filtered.text,
      p_original: hidden ? text : null,
      p_kinds: hidden ? filtered.kinds : null,
    });
    // Safety net for the minutes between a deploy and its database update (migration 0034).
    if (res.error?.code === "PGRST202") {
      res = await ctx.db.rpc("post_chat_message", { p_booking: ctx.booking.id, p_sender: ctx.userId, p_role: ctx.party, p_message: filtered.text });
    }
    if (res.error) {
      if (/Too many messages/.test(res.error.message)) return { ok: false, error: "You're sending messages very fast. Please wait a moment." };
      // Blocked a moment ago (the database's own check, migration 0073).
      if (/chat is blocked/.test(res.error.message)) return { ok: false, error: blockedNote(ctx.lang, ctx.party), code: "blocked" };
      throw res.error;
    }
    await markRead(ctx);
    // Push / email the others after the response is sent, so sending feels instant.
    after(() => notifyOthers(ctx, filtered.text, hidden));
    return {
      ok: true,
      messages: await load(ctx),
      open: true,
      notice: hidden ? hiddenNotice(ctx.lang) : undefined,
      support: WHATSAPP_NUMBER,
      ...safetyFor(ctx),
    };
  } catch (e) {
    console.error("[chat] send", e);
    return { ok: false, error: "Couldn't send. Please try again." };
  }
}

/**
 * Tell the other side. Travellers: a push to the customer app in the trip's language
 * (the batched email for those without the app is sent by /api/cron/chat-unread).
 * Driver: a push in their language, and an email only if no push reached a phone.
 * Team: an email, at most one until someone reads the chat (claim_chat_email).
 */
async function notifyOthers(ctx: Ctx, text: string, hidden: boolean) {
  const b = ctx.booking;
  const snippet = (s: string, lang: PublicLang) => displayHidden(s.length > 140 ? `${s.slice(0, 140)}…` : s, lang);
  const senderName = async (lang: PublicLang) => {
    if (ctx.party === "admin") return tr(lang, "Our team", "Nuestro equipo");
    if (ctx.party === "client") return (ctx.trip?.guest_name ?? "").split(" ")[0] || tr(lang, "Your traveller", "Su cliente");
    const { data } = await ctx.db.from("profiles").select("full_name").eq("id", ctx.userId ?? "").maybeSingle();
    return (data?.full_name ?? "").split(" ")[0] || tr(lang, "Your driver", "Su conductor");
  };

  if (ctx.party !== "client" && ctx.trip?.guest_email) {
    const lang = parsePublicLang(ctx.trip.language);
    await sendPushToEmail(ctx.trip.guest_email, {
      ...chatMessagePush(lang, { from: await senderName(lang), snippet: snippet(text, lang) }),
      data: { screen: "chat", id: b.id },
    });
  }

  // A suspended or rejected driver gets nothing: they no longer see the trip (kyc_status).
  const { data: d } =
    ctx.party !== "driver" && b.assigned_driver_id
      ? await ctx.db.from("drivers").select("kyc_status").eq("id", b.assigned_driver_id).maybeSingle()
      : { data: null };
  if (b.assigned_driver_id && notifyDriver({ senderParty: ctx.party, assignedDriverId: b.assigned_driver_id, kycStatus: d?.kyc_status })) {
    const { data: p } = await ctx.db.from("profiles").select("email, full_name, app_lang").eq("id", b.assigned_driver_id).maybeSingle();
    // Drivers read Spanish unless they chose English in the app or the driver portal.
    const lang: PublicLang = p?.app_lang === "en" ? "en" : "es";
    const from = await senderName(lang);
    const pushed = await sendPush(
      [b.assigned_driver_id],
      { title: `${from} · ${b.booking_ref}`, body: snippet(text, lang), data: { screen: "trip", id: b.id, chat: "1" } },
      "driver",
    );
    if (pushed === 0 && p?.email) {
      const claim = await ctx.db.rpc("claim_chat_email", { p_booking: b.id, p_party: "driver" });
      if (!claim.error && claim.data === true) {
        const first = (p.full_name ?? "").split(" ")[0];
        await sendEmail({
          to: p.email,
          subject: tr(lang, `New message about trip ${b.booking_ref}`, `Nuevo mensaje sobre el viaje ${b.booking_ref}`),
          lines: [
            tr(lang, `Hi ${first || "there"},`, first ? `Hola ${first},` : "Hola,"),
            tr(lang, `You have a new message from ${from}:`, `Tiene un nuevo mensaje de ${from}:`),
            `“${snippet(text, lang)}”`,
            tr(lang, "Reply in the trip chat (please don't reply to this email).", "Responda en el chat del viaje (por favor no responda a este correo)."),
          ],
          button: { label: tr(lang, "Open the chat", "Abrir el chat"), url: `${SITE_URL}/driver/trips/${b.id}#chat-${b.id}` },
        });
      }
    }
  }

  if (ctx.party !== "admin" && ADMIN_EMAIL) {
    const claim = await ctx.db.rpc("claim_chat_email", { p_booking: b.id, p_party: "admin" });
    if (!claim.error && claim.data === true) {
      await sendEmail({
        to: ADMIN_EMAIL,
        lang: "es",
        subject: `Mensaje nuevo sobre el viaje ${b.booking_ref}`,
        lines: [
          "Mensaje nuevo en el chat.",
          `De ${ctx.party === "client" ? "el viajero" : "el conductor"}:`,
          `“${snippet(text, "es")}”`,
          hidden ? "Se ocultaron datos de contacto en este mensaje. El original está en Mensajes marcados del CRM." : "",
          "Responda en el chat del viaje (por favor no responda a este correo).",
        ].filter(Boolean),
        button: { label: "Abrir el chat", url: `${SITE_URL}/admin/bookings/${b.id}` },
      });
    }
  }
}

/** What the chat screens need for the "⋯" menu, the blocked banner and the rules card. */
function safetyFor(ctx: Ctx) {
  const staff = ctx.party === "admin";
  return {
    blocked: Boolean(ctx.block),
    rulesAccepted: ctx.rulesAccepted,
    canBlock: !ctx.block && canBlock(ctx.party, ctx.booking.assigned_driver_id),
    canReport: !staff,
    block: staff && ctx.block ? { id: ctx.block.id, by: ctx.block.blocked_by_role, at: ctx.block.created_at } : null,
  };
}

/** The chat as it stands now for this viewer, after one of the safety actions below. */
async function current(ctx: Ctx, notice?: string): Promise<ChatResult> {
  const [messages, w] = await Promise.all([load(ctx), writable(ctx)]);
  return { ok: true, messages, open: w.open, closedNote: w.note, notice, support: WHATSAPP_NUMBER, ...safetyFor(ctx) };
}

/**
 * "I agree" on the chat rules, before the first message. Drivers once per account (user_id),
 * travellers once per trip (trip_id: they use their private trip link, often without an account).
 */
export async function acceptChatRules(bookingId: string, viewer: ChatViewer, lang?: string): Promise<ChatResult> {
  try {
    const ctx = await authorize(bookingId, viewer, lang);
    if (typeof ctx === "string") return { ok: false, error: ctx };
    if (ctx.party !== "admin" && !ctx.rulesAccepted) {
      const row =
        ctx.party === "driver"
          ? { party: "driver", user_id: ctx.userId, version: CHAT_RULES_VERSION }
          : { party: "client", trip_id: ctx.booking.trip_id, version: CHAT_RULES_VERSION };
      const { error } = await ctx.db.from("chat_rules_acceptances").insert(row);
      // 23505: already accepted (another tab or phone); missing table: before migration 0073.
      if (error && error.code !== "23505" && !missingTable(error)) throw error;
      ctx.rulesAccepted = true;
    }
    return await current(ctx);
  } catch (e) {
    console.error("[chat] rules", e);
    return { ok: false, error: "Couldn't save. Please try again." };
  }
}

/** "Report": a reason from the fixed list and an optional note. Our team is alerted. */
export async function reportChat(bookingId: string, viewer: ChatViewer, reason: unknown, note: unknown, lang?: string): Promise<ChatResult> {
  try {
    const ctx = await authorize(bookingId, viewer, lang);
    if (typeof ctx === "string") return { ok: false, error: ctx };
    if (ctx.party === "admin") return { ok: false, error: "You don't have access to this chat." };
    const clean = cleanReport(reason, note);
    if ("error" in clean) return { ok: false, error: clean.error };
    let recent = ctx.db
      .from("chat_reports")
      .select("id", { count: "exact", head: true })
      .eq("booking_id", ctx.booking.id)
      .eq("reporter_role", ctx.party)
      .gte("created_at", new Date(Date.now() - 24 * 3600 * 1000).toISOString());
    if (ctx.userId) recent = recent.eq("reporter_id", ctx.userId);
    const { count } = await recent;
    if ((count ?? 0) >= REPORTS_PER_DAY) return { ok: false, error: SAFETY_MESSAGES.tooManyReports };
    const { data, error } = await ctx.db
      .from("chat_reports")
      .insert({
        booking_id: ctx.booking.id,
        reporter_role: ctx.party,
        reporter_id: ctx.userId,
        driver_id: ctx.booking.assigned_driver_id,
        reason: clean.reason,
        note: clean.note,
      })
      .select("id")
      .single();
    if (error) throw error;
    const party = ctx.party;
    after(() => alertTeamOfChat(ctx, { action: "report", id: data.id as string, by: party, reason: clean.reason, note: clean.note }));
    return await current(ctx, tr(ctx.lang, "Thank you. Our team will look at this chat.", "Gracias. Nuestro equipo revisará este chat."));
  } catch (e) {
    console.error("[chat] report", e);
    return { ok: false, error: "Couldn't send. Please try again." };
  }
}

/** "Block": neither the traveller nor the driver can write until an admin lifts it. */
export async function blockChat(bookingId: string, viewer: ChatViewer, lang?: string): Promise<ChatResult> {
  try {
    const ctx = await authorize(bookingId, viewer, lang);
    if (typeof ctx === "string") return { ok: false, error: ctx };
    if (ctx.party === "admin") return { ok: false, error: "You don't have access to this chat." };
    if (ctx.block) return await current(ctx);
    if (!canBlock(ctx.party, ctx.booking.assigned_driver_id)) return { ok: false, error: SAFETY_MESSAGES.noOtherSide };
    const { data, error } = await ctx.db
      .from("chat_blocks")
      .insert({ booking_id: ctx.booking.id, driver_id: ctx.booking.assigned_driver_id, blocked_by_role: ctx.party, blocked_by: ctx.userId })
      .select("id, blocked_by_role, created_at")
      .single();
    if (error && error.code !== "23505") throw error;
    ctx.block = data
      ? { id: data.id as string, blocked_by_role: data.blocked_by_role as "client" | "driver", created_at: data.created_at as string }
      : await loadBlock(ctx.db, ctx.booking.id, ctx.booking.assigned_driver_id);
    if (data) {
      const party = ctx.party;
      after(() => alertTeamOfChat(ctx, { action: "block", id: data.id as string, by: party }));
    }
    return await current(ctx);
  } catch (e) {
    console.error("[chat] block", e);
    return { ok: false, error: "Couldn't save. Please try again." };
  }
}

/**
 * One team alert per report or block (kind chat_report): push with the ref, who and the reason,
 * never the traveller's name or contact details or the note; the email adds the note.
 */
async function alertTeamOfChat(
  ctx: Ctx,
  e: { action: "report" | "block"; id: string; by: "client" | "driver"; reason?: keyof typeof REPORT_REASON_LABELS; note?: string | null },
) {
  try {
    const ref = ctx.booking.booking_ref;
    const reasonEs = e.reason ? REPORT_REASON_LABELS[e.reason].es : undefined;
    const push = alertText("chat_report", { ref, route: "", when: "", chat: { action: e.action, by: e.by, reason: reasonEs } });
    const who = e.by === "client" ? "El viajero" : "El conductor";
    await sendTeamAlert("chat_report", {
      dedupeKey: `${e.action}:${e.id}`,
      push: { ...push, url: "/admin/flagged" },
      email: ADMIN_EMAIL
        ? {
            to: ADMIN_EMAIL,
            lang: "es",
            subject: e.action === "report" ? `Chat reportado: ${ref}` : `Chat bloqueado: ${ref}`,
            lines: [
              e.action === "report"
                ? `${who} reportó el chat del viaje ${ref}. Motivo: ${reasonEs}.`
                : `${who} bloqueó el chat del viaje ${ref}. El viajero y el conductor ya no pueden escribirse; nuestro equipo sí.`,
              e.note ? `Nota: “${e.note}”` : "",
              e.action === "report"
                ? "Revise los últimos mensajes y márquelo como atendido en Mensajes marcados."
                : "Contacte a ambos y coordine el viaje. Puede desbloquearlo en Mensajes marcados o en la reserva.",
            ].filter(Boolean),
            button: { label: "Abrir Mensajes marcados", url: `${SITE_URL}/admin/flagged` },
          }
        : null,
    });
  } catch (err) {
    console.error("[chat] alert", err);
  }
}

