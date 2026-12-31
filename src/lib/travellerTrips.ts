import "server-only";
import { WHATSAPP_NUMBER, bookedItemName } from "./catalog";
import { getCatalog } from "./catalogSource";
import { isStoredCustomStop } from "./customStops";
import { onlineDueCents } from "./cardHold";
import { appRefundNote, type RefundRecord } from "./cancellationMessages";
import { formatYmdFor } from "./dates";
import { arrivalMarks } from "./pickupArrivalStore";
import { signEditable, signShown } from "./sign";
import { STRIPE_ENABLED } from "./stripePayments";
import { createSupabaseAdminClient } from "./supabase/admin";
import { travellerPhotoPaths } from "./vehiclePhotos";

/**
 * A traveller's trips for the customer app. Travellers have no bookings "of
 * their own" in the database (requests are made as guests); the app proves who
 * they are by signing in with the email they booked with, and the server then
 * looks up the trips sent with that email. Only traveller-safe fields are
 * returned, the same ones the private trip page shows: never the driver's
 * documents, phone or payout. The driver's position is included only while
 * they are sharing it for that traveller's own booking.
 */
export interface AppBooking {
  id: string;
  ref: string;
  kind: string;
  title: string;
  scheduledAt: string | null;
  status: string;
  /** "On the way" once the driver has set off for the pickup. */
  driverOnTheWay: boolean;
  passengers: number | null;
  dueUsd: number;
  paymentMode: string | null;
  /** Held on the card by Stripe, not charged yet (charged once the driver is confirmed). */
  heldUsd: number;
  /** Online part not paid or held yet, and card payment is on: offer "Pay by card". */
  payByCard: boolean;
  cashFeeUsd: number;
  driver: { firstName: string; bio: string | null; english: string | null; ict: boolean; photo: string | null; rating: string | null } | null;
  /** `electric`: our team marked the assigned vehicle as electric (a badge; older apps ignore it). */
  car: { name: string; color: string | null; plate: string | null; seats: number | null; photos: string[]; electric: boolean } | null;
  myRating: number | null;
  /**
   * Where the driver is, while they are sharing location for THIS booking (from 3 hours
   * before the pickup, or once on the way, until the trip ends). Null otherwise.
   */
  driverLocation: { lat: number; lng: number; recordedAt: string; etaAt: string | null; lateMin: number | null } | null;
  /** The driver has reached the pickup point and the trip hasn't started: say so instead of an estimate. */
  driverArrived: boolean;
  /** Chat messages from the driver or our team the traveller hasn't read yet (badge). */
  unreadChat: number;
  /**
   * The driver's name sign, rides only (src/lib/sign.ts): the traveller's own text, whether they
   * chose "Don't show my name", what the sign will say, and whether it can still be changed
   * (until the driver is on the way). Null on tours and expeditions.
   */
  sign: { text: string | null; hideName: boolean; shown: string; editable: boolean } | null;
  /** Day tours: the hotel or address where we pick them up (bookings.pickup_place). Null on rides and older tours. */
  pickupPlace: string | null;
  /**
   * Stops on a ride, in order: the catalog's (minutes null) and the traveller's own (`own`, with
   * the minutes there; entrance tickets are paid at the place). Empty on tours. Older apps ignore it.
   */
  stops: { name: string; minutes: number | null; own: boolean }[];
  /**
   * A cancelled booking's refund, the same line the private trip page shows (tripRefundNote), in
   * English and Spanish: on its way, sent, or none under the policy. Null when there is nothing to
   * say (never paid, no refund record) and on every booking that isn't cancelled. Older apps ignore it.
   */
  refund: { state: "due" | "sent" | "no_refund"; en: string; es: string } | null;
}

export interface AppTrip {
  /** The private trip code: lets the app open the chat and send a rating for this trip. */
  token: string;
  createdAt: string;
  bookings: AppBooking[];
}

export async function tripsForEmail(email: string): Promise<{ trips: AppTrip[]; whatsapp: string }> {
  const out = { trips: [] as AppTrip[], whatsapp: WHATSAPP_NUMBER };
  const db = createSupabaseAdminClient();
  const clean = email.trim().toLowerCase();
  if (!db || !clean) return out;

  const { data: trips } = await db
    .from("trips")
    .select("id, access_token, created_at, guest_name")
    .ilike("guest_email", clean.replace(/[%_\\]/g, "\\$&"))
    .order("created_at", { ascending: false })
    .limit(30);
  if (!trips?.length) return out;

  const COLUMNS =
    "id, trip_id, booking_ref, service_type, catalog_item_id, origin, destination, sightseeing_stops, scheduled_at, status, en_route_at, passenger_count, total_price, cash_fee, amount_paid, amount_held, payment_mode, assigned_driver_id, assigned_vehicle_id";
  type Row = {
    id: string; trip_id: string; booking_ref: string; service_type: string; catalog_item_id: string | null;
    origin: string | null; destination: string | null; sightseeing_stops: { id: string }[] | null; scheduled_at: string | null; status: string; en_route_at: string | null;
    passenger_count: number | null; total_price: number | string; cash_fee: number | string | null; amount_paid: number | string | null; amount_held?: number | string | null;
    payment_mode: string | null; assigned_driver_id: string | null; assigned_vehicle_id: string | null;
    sign_text?: string | null; sign_hide_name?: boolean | null; pickup_place?: string | null;
  };
  const tripIds = trips.map((t) => t.id);
  let found = await db.from("bookings").select(`${COLUMNS}, sign_text, sign_hide_name, pickup_place`).in("trip_id", tripIds).order("scheduled_at").returns<Row[]>();
  // Safety net for the minutes between a deploy and its database update (migration 0045).
  if (found.error) found = await db.from("bookings").select(`${COLUMNS}, sign_text, sign_hide_name`).in("trip_id", tripIds).order("scheduled_at").returns<Row[]>();
  // Safety net for the minutes between a deploy and its database update (migration 0040):
  // the traveller's trips never disappear because the sign columns aren't there yet.
  if (found.error) found = await db.from("bookings").select(COLUMNS).in("trip_id", tripIds).order("scheduled_at").returns<Row[]>();
  const rows = found.data ?? [];
  const guestName = new Map(trips.map((t) => [t.id as string, (t.guest_name as string | null) ?? null]));
  const shown = rows.filter((b) => b.assigned_driver_id && ["confirmed", "in_progress", "completed"].includes(b.status));
  const driverIds = [...new Set(shown.map((b) => b.assigned_driver_id as string))];
  const vehicleIds = [...new Set(shown.map((b) => b.assigned_vehicle_id as string).filter(Boolean))];

  const ids = rows.map((b) => b.id as string);
  const VEHICLE_COLUMNS = "id, make_model, year, color, plate, passenger_capacity, photos";
  type V = {
    id: string; make_model: string | null; year: number | null; color: string | null; plate: string | null;
    passenger_capacity: number | null; photos: string[] | null; is_electric?: boolean | null;
  };
  // Safety net for the minutes between a deploy and its database update (migration 0042):
  // the car card never disappears because the electric mark's column isn't there yet.
  const loadVehicles = async (): Promise<V[]> => {
    if (!vehicleIds.length) return [];
    let res = await db.from("driver_vehicles").select(`${VEHICLE_COLUMNS}, is_electric`).in("id", vehicleIds).returns<V[]>();
    if (res.error) res = await db.from("driver_vehicles").select(VEHICLE_COLUMNS).in("id", vehicleIds).returns<V[]>();
    return res.data ?? [];
  };
  const [locations, drivers, vRows, reviews, catalog, chats, reads] = await Promise.all([
    driverIds.length
      ? db.from("driver_locations").select("driver_id, booking_id, lat, lng, recorded_at, eta_at, late_min").in("driver_id", driverIds)
      : Promise.resolve({ data: [] }),
    driverIds.length
      ? db.from("drivers").select("id, bio, english_level, ict_verified, documents, rating_avg, rating_count, profiles!drivers_id_fkey(full_name)").in("id", driverIds)
      : Promise.resolve({ data: [] }),
    loadVehicles(),
    rows.length ? db.from("driver_reviews").select("booking_id, stars").in("booking_id", rows.map((b) => b.id)) : Promise.resolve({ data: [] }),
    getCatalog(),
    ids.length
      ? db.from("trip_chats").select("booking_id, sent_at").in("booking_id", ids).neq("sender_role", "client").order("sent_at", { ascending: false }).limit(1000)
      : Promise.resolve({ data: [] }),
    ids.length ? db.from("chat_reads").select("booking_id, last_read_at").in("booking_id", ids).eq("party", "client") : Promise.resolve({ data: [] }),
  ]);
  const readAt = new Map(((reads.data ?? []) as { booking_id: string; last_read_at: string | null }[]).map((r) => [r.booking_id, r.last_read_at]));
  const unreadFor = (bookingId: string) =>
    ((chats.data ?? []) as { booking_id: string; sent_at: string }[]).filter(
      (c) => c.booking_id === bookingId && (!readAt.get(bookingId) || c.sent_at > (readAt.get(bookingId) as string)),
    ).length;
  type D = {
    id: string;
    bio: string | null;
    english_level: string | null;
    ict_verified: boolean | null;
    documents: Record<string, string> | null;
    rating_avg: number | string | null;
    rating_count: number | null;
    profiles: { full_name: string | null } | null;
  };
  const dRows = (drivers.data ?? []) as unknown as D[];

  // Only the driver's profile photo and the car photos are ever signed for travellers.
  const paths = travellerPhotoPaths(dRows, vRows);
  const urls: Record<string, string> = {};
  if (paths.length) {
    const { data } = await db.storage.from("driver-kyc-docs").createSignedUrls(paths, 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) urls[s.path] = s.signedUrl;
  }

  type L = { driver_id: string; booking_id: string | null; lat: number; lng: number; recorded_at: string; eta_at: string | null; late_min: number | null };
  // The position row names the booking it is being shared for, so a traveller only ever
  // sees the driver while that driver is on the way to, or driving, their own trip.
  const locationFor = (bookingId: string, driverId: string | null): AppBooking["driverLocation"] => {
    const l = ((locations.data ?? []) as L[]).find((x) => x.driver_id === driverId && x.booking_id === bookingId);
    return l ? { lat: l.lat, lng: l.lng, recordedAt: l.recorded_at, etaAt: l.eta_at, lateMin: l.late_min } : null;
  };

  // The refund of each CANCELLED booking, as saved when it was cancelled (booking_refunds, the same
  // numbers the trip page shows). Only this traveller's own bookings, and only the columns the trip
  // page reads: never the team's reason or anything about the driver.
  const cancelledIds = rows.filter((b) => b.status === "cancelled").map((b) => b.id);
  const { data: refundRows } = cancelledIds.length
    ? await db
        .from("booking_refunds")
        .select("booking_id, amount_received, refund_policy, refund_rule, refund_due, refund_paid_amount, refund_paid_on, refund_method")
        .in("booking_id", cancelledIds)
    : { data: [] };
  const refundOf = (id: string) => ((refundRows ?? []) as (RefundRecord & { booking_id: string })[]).find((r) => r.booking_id === id) ?? null;
  /** The date a refund was sent, written for each language (as on the trip page). */
  const paidOnOf = (id: string) => {
    const on = refundOf(id)?.refund_paid_on ?? "";
    return { en: on ? formatYmdFor(on, "en") : "", es: on ? formatYmdFor(on, "es") : "" };
  };

  // Reached the pickup already (bookings.arrived_at, migration 0075): "your driver has arrived" instead of an estimate.
  const arrivals = await arrivalMarks(db, shown.filter((b) => b.status === "confirmed").map((b) => b.id));

  // App builds from before 2026-12-30 show any estimate they are given: once arrived, send none.
  const clearEta = (l: AppBooking["driverLocation"], arrived: boolean): AppBooking["driverLocation"] => (l && arrived ? { ...l, etaAt: null, lateMin: null } : l);
  const view = (b: (typeof rows)[number]): AppBooking => {
    const visible = shown.includes(b);
    const d = visible ? dRows.find((x) => x.id === b.assigned_driver_id) : undefined;
    const v = visible ? vRows.find((x) => x.id === b.assigned_vehicle_id) : undefined;
    const photo = d?.documents?.driver_photo;
    return {
      id: b.id,
      ref: b.booking_ref,
      kind: b.service_type,
      title:
        b.service_type === "transfer"
          ? `${b.origin ?? ""} → ${b.destination ?? ""}`
          : (bookedItemName(catalog.dayTours, b.catalog_item_id) ?? "Trip"),
      scheduledAt: b.scheduled_at,
      status: b.status,
      driverOnTheWay: b.status === "confirmed" && Boolean(b.en_route_at),
      driverArrived: Boolean(visible && b.status === "confirmed" && arrivals.get(b.id)?.arrived_at),
      passengers: b.passenger_count,
      dueUsd: Math.max(0, Math.round((Number(b.total_price) + Number(b.cash_fee ?? 0) - Number(b.amount_paid ?? 0)) * 100) / 100),
      paymentMode: b.payment_mode,
      // Held on the card by Stripe, charged once the driver is confirmed (still counted in dueUsd,
      // so older app builds show it as "to pay"). payByCard: the app may offer "Pay by card".
      heldUsd: Number(b.amount_held ?? 0),
      payByCard: STRIPE_ENABLED && onlineDueCents(b) > 0,
      cashFeeUsd: Number(b.cash_fee ?? 0),
      driver: d
        ? {
            firstName: (d.profiles?.full_name ?? "Your driver").split(" ")[0],
            bio: d.bio,
            english: d.english_level,
            // Only once the team checked the permit (migration 0065), never just because a number was typed.
            ict: d.ict_verified === true,
            photo: photo ? (urls[photo] ?? null) : null,
            rating: d.rating_count ? Number(d.rating_avg).toFixed(1) : null,
          }
        : null,
      car: v
        ? {
            name: [v.make_model, v.year].filter(Boolean).join(" ") || "Vehicle",
            color: v.color,
            plate: v.plate,
            seats: v.passenger_capacity,
            photos: (v.photos ?? []).map((p) => urls[p]).filter((u): u is string => Boolean(u)),
            electric: v.is_electric === true,
          }
        : null,
      myRating: (reviews.data as { booking_id: string; stars: number }[] | null)?.find((r) => r.booking_id === b.id)?.stars ?? null,
      driverLocation: clearEta(locationFor(b.id, visible ? (b.assigned_driver_id as string) : null), Boolean(arrivals.get(b.id)?.arrived_at)),
      unreadChat: unreadFor(b.id),
      sign:
        b.service_type === "transfer"
          ? {
              text: b.sign_text ?? null,
              hideName: Boolean(b.sign_hide_name),
              shown: signShown(b, guestName.get(b.trip_id)),
              editable: signEditable(b),
            }
          : null,
      pickupPlace: b.service_type === "transfer" ? null : (b.pickup_place ?? null),
      stops:
        b.service_type === "transfer"
          ? (Array.isArray(b.sightseeing_stops) ? b.sightseeing_stops : []).map((s) =>
              isStoredCustomStop(s)
                ? { name: s.name, minutes: Math.round(Number(s.minutes)), own: true }
                : { name: catalog.stops.find((x) => x.id === s.id)?.name ?? s.id, minutes: null, own: false },
            )
          : [],
      refund: b.status === "cancelled" ? appRefundNote(refundOf(b.id), paidOnOf(b.id)) : null,
    };
  };

  out.trips = trips
    .map((t) => ({ token: t.access_token as string, createdAt: t.created_at as string, bookings: rows.filter((b) => b.trip_id === t.id).map(view) }))
    .filter((t) => t.bookings.length > 0);
  return out;
}
