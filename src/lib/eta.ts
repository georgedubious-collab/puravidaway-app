import "server-only";
import { bookingWhat } from "./bookingWhat";
import { getCatalog } from "./catalogSource";
import { formatScheduledAt } from "./dates";
import { ADMIN_EMAIL, SITE_URL } from "./email";
import { trafficRoute } from "./googleMaps";
import { LATE_ALERT_MIN, distanceMeters, lateAlertDue, pickupNudgeDue, pickupNudgeText } from "./pickupArrival";
import { arrivalMarks } from "./pickupArrivalStore";
import { sendPush } from "./push";
import { createSupabaseAdminClient } from "./supabase/admin";
import { adminBookingPath, sendTeamAlert } from "./teamAlerts";
import { alertText, positionFor } from "./teamAlertRules";

/**
 * Will the driver reach the pickup on time? (Jorge, 2026-11-09.)
 *
 * While a driver with a confirmed trip is sharing location, the driver app asks
 * the server to check every few minutes. The server takes the position it has
 * stored (never one sent with the request), asks Google for the drive time to
 * the pickup point with live traffic, and stores the estimated arrival for
 * /admin/live. If the driver would arrive more than LATE_ALERT_MIN after the
 * pickup time, the team is emailed and pushed once per booking so they can react
 * (src/lib/teamAlerts.ts).
 *
 * Once the driver has been at the pickup (bookings.arrived_at, stamped by the database from the
 * reported position, migration 0075) the driver is not late and nothing is estimated any more:
 * a driver who then drives off without tapping "Cliente recogido" is reminded on their own phone
 * (once); the team is not alerted. Rules: src/lib/pickupArrival.ts. (Jorge, 2026-12-30.)
 */
export { LATE_ALERT_MIN };
/** After the pickup time, a trip that never started is still watched this long once the driver arrived (for the reminder). */
const ARRIVED_WATCH_MS = 3 * 3600000;
/** A position older than this is too old to estimate from (a parked car's last position is still where it is). */
const MAX_POSITION_AGE_MS = 3 * 3600000;
/** This close to the pickup, a driver with no position at all is itself an emergency. */
const NO_SIGNAL_ALERT_MIN = 60;

type Db = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;
interface AlertBooking {
  id: string;
  booking_ref: string;
  scheduled_at: string | null;
  service_type: string | null;
  catalog_item_id: string | null;
  origin: string | null;
  destination: string | null;
  trip_id: string | null;
  en_route_at: string | null;
  driverId: string;
}

/**
 * Alert the team about one booking, once (bookings.late_alert_at is claimed first): the email as
 * before, plus a push to the team's phones (src/lib/teamAlerts.ts) without the traveller's contact.
 */
async function alertTeam(
  db: Db,
  b: AlertBooking,
  kind: "late_driver" | "no_location",
  facts: { lateMin?: number; minutes?: number },
  subject: string,
  what: string[],
): Promise<void> {
  const claimed = await db
    .from("bookings")
    .update({ late_alert_at: new Date().toISOString() })
    .eq("id", b.id)
    .is("late_alert_at", null)
    .select("id");
  if (!claimed.data?.length) return;
  const [{ data: who }, { data: guest }] = await Promise.all([
    db.from("profiles").select("full_name, phone").eq("id", b.driverId).maybeSingle(),
    b.trip_id ? db.from("trips").select("guest_name, guest_phone").eq("id", b.trip_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  // A day tour has no origin or destination: name the tour instead of printing "— → —".
  const tourCatalog = b.service_type === "transfer" ? null : await getCatalog();
  const push = alertText(kind, {
    ref: b.booking_ref,
    route: tourCatalog ? bookingWhat(b, tourCatalog, "es") : `${b.origin ?? "—"} → ${b.destination ?? "—"}`,
    when: formatScheduledAt(b.scheduled_at, "es"),
    guestName: guest?.guest_name,
    driver: who?.full_name,
    ...facts,
  });
  await sendTeamAlert(kind, {
    dedupeKey: b.id,
    push: { ...push, url: adminBookingPath(b.id) },
    email: ADMIN_EMAIL
      ? {
          to: ADMIN_EMAIL,
          lang: "es",
          subject,
          lines: [
            ...what.filter(Boolean),
            `Viaje: ${tourCatalog ? bookingWhat(b, tourCatalog, "es") : `${b.origin ?? ""} → ${b.destination ?? ""}`}, recogida ${formatScheduledAt(b.scheduled_at, "es")} (hora de Costa Rica).`,
            `Conductor: ${who?.full_name ?? "—"}${who?.phone ? `, ${who.phone}` : ""}${b.en_route_at ? "" : " (NO ha tocado \"Voy en camino\")"}.`,
            `Viajero: ${guest?.guest_name ?? "—"}${guest?.guest_phone ? `, ${guest.guest_phone}` : ""}.`,
            "Este aviso se envía una sola vez por reserva. La página En vivo mantiene la estimación al día.",
          ],
          button: { label: "Abrir viajes en vivo", url: `${SITE_URL}/admin/live` },
        }
      : null,
  });
}

/**
 * Check every upcoming pickup (scheduled job, every 5 minutes): estimate arrival for
 * drivers with a known position, and raise the alarm when a driver has shared no
 * position at all within NO_SIGNAL_ALERT_MIN minutes of the pickup.
 */
export async function checkAllEtas(): Promise<{ trips: number; checked: number; alerts: number; nudges: number }> {
  const out = { trips: 0, checked: 0, alerts: 0, nudges: 0 };
  try {
    const db = createSupabaseAdminClient();
    if (!db) return out;
    const now = Date.now();
    const { data: rows } = await db
      .from("bookings")
      .select("id, booking_ref, scheduled_at, service_type, catalog_item_id, origin, destination, trip_id, en_route_at, late_alert_at, assigned_driver_id")
      .eq("status", "confirmed")
      .not("assigned_driver_id", "is", null)
      .gte("scheduled_at", new Date(now - ARRIVED_WATCH_MS).toISOString())
      .lte("scheduled_at", new Date(now + 6 * 3600000).toISOString())
      .limit(200);
    const marks = await arrivalMarks(db, (rows ?? []).map((b) => b.id as string));
    // As before: pickups from 30 minutes ago on. Older ones only while a driver who arrived hasn't started the trip.
    const upcoming = (rows ?? []).filter((b) => {
      const at = new Date(b.scheduled_at as string).getTime();
      if (at < now - 30 * 60000 && !marks.get(b.id as string)?.arrived_at) return false;
      return Boolean(b.en_route_at) || at <= now + 3 * 3600000;
    });
    out.trips = upcoming.length;
    if (!upcoming.length) return out;
    const { data: locs } = await db
      .from("driver_locations")
      .select("driver_id, booking_id, recorded_at")
      .in("driver_id", upcoming.map((b) => b.assigned_driver_id as string));
    for (const b of upcoming) {
      const driverId = b.assigned_driver_id as string;
      const position = positionFor(locs ?? [], driverId, b.id as string, new Date(now));
      // The phone is sharing, but for another trip (usually one still marked "in progress"):
      // not a "no location" case. The trip-not-ended alert covers a forgotten trip.
      if (position === "other_trip") continue;
      if (position === "this_trip") {
        const r = await checkDriverEta(driverId);
        if (r.checked) out.checked++;
        if (r.alerted) out.alerts++;
        if (r.nudged) out.nudges++;
        continue;
      }
      // The driver has been at the pickup: "no driver location" would be a false alarm too.
      if (marks.get(b.id as string)?.arrived_at) continue;
      const minutesToPickup = Math.round((new Date(b.scheduled_at as string).getTime() - now) / 60000);
      if (minutesToPickup <= NO_SIGNAL_ALERT_MIN && !b.late_alert_at) {
        await alertTeam(db, { ...b, driverId } as AlertBooking, "no_location", { minutes: minutesToPickup }, `SIN UBICACIÓN DEL CONDUCTOR: ${b.booking_ref} · recogida en ${Math.max(0, minutesToPickup)} min`, [
          `No tenemos la ubicación del conductor y la recogida es en ${Math.max(0, minutesToPickup)} minutos. Puede que no tenga la app abierta, que no haya aceptado compartir la ubicación o que no tenga señal. Por favor llámelo.`,
        ]);
        out.alerts++;
      }
    }
  } catch (e) {
    console.error("[eta] sweep", e);
  }
  return out;
}

/**
 * Trips left "in progress" (same 5-minute job): 4 hours after the expected arrival the database
 * stops sharing the driver's location (tracking_window(), migration 0072). claim_overdue_trips()
 * erases the stale position and claims each trip once (bookings.overdue_alert_at); the team gets
 * one alert per trip to confirm with the driver and close it. Nothing is completed automatically.
 */
export async function alertOverdueTrips(): Promise<number> {
  try {
    const db = createSupabaseAdminClient();
    if (!db) return 0;
    const { data, error } = await db.rpc("claim_overdue_trips");
    if (error) {
      // Before migration 0072 the function isn't there: nothing to do yet.
      if (error.code !== "PGRST202") console.error("[overdue trips]", error.message);
      return 0;
    }
    type Row = {
      id: string;
      booking_ref: string;
      service_type: string;
      origin: string | null;
      destination: string | null;
      scheduled_at: string | null;
      expected_end: string | null;
      trip_id: string | null;
      assigned_driver_id: string | null;
    };
    let sent = 0;
    for (const b of (data ?? []) as Row[]) {
      const [{ data: who }, { data: guest }] = await Promise.all([
        b.assigned_driver_id
          ? db.from("profiles").select("full_name, phone").eq("id", b.assigned_driver_id).maybeSingle()
          : Promise.resolve({ data: null }),
        b.trip_id ? db.from("trips").select("guest_name").eq("id", b.trip_id).maybeSingle() : Promise.resolve({ data: null }),
      ]);
      const route = b.service_type === "transfer" ? `${b.origin ?? "—"} → ${b.destination ?? "—"}` : b.origin ? `Tour · ${b.origin}` : "Tour";
      const when = formatScheduledAt(b.scheduled_at, "es");
      const push = alertText("trip_overdue", { ref: b.booking_ref, route, when, guestName: guest?.guest_name, driver: who?.full_name });
      const r = await sendTeamAlert("trip_overdue", {
        dedupeKey: b.id,
        push: { ...push, url: adminBookingPath(b.id) },
        email: ADMIN_EMAIL
          ? {
              to: ADMIN_EMAIL,
              lang: "es",
              subject: `VIAJE SIN TERMINAR: ${b.booking_ref}`,
              lines: [
                `El viaje ${b.booking_ref} sigue «en curso» 4 horas después de la llegada prevista (${formatScheduledAt(b.expected_end, "es")}).`,
                `Viaje: ${route}, recogida ${when} (hora de Costa Rica).`,
                `Conductor: ${who?.full_name ?? "—"}${who?.phone ? `, ${who.phone}` : ""}.`,
                "Ya no se comparte la ubicación del conductor con este viaje. Confirme con el conductor que terminó y marque el viaje como completado en la reserva. Este aviso se envía una sola vez por reserva.",
              ],
              button: { label: "Abrir la reserva", url: `${SITE_URL}${adminBookingPath(b.id)}` },
            }
          : null,
      });
      if (r.emailed || r.pushed) sent++;
    }
    return sent;
  } catch (e) {
    console.error("[overdue trips]", e);
    return 0;
  }
}

export interface EtaResult {
  checked: boolean;
  lateMin?: number;
  /** The driver has been at the pickup: nothing is estimated. */
  arrived?: boolean;
  /** This check sent the team the late-driver alert. */
  alerted?: boolean;
  /** This check reminded the driver to tap "Cliente recogido". */
  nudged?: boolean;
}

/**
 * The driver arrived, the trip isn't started and the car is more than 1 km from the pickup: one
 * push to the DRIVER's phone (bookings.pickup_nudge_at is claimed first). Spanish unless they use
 * the app in English. Never the team.
 */
async function nudgeDriver(db: Db, bookingId: string, driverId: string): Promise<boolean> {
  const claimed = await db
    .from("bookings")
    .update({ pickup_nudge_at: new Date().toISOString() })
    .eq("id", bookingId)
    .eq("status", "confirmed")
    .eq("assigned_driver_id", driverId)
    .not("arrived_at", "is", null)
    .is("pickup_nudge_at", null)
    .select("id");
  if (!claimed.data?.length) return false;
  const { data: who } = await db.from("profiles").select("app_lang").eq("id", driverId).maybeSingle();
  const sent = await sendPush([driverId], { ...pickupNudgeText(who?.app_lang === "en" ? "en" : "es"), data: { screen: "trip", id: bookingId } }, "driver");
  return sent > 0;
}

export async function checkDriverEta(driverId: string): Promise<EtaResult> {
  try {
    const db = createSupabaseAdminClient();
    if (!db) return { checked: false };
    const { data: loc } = await db
      .from("driver_locations")
      .select("lat, lng, booking_id, recorded_at, eta_checked_at")
      .eq("driver_id", driverId)
      .maybeSingle();
    if (!loc?.booking_id) return { checked: false };
    const now = Date.now();
    if (now - new Date(loc.recorded_at).getTime() > MAX_POSITION_AGE_MS) return { checked: false };

    const { data: b } = await db
      .from("bookings")
      .select("id, booking_ref, status, scheduled_at, service_type, catalog_item_id, origin, destination, origin_coords, trip_id, late_alert_at, en_route_at")
      .eq("id", loc.booking_id)
      .maybeSingle();
    // Only before the pickup, and only when we know exactly where the pickup is.
    const pickup = b?.origin_coords as { lat?: number; lng?: number } | null;
    if (!b || b.status !== "confirmed" || !b.scheduled_at || typeof pickup?.lat !== "number" || typeof pickup?.lng !== "number") {
      return { checked: false };
    }
    const metersFromPickup = distanceMeters({ lat: loc.lat, lng: loc.lng }, { lat: pickup.lat, lng: pickup.lng });
    const marks = (await arrivalMarks(db, [b.id])).get(b.id);
    if (marks?.arrived_at) {
      // Already at the pickup once: not late, nothing to estimate. Left without starting the trip? Remind the driver.
      const nudged = pickupNudgeDue({ status: b.status, arrivedAt: marks.arrived_at, nudgedAt: marks.pickup_nudge_at, metersFromPickup })
        ? await nudgeDriver(db, b.id, driverId)
        : false;
      return { checked: false, arrived: true, nudged };
    }
    const pickupMs = new Date(b.scheduled_at).getTime();
    // Each check costs a Google traffic request: every 5 minutes in the last hour, every 10 before that.
    const every = pickupMs - now <= 60 * 60000 ? 5 * 60000 : 10 * 60000;
    if (loc.eta_checked_at && now - new Date(loc.eta_checked_at).getTime() < every - 15000) return { checked: false };

    const road = await trafficRoute({ lat: loc.lat, lng: loc.lng }, { lat: pickup.lat, lng: pickup.lng });
    const minutes = road?.minutes ?? null;
    if (minutes === null) {
      await db.from("driver_locations").update({ eta_checked_at: new Date(now).toISOString() }).eq("driver_id", driverId);
      return { checked: false };
    }
    const etaMs = now + minutes * 60000;
    const lateMin = Math.round((etaMs - pickupMs) / 60000);
    const etaFields = { eta_at: new Date(etaMs).toISOString(), late_min: lateMin, eta_checked_at: new Date(now).toISOString() };
    // The road to the pickup for the live map's line (same Google answer, no extra request).
    const etaRoute = road?.polyline ? { polyline: road.polyline, to: { lat: pickup.lat, lng: pickup.lng } } : null;
    const saved = await db.from("driver_locations").update({ ...etaFields, eta_route: etaRoute }).eq("driver_id", driverId);
    // Safety net for the minutes between a deploy and its database update (migration 0076):
    // the arrival estimate is never lost because the line's column isn't there yet.
    if (saved.error && /eta_route/.test(saved.error.message ?? "")) {
      await db.from("driver_locations").update(etaFields).eq("driver_id", driverId);
    }

    let alerted = false;
    if (lateAlertDue({ lateMin, alreadyAlerted: Boolean(b.late_alert_at), arrivedAt: null, metersFromPickup })) {
      alerted = true;
      const positionAge = Math.round((now - new Date(loc.recorded_at).getTime()) / 60000);
      await alertTeam(db, { ...b, driverId }, "late_driver", { lateMin }, `CONDUCTOR ATRASADO: ${b.booking_ref} · unos ${lateMin} min tarde`, [
        `El conductor está a unos ${minutes} minutos de la recogida con el tráfico actual y llegaría unos ${lateMin} minutos tarde.`,
        positionAge > 10 ? `Su última ubicación es de hace ${positionAge} minutos (estacionado, sin señal o la app dejó de compartir).` : "",
      ]);
    }
    return { checked: true, lateMin, alerted };
  } catch (e) {
    console.error("[eta]", e);
    return { checked: false };
  }
}
