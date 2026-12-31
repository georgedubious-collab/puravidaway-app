"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { after } from "next/server";
import { localizeCatalog, placeNameFor } from "@/lib/catalogEs";
import { getCatalog } from "@/lib/catalogSource";
import { refreshDemand } from "@/lib/demandRefresh";
import { requireRole } from "@/lib/auth";
import { cashAllowed, itemPaymentMode, parsePaymentMode } from "@/lib/cart";
import { noticeRefuses, tooSoonMessage } from "@/lib/bookingNotice";
import { costaRicaTimestamp, formatScheduledAt, todayInCostaRica } from "@/lib/dates";
import { ADMIN_EMAIL, SITE_URL, sendEmail, type Email } from "@/lib/email";
import { adminBookingPath, sendTeamAlert } from "@/lib/teamAlerts";
import { alertText, isTonight } from "@/lib/teamAlertRules";
import { routeMinutes, stopTotalCents } from "@/lib/catalog";
import { customDetourMinutes, stopTimeText, storedCustomStops, type PricedCustomStop } from "@/lib/customStops";
import { resolveCustomStops, resolveTransfer } from "@/lib/googleMaps";
import { bookingPlaceCoords, bookingPlaceText, type RidePlace, type RideRoute } from "@/lib/places";
import { hasDriverPayout, splitPayout } from "@/lib/payout";
import { cashFeeCents, formatBpsPercent } from "@/lib/pricing";
import { PROMO_CHANGED_ERROR, discountedMoney, type PromoItemInput, type PromoLine } from "@/lib/promo";
import { checkPromo } from "@/lib/promoServer";
import type { CatalogData } from "@/lib/catalogModel";
import { travellerPhoneOk } from "@/lib/phone";
import { parsePublicLang, type PublicLang } from "@/lib/publicLang";
import {
  requestItemLine,
  requestPaymentLine,
  requestPromoLine,
  tripRequestEmail,
} from "@/lib/travellerMessages";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { UNPAID_AFTER_MINUTES, holdRequestNotices } from "@/lib/requestNotices";
import { requestOrigin } from "@/lib/requestOrigin";
import { STRIPE_ENABLED, startTripCheckout } from "@/lib/stripePayments";
import {
  MAX_TRIP_ITEMS,
  itemTime,
  optsOutOfSuggestions,
  parseSpec,
  priceItem,
  retiredItemError,
  type ItemSpec,
} from "@/lib/tripRequest";

export interface TripRequestInput {
  items: { id: string; date: string; totalCents: number; spec: unknown }[];
  /** "deposit_20" may still arrive from a page opened before it was retired; it is treated as full_100. */
  mode: "full_100" | "cash_driver" | "deposit_20";
  /** The cash booking fee the traveller was shown (basis points), checked against the live value. */
  cashFeeBps?: number;
  name: string;
  email: string;
  phone: string;
  notes: string;
  /** Hidden field real people leave empty (spam trap). */
  website: string;
  /**
   * "Don't send me suggestions after my trip" was ticked: the email goes on the promotional
   * unsubscribe list (email_optouts, source "booking"). Missing (older apps) = no change.
   */
  noSuggestions?: boolean;
  /**
   * Language the traveller is booking in: "es" from /es and the customer app in Spanish.
   * Saved with the trip; the confirmation email and everything sent later follow it.
   * Anything else (or nothing, e.g. an older app build) is English.
   */
  lang?: PublicLang;
  /**
   * Promo code typed by the traveller (docs/PRICING.md §9). Checked again here; older pages and
   * app builds don't send it and book exactly as before.
   */
  promoCode?: string;
  /** The discount the traveller was shown for that code (cents); a different one is refused so they can look again. */
  promoDiscountCents?: number;
}

export type TripRequestResult =
  /** tripToken: the code in the traveller's private trip-page link. */
  | {
      ok: true;
      refs: string[];
      tripToken: string | null;
      /** Booking ids, for a booking entered by the team. */
      ids?: string[];
      /** Stripe's payment page, when the traveller pays online and Stripe is set up: go there next. */
      checkoutUrl?: string;
    }
  | {
      ok: false;
      error: string;
      /** The promo code can't be used: the field shows the error and the code comes off. */
      promoInvalid?: boolean;
      /** The promo discount is now this (cents): the page shows it and asks again. */
      promoDiscountCents?: number;
    }
  /** Prices changed since the item was added: the cart shows the new totals and asks again. */
  | { ok: false; error: string; repriced: Record<string, number> };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Save the traveller's trip as bookings (one per item, sharing a trip_id),
 * re-priced on the server from the live catalog. Payment comes later; the team
 * confirms availability on WhatsApp.
 */
export async function submitTripRequest(input: TripRequestInput): Promise<TripRequestResult> {
  return saveTripRequest(input, null);
}

/**
 * The team enters a booking that came by WhatsApp or phone (/admin/bookings/new): the same
 * checks, pricing and rows as a website request, without the spam trap and request limit,
 * no "new request" email to the team, the traveller's email only if asked, and a
 * "created_by_team" entry in the booking's change history. Admins only.
 */
export async function submitTripRequestAsTeam(input: TripRequestInput, emailTraveller: boolean): Promise<TripRequestResult> {
  const me = await requireRole("admin", "/admin/bookings/new");
  return saveTripRequest({ ...input, website: "" }, { actorId: me.id, emailTraveller: emailTraveller === true });
}

interface TeamEntry {
  actorId: string;
  emailTraveller: boolean;
}

async function saveTripRequest(input: TripRequestInput, team: TeamEntry | null): Promise<TripRequestResult> {
  try {
    if (input.website) return { ok: true, refs: [], tripToken: null }; // bot: pretend it worked
    const name = String(input.name ?? "").trim();
    const email = String(input.email ?? "").trim().toLowerCase();
    const phone = String(input.phone ?? "").trim();
    const notes = String(input.notes ?? "").trim().slice(0, 1000);
    const lang = parsePublicLang(input.lang);
    if (!name || name.length > 80) return { ok: false, error: "Please add your full name." };
    if (!EMAIL.test(email) || email.length > 120) return { ok: false, error: "Please check your email address." };
    // Optional for travellers, and so is the country code (Jorge, 2026-12-31): email is their contact.
    if (!travellerPhoneOk(phone)) {
      return { ok: false, error: "Please add a mobile number with country code, e.g. +1 555 123 4567." };
    }
    if (input.mode !== "full_100" && input.mode !== "cash_driver" && input.mode !== "deposit_20") {
      return { ok: false, error: "Pick how you'd like to pay." };
    }
    const mode = parsePaymentMode(input.mode);
    const items = Array.isArray(input.items) ? input.items : [];
    if (items.length === 0) return { ok: false, error: "Your trip is empty." };
    if (items.length > MAX_TRIP_ITEMS) return { ok: false, error: `Up to ${MAX_TRIP_ITEMS} items per request, please.` };
    // Things an older page or app build may still send, refused before anything is looked up:
    // multi-day trips (retired 2026-11-11) and a traveller's own offer on a ride ("name your
    // price"; travellers book at the fixed price only since 2026-11-11).
    const retired = retiredItemError(items);
    if (retired) return { ok: false, error: retired };
    // At least MIN_NOTICE_HOURS before every pickup, in Costa Rica time (Jorge, 2026-12-19).
    // Travellers only: the team still enters short-notice rides by hand (/admin/bookings/new).
    if (!team && items.some((item) => pickupTooSoon(item, Date.now()))) return { ok: false, error: tooSoonMessage(lang) };

    const db = createSupabaseAdminClient();
    if (!db) return { ok: false, error: "Online requests aren't switched on yet. Please send your trip on WhatsApp." };

    const catalog = await getCatalog();
    const today = todayInCostaRica();
    const pricing = await priceTripItems(items, catalog, today);
    if (!pricing.ok) return { ok: false, error: pricing.error };
    const { priced, repriced } = pricing;
    if (Object.keys(repriced).length) {
      return { ok: false, error: "Some prices have changed since you added them. Please check the new totals and send again.", repriced };
    }
    // Cash booking fee: always the live value from the database, never the browser's.
    const feeBps = catalog.cashFeeBps;
    const paysCash = mode === "cash_driver" && priced.some((p) => cashAllowed(p.spec.kind));
    if (paysCash && input.cashFeeBps !== feeBps) {
      return {
        ok: false,
        error: `The cash booking fee is now ${formatBpsPercent(feeBps)}. Please reload the page to see your new total, then send again.`,
      };
    }
    const feeFor = (spec: ItemSpec, totalCents: number) =>
      itemPaymentMode(spec.kind, mode) === "cash_driver" ? cashFeeCents(totalCents, feeBps) : 0;

    const ip = await clientIp();
    // Promo code (src/lib/promo.ts): checked again with the real email, after the prices. Its
    // wrong guesses count towards the same per-network limit as the "Apply" button.
    const NO_PROMO: PromoLine = { discountCents: 0, driverCents: 0, platformCents: 0 };
    let promo: { code: string; codeId: string; lines: PromoLine[]; totalCents: number } | null = null;
    if (!team && typeof input.promoCode === "string" && input.promoCode.trim()) {
      const check = await checkPromo(db, { raw: input.promoCode, email, ip, today, items: priced.map(promoItem), catalog });
      if (!check.ok) return { ok: false, error: check.error, promoInvalid: true };
      if (typeof input.promoDiscountCents === "number" && input.promoDiscountCents !== check.result.totalDiscountCents) {
        return { ok: false, error: PROMO_CHANGED_ERROR, promoDiscountCents: check.result.totalDiscountCents };
      }
      promo = { code: check.code.code, codeId: check.code.id, lines: check.result.lines, totalCents: check.result.totalDiscountCents };
    }
    const lineFor = (i: number): PromoLine => promo?.lines[i] ?? NO_PROMO;
    // What the traveller pays for each item: the price minus its promo discount.
    const payCents = (i: number) => Math.max(0, priced[i].totalCents - lineFor(i).discountCents);

    // Abuse limit (every request emails the address given): 5 an hour per network, 3 per email.
    // (The team entering a booking by hand is not limited.)
    const allowed = team ? { data: true, error: null } : await db.rpc("allow_trip_request", { p_ip: ip, p_email: email });
    if (allowed.error) throw allowed.error;
    if (allowed.data !== true) {
      return { ok: false, error: "We've received several requests from you already. Please wait a little, or message us on WhatsApp." };
    }

    const tripId = randomUUID();
    const tripToken = randomBytes(32).toString("hex");
    const tripRow = { id: tripId, access_token: tripToken, guest_name: name, guest_email: email, guest_phone: phone || null };
    let trip = await db.from("trips").insert({ ...tripRow, language: lang });
    // Safety net for the minutes between a deploy and its database update (migration 0033):
    // a request is never lost because the language column isn't there yet.
    if (trip.error && /language/.test(trip.error.message ?? "")) trip = await db.from("trips").insert(tripRow);
    if (trip.error) {
      console.error("[trip request]", trip.error);
      return { ok: false, error: "We couldn't save your request. Please try again or send it on WhatsApp." };
    }
    // Driver payout: the platform keeps its commission on the price minus pass-through costs (ferries).
    // and company-paid costs (entrances, lunch, activities) come off before the driver's share.
    // A promo discount then comes off half from each side (driver's half rounded down to the cent).
    const moneyFor = (i: number) => {
      const p = priced[i];
      const payout = hasDriverPayout(p.spec.kind) ? splitPayout(p.totalCents, p.passThroughCents, catalog, p.companyCostCents) : null;
      return discountedMoney(p.totalCents, payout, lineFor(i));
    };
    const rows = priced.map(({ spec, date, totalCents: listCents, passThroughCents, companyCostCents, nightCents, ride, customStops }, i) => {
      const m = moneyFor(i);
      const totalCents = m.totalCents;
      return {
      trip_id: tripId,
      service_type: spec.kind,
      catalog_item_id: spec.kind === "day_tour" ? spec.tourId : null,
      origin: ride ? placeText(ride.origin) : null,
      destination: ride ? placeText(ride.destination) : null,
      // Map point + the road route the price was made from (a later price change never alters it).
      origin_coords: ride ? { ...placeCoords(ride.origin), route: ride.route } : null,
      destination_coords: ride ? placeCoords(ride.destination) : null,
      sightseeing_stops:
        spec.kind === "transfer"
          ? [
              ...spec.stopIds.map((id) => {
                const s = catalog.stops.find((x) => x.id === id);
                return { id, price: s ? stopTotalCents(s, spec.pax) / 100 : 0 };
              }),
              // The traveller's own stops, in their order: name, place, minutes there, the detour
              // the server worked out and the price before the season (src/lib/customStops.ts).
              ...storedCustomStops(customStops ?? [], catalog),
            ]
          : spec.kind === "day_tour" && spec.upgrade
            ? [{ id: "en_route_upgrade" }]
            : [],
      vehicle_class: spec.kind === "transfer" ? spec.vehicleId : null,
      lodging_tier: null,
      // Costa Rica time: the ride's pickup time, or the tour default until the team confirms.
      scheduled_at: costaRicaTimestamp(date, itemTime(spec)),
      passenger_count: spec.kind === "transfer" || spec.kind === "day_tour" ? spec.pax : null,
      flight_or_hotel_notes: spec.kind === "transfer" ? (spec.notes ?? null) : null,
      preferences: spec.kind === "transfer" && spec.prefs ? spec.prefs : {},
      driver_notes: spec.kind === "transfer" ? (spec.driverNotes ?? null) : null,
      // Bags, shown to the assigned driver: large suitcases (migration 0035) and carry-ons (0037).
      // Older app builds send one number: it is kept as the large suitcases, carry-ons unknown.
      luggage_count: spec.kind === "transfer" && spec.bags !== undefined ? spec.bags : null,
      carry_on_count: spec.kind === "transfer" && spec.carryOns !== undefined ? spec.carryOns : null,
      // Name sign (migration 0040): the traveller's own text, or "Don't show my name". Neither =
      // first name + last initial. Older app builds send neither.
      sign_text: spec.kind === "transfer" ? (spec.signText ?? null) : null,
      sign_hide_name: spec.kind === "transfer" && !spec.signText && spec.signHideName === true,
      // Day tours: the hotel or address to pick them up (migration 0045). Rides use origin.
      pickup_place: spec.kind === "day_tour" ? (spec.pickupPlace ?? null) : null,
      // Door-to-door drive time for the driver's arrival estimate: Google's road route for typed
      // places, else our per-corridor table between two towns. Never a straight-line guess.
      // The extra driving to the traveller's own stops is part of it; the time at stops is not.
      drive_minutes: spec.kind === "transfer" ? driveMinutes(ride?.route ?? null, spec, customDetourMinutes(customStops)) : null,
      // Always the fixed price. "bid" stays in the schema only for rides booked as a traveller's
      // offer before 2026-11-11 (still shown as such in admin).
      pricing_mode: "fixed",
      total_price: totalCents / 100,
      // Night-pickup premium inside total_price (migration 0041); 0 by day. The driver's payout
      // below is a share of total_price, so it rises with the premium.
      night_premium: nightCents / 100,
      driver_payout: m.payoutCents === null ? null : m.payoutCents / 100,
      platform_fee: m.feeCents === null ? null : m.feeCents / 100,
      company_costs: hasDriverPayout(spec.kind) ? Math.min(companyCostCents, listCents) / 100 : 0,
      // Ferry tickets inside the price, paid to the driver in full (migration 0052; for the money report).
      pass_through: passThroughCents / 100,
      // Promo code (migration 0052): total_price above is already after the discount.
      promo_code: lineFor(i).discountCents > 0 ? promo!.code : null,
      promo_discount: lineFor(i).discountCents / 100,
      currency: "USD",
      payment_mode: itemPaymentMode(spec.kind, mode),
      // The cash booking fee is charged on what the traveller pays (after the discount).
      cash_fee: feeFor(spec, totalCents) / 100,
      // The team confirms, then posts the ride to the drivers' job board from the booking page.
      status: "pending_payment",
      client_notes: notes || null,
      };
    });

    let saved = await db.from("bookings").insert(rows).select("id, booking_ref, status");
    // Safety net for the minutes between a deploy and its database update (migration 0037):
    // a request is never lost because the carry-on column isn't there yet.
    if (saved.error && /carry_on_count/.test(saved.error.message ?? "")) {
      saved = await db
        .from("bookings")
        .insert(rows.map((row) => ({ ...row, carry_on_count: undefined })))
        .select("id, booking_ref, status");
    }
    // Same safety net for the name-sign columns (migration 0040).
    if (saved.error && /sign_text|sign_hide_name/.test(saved.error.message ?? "") && !/name sign/.test(saved.error.message ?? "")) {
      saved = await db
        .from("bookings")
        .insert(rows.map((row) => ({ ...row, sign_text: undefined, sign_hide_name: undefined })))
        .select("id, booking_ref, status");
    }
    // And for the night-premium snapshot (migration 0041); the price itself is already in total_price.
    if (saved.error && /night_premium/.test(saved.error.message ?? "")) {
      saved = await db
        .from("bookings")
        .insert(rows.map((row) => ({ ...row, night_premium: undefined })))
        .select("id, booking_ref, status");
    }
    // And for the day-tour pickup place (migration 0045): the tour is saved without it.
    if (saved.error && /pickup_place/.test(saved.error.message ?? "") && !/pickup_place_shape/.test(saved.error.message ?? "")) {
      saved = await db
        .from("bookings")
        .insert(rows.map((row) => ({ ...row, pickup_place: undefined })))
        .select("id, booking_ref, status");
    }
    // And for the promo / ferry columns (migration 0052). Without the migration no code can be
    // checked (the table isn't there), so nothing is discounted on this path.
    if (saved.error && !promo && /pass_through|promo_code|promo_discount/.test(saved.error.message ?? "")) {
      saved = await db
        .from("bookings")
        .insert(rows.map((row) => ({ ...row, pass_through: undefined, promo_code: undefined, promo_discount: undefined })))
        .select("id, booking_ref, status");
    }
    const { data, error } = saved;
    if (error) {
      console.error("[trip request]", error);
      return { ok: false, error: "We couldn't save your request. Please try again or send it on WhatsApp." };
    }
    const refs = (data ?? []).map((r) => r.booking_ref as string);
    // Busy-day pricing: count the days' rides again for the next price shown.
    refreshDemand();
    // One redemption per discounted booking (counts towards the code's limits; money report).
    if (promo) {
      const redemptions = (data ?? [])
        .map((r, i) => ({ r, line: lineFor(i) }))
        .filter(({ line }) => line.discountCents > 0)
        .map(({ r, line }) => ({
          booking_id: r.id as string,
          trip_id: tripId,
          promo_code_id: promo!.codeId,
          code: promo!.code,
          email,
          discount: line.discountCents / 100,
          platform_part: line.platformCents / 100,
          driver_part: line.driverCents / 100,
        }));
      const red = await db.from("promo_redemptions").insert(redemptions);
      if (red.error) console.error("[trip request] promo redemption", red.error.message);
    }
    // "Don't send me suggestions after my trip": no promotional emails to this address. An
    // address already on the list stays on it (unticked never removes anyone).
    if (optsOutOfSuggestions(input.noSuggestions)) {
      const out = await db.from("email_optouts").upsert({ email, source: "booking" }, { onConflict: "email", ignoreDuplicates: true });
      if (out.error) console.error("[trip request] opt-out", out.error.message);
    }
    const ids = (data ?? []).map((r) => r.id as string);
    if (team) {
      // Change history (migration 0044): who entered it, and whether the traveller got the link.
      const events = ids.flatMap((id) => [
        { booking_id: id, actor_id: team.actorId, action: "created_by_team", after: { source: "WhatsApp / phone", mode } },
        ...(team.emailTraveller ? [{ booking_id: id, actor_id: team.actorId, action: "trip_link_emailed", after: {} }] : []),
      ]);
      const ev = await db.from("booking_events").insert(events);
      if (ev.error) console.error("[trip request] history", ev.error.message);
    }
    // Everything below is what the traveller pays: after the promo discount.
    const feeTotalCents = priced.reduce((n, p, i) => n + feeFor(p.spec, payCents(i)), 0);
    const tripCents = priced.reduce((n, _p, i) => n + payCents(i), 0) + feeTotalCents;
    const total = tripCents / 100;
    const cashCents = priced.reduce(
      (n, p, i) => n + (itemPaymentMode(p.spec.kind, mode) === "cash_driver" ? payCents(i) + feeFor(p.spec, payCents(i)) : 0),
      0,
    );
    const onlineCents = tripCents - cashCents;
    const money = (c: number) => `$${(c / 100).toFixed(2)}`;
    const tripUrl = `${SITE_URL}/trip/${tripToken}`;
    // One line per item, e.g. "CRPT-10492 · 2026-11-22, 9:00 AM pickup · Ride: SJO Airport → Manuel Antonio".
    // The traveller's copy is in their language; the team's copy is Spanish (Jorge, 2026-12-31).
    const itemLinesIn = (l: PublicLang) => {
      const names = localizeCatalog(catalog, l);
      return priced.map(({ spec, date, ride, customStops }, i) =>
        requestItemLine(l, {
          ref: refs[i],
          date,
          time: itemTime(spec),
          kind: spec.kind,
          what:
            spec.kind === "transfer"
              ? `${placeNameFor(ride?.origin.label ?? spec.origin, l)} → ${placeNameFor(ride?.destination.label ?? spec.destination, l)}` +
                stopsNote(l, [
                  ...spec.stopIds.map((id) => names.stops.find((x) => x.id === id)?.name ?? id),
                  ...(customStops ?? []).map((c) => `${c.label} (${stopTimeText(c.minutes)})`),
                ])
              : (names.dayTours.find((t) => t.id === spec.tourId)?.name ?? spec.tourId) +
                (spec.pickupPlace ? (l === "es" ? ` (recogida: ${spec.pickupPlace})` : ` (pickup: ${spec.pickupPlace})`) : ""),
        }),
      );
    };
    const itemLines = itemLinesIn("en");
    // The traveller's "we got your request" email (none when the team entered it without asking).
    const travellerMail: Email | null =
      team && !team.emailTraveller
        ? null
        : {
            to: email,
            ...tripRequestEmail(lang, {
              guestName: name,
              refs,
              itemLines: lang === "en" ? itemLines : itemLinesIn(lang),
              paymentLine: requestPaymentLine(lang, { cashCents, onlineCents, feeTotalCents, feePercent: formatBpsPercent(feeBps), card: STRIPE_ENABLED }),
              promoLine: promo ? requestPromoLine(lang, promo.code, promo.totalCents) : undefined,
              tripUrl,
              hasRide: priced.some((p) => p.spec.kind === "transfer"),
            }),
          };
    // The team: the email as before, plus a push to their phones (src/lib/teamAlerts.ts).
    // A pickup within 12 hours is a "booking for tonight" alert; anything later a plain
    // "new request". The push holds the traveller's initial only, never their contact.
    const now = new Date();
    const byTime = priced
      .map((p, i) => ({ p, i, at: rows[i].scheduled_at as string }))
      .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
    const soon = byTime.find((x) => isTonight(x.at, now));
    const first = soon ?? byTime[0];
    const esNames = localizeCatalog(catalog, "es");
    const fs = first.p.spec;
    const route =
      fs.kind === "transfer"
        ? `${placeNameFor(first.p.ride?.origin.label ?? fs.origin, "es")} → ${placeNameFor(first.p.ride?.destination.label ?? fs.destination, "es")}`
        : (esNames.dayTours.find((t) => t.id === fs.tourId)?.name ?? fs.tourId);
    const kind = soon ? "tonight" : "new_request";
    const text = alertText(kind, {
      ref: refs[first.i] ?? refs[0],
      route,
      when: formatScheduledAt(first.at, "es"),
      guestName: name,
      minutes: Math.round((new Date(first.at).getTime() - now.getTime()) / 60000),
      count: refs.length,
    });
    const pushUrl = ids[first.i] ? adminBookingPath(ids[first.i]) : "/admin/bookings";
    // The team's copy, in Spanish (Jorge, 2026-12-31); the traveller's notes stay as they wrote them.
    const teamLines = [
      `${name} (${email}${phone ? `, ${phone}` : ", sin celular"}) envió ${refs.length} ${refs.length > 1 ? "servicios" : "servicio"} por $${total.toFixed(2)}.`,
      cashCents > 0
        ? `Paga en efectivo al conductor: ${money(cashCents)} (cargo por efectivo ${money(feeTotalCents)})${onlineCents > 0 ? `; en línea completo: ${money(onlineCents)}` : ""}.`
        : STRIPE_ENABLED
          ? `Paga en línea completo: ${money(onlineCents)} con tarjeta en Stripe (se cobra al reservar).`
          : `Paga en línea completo: ${money(onlineCents)} (envíe el enlace de pago al confirmar).`,
      promo ? `Código promocional ${promo.code}: ${money(promo.totalCents)} de descuento (mitad de nuestra parte, mitad del pago al conductor).` : "",
      ...itemLinesIn("es"),
      notes ? `Notas: ${notes}` : "",
      lang === "es" ? "Idioma del cliente: español." : "Idioma del cliente: inglés.",
    ].filter(Boolean);
    const teamAlert = {
      dedupeKey: ids[0] ?? refs[0],
      push: { ...text, url: pushUrl },
      email: ADMIN_EMAIL
        ? {
            to: ADMIN_EMAIL,
            lang: "es" as const,
            subject: `${soon ? "RECOGIDA EN MENOS DE 12 H · " : ""}Solicitud nueva ${refs.join(", ")} · $${total.toFixed(2)}`,
            lines: teamLines,
            button: { label: "Abrir en Reservas", url: `${SITE_URL}/admin/bookings` },
          }
        : null,
    };

    // Card payment (Stripe, src/lib/stripePayments.ts): a traveller who chose to pay online goes
    // straight to Stripe's page. If it can't open, the trip is still saved and its page has "Pay".
    let checkoutUrl: string | undefined;
    if (!team && STRIPE_ENABLED && onlineCents > 0) {
      const pay = await startTripCheckout(tripToken, await requestOrigin());
      if (pay.ok) checkoutUrl = pay.url;
    }
    // Paying by card: the messages wait until the card is held, or 30 minutes unpaid
    // (src/lib/requestNotices.ts, Jorge 2026-11-22). Otherwise they go now, as before.
    const waitForCard =
      checkoutUrl !== undefined &&
      (await holdRequestNotices(tripId, {
        traveller: travellerMail,
        team: { kind, input: teamAlert },
        unpaid: {
          dedupeKey: `unpaid-${ids[0] ?? refs[0]}`,
          push: {
            title: `Solicitud sin pagar · ${refs[first.i] ?? refs[0]}`,
            body: `${name.split(" ")[0]} no completó el pago con tarjeta · ${route} · ${formatScheduledAt(first.at, "es")}`,
            url: pushUrl,
          },
          email: ADMIN_EMAIL
            ? {
                to: ADMIN_EMAIL,
                lang: "es" as const,
                subject: `Solicitud SIN PAGAR ${refs.join(", ")} · $${total.toFixed(2)} (no completó la tarjeta)`,
                lines: [
                  `El viajero no terminó de pagar con tarjeta en ${UNPAID_AFTER_MINUTES} minutos. Recibió el correo de la solicitud con un enlace "Pagar" a la página de su viaje; quizás convenga escribirle por WhatsApp.`,
                  ...teamLines,
                ],
                button: { label: "Abrir en Reservas", url: `${SITE_URL}/admin/bookings` },
              }
            : null,
        },
      }));
    if (!waitForCard) {
      after(async () => {
        if (travellerMail) await sendEmail(travellerMail);
        if (team) return;
        await sendTeamAlert(kind, teamAlert);
      });
    }
    return { ok: true, refs, tripToken, ...(team ? { ids } : {}), ...(checkoutUrl ? { checkoutUrl } : {}) };
  } catch (e) {
    console.error("[trip request]", e);
    return { ok: false, error: "We couldn't save your request. Please try again or send it on WhatsApp." };
  }
}

export interface PromoCheckInput {
  code: string;
  items: TripRequestInput["items"];
  /** The traveller's email when known (website form, signed-in app): checks the per-email limit now. */
  email?: string | null;
}

export type PromoCheckResult =
  | {
      ok: true;
      /** The code as stored (upper-case). */
      code: string;
      /** Off the whole trip, cents. */
      discountCents: number;
      /** Per item id: its discount in cents (0 when the code doesn't cover it). */
      perItem: Record<string, number>;
    }
  | { ok: false; error: string };

/**
 * The "Apply" button next to the promo code field (website checkout; the app calls it through
 * POST /api/v1/client/promo). Prices the items again exactly like sending the trip, then checks
 * the code. Wrong codes count towards a per-network limit; the answer never says why a code
 * isn't valid. Nothing is saved except that count.
 */
export async function checkTripPromo(input: PromoCheckInput): Promise<PromoCheckResult> {
  try {
    const items = Array.isArray(input?.items) ? input.items.slice(0, MAX_TRIP_ITEMS) : [];
    if (items.length === 0) return { ok: false, error: "Your trip is empty." };
    const retired = retiredItemError(items);
    if (retired) return { ok: false, error: retired };
    const db = createSupabaseAdminClient();
    if (!db) return { ok: false, error: PROMO_UNAVAILABLE };
    const catalog = await getCatalog();
    const today = todayInCostaRica();
    const pricing = await priceTripItems(items, catalog, today);
    if (!pricing.ok) return { ok: false, error: pricing.error };
    const email = typeof input.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim()) ? input.email.trim().toLowerCase() : null;
    const check = await checkPromo(db, {
      raw: input.code,
      email,
      ip: await clientIp(),
      today,
      items: pricing.priced.map(promoItem),
      catalog,
    });
    if (!check.ok) return { ok: false, error: check.error };
    const perItem: Record<string, number> = {};
    items.forEach((item, i) => (perItem[String(item.id)] = check.result.lines[i]?.discountCents ?? 0));
    return { ok: true, code: check.code.code, discountCents: check.result.totalDiscountCents, perItem };
  } catch (e) {
    console.error("[promo check]", e);
    return { ok: false, error: PROMO_UNAVAILABLE };
  }
}

const PROMO_UNAVAILABLE = "We couldn't check that code. Please try again.";

interface PricedTripItem {
  spec: ItemSpec;
  date: string;
  totalCents: number;
  passThroughCents: number;
  companyCostCents: number;
  nightCents: number;
  boatCents: number;
  /** Rides: both ends as priced (typed places looked up again on the server) and the road route. */
  ride?: { origin: RidePlace; destination: RidePlace; route: RideRoute | null };
  /** Rides: the traveller's own stops as looked up on the server (place, detour), in their order. */
  customStops?: PricedCustomStop[];
}

/**
 * Price every item again from the live catalog (typed places looked up again on the server).
 * `repriced` lists the items whose price differs from what the traveller was shown.
 */
async function priceTripItems(
  items: TripRequestInput["items"],
  catalog: CatalogData,
  today: string,
): Promise<{ ok: true; priced: PricedTripItem[]; repriced: Record<string, number> } | { ok: false; error: string }> {
  const priced: PricedTripItem[] = [];
  const repriced: Record<string, number> = {};
  for (const item of items) {
    let spec = parseSpec(item?.spec);
    if (!spec) return { ok: false, error: "One item was added on an older version of the site. Please remove it and add it again." };
    if (typeof item.date !== "string" || item.date < today) {
      return { ok: false, error: "One of the dates is in the past. Please change it." };
    }
    let p;
    let ride: PricedTripItem["ride"];
    let customStops: PricedCustomStop[] | undefined;
    try {
      if (spec.kind === "transfer") {
        const r = await resolveTransfer(spec);
        spec = r.spec;
        ride = { origin: r.origin, destination: r.destination, route: r.route };
        // Own stops: places and detours come from the server's own lookups, never from the request.
        if (spec.customStops?.length) {
          customStops = await resolveCustomStops(r.origin, r.destination, spec.customStops, catalog.customStopLimits);
          spec = { ...spec, customStops: customStops.map(({ id, label, minutes }) => ({ id, label, minutes })) };
        }
      }
      p = priceItem(spec, item.date, catalog, ride?.route, customStops);
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    if (p.totalCents !== item.totalCents) repriced[item.id] = p.totalCents;
    priced.push({ spec, date: item.date, ...p, ride, customStops });
  }
  return { ok: true, priced, repriced };
}

/**
 * True when this item's pickup (its date + the ride's pickup time, or the tours' start time) is
 * less than MIN_NOTICE_HOURS away. An item that can't be read, or a past day, is left to
 * priceTripItems' errors ("One of the dates is in the past").
 */
function pickupTooSoon(item: TripRequestInput["items"][number], nowMs: number): boolean {
  const spec = parseSpec(item?.spec);
  if (!spec || typeof item.date !== "string") return false;
  return noticeRefuses(item.date, itemTime(spec), nowMs);
}

/** What the promo rules need from a priced item. */
function promoItem(p: PricedTripItem): PromoItemInput {
  return {
    kind: p.spec.kind,
    totalCents: p.totalCents,
    passThroughCents: p.passThroughCents,
    companyCostCents: p.companyCostCents,
    boatCents: p.boatCents,
  };
}

/** The visitor's network address, for the request and promo-code limits. */
async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
}

const placeText = bookingPlaceText;
const placeCoords = bookingPlaceCoords;

/**
 * Door-to-door minutes for the driver's arrival estimate (bookings.drive_minutes): the Google
 * route the ride was priced with (incl. the Drake Bay boat), or ROUTE_MINUTES between two of our
 * towns. Null when neither applies, so the driver sees no estimate rather than a guess.
 */
function driveMinutes(route: RideRoute | null, spec: Extract<ItemSpec, { kind: "transfer" }>, detourMinutes = 0): number | null {
  const typed = Boolean(spec.originPlace || spec.destinationPlace);
  const min = typed ? (route?.totalMinutes ?? 0) : spec.origin === spec.destination ? 0 : routeMinutes(spec.origin, spec.destination);
  return min > 0 ? Math.min(1440, Math.round(min + detourMinutes)) : null;
}

/** " · stops: Tárcoles, La Fortuna Waterfall (1 h 30 min)" for the request emails; "" without stops. */
function stopsNote(lang: PublicLang, names: string[]): string {
  return names.length ? ` · ${lang === "es" ? "paradas" : "stops"}: ${names.join(", ")}` : "";
}
