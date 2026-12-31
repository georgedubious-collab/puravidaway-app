import "server-only";
import { getCatalog } from "./catalogSource";
import { formatScheduledAt, formatScheduledAtFor, scheduledParts } from "./dates";
import { SITE_URL, sendEmail } from "./email";
import { jobAlertEmail, jobAlertPush } from "./jobAlertText";
import { townName, townOf } from "./matching";
import { placeLocality } from "./placeLabel";
import { sendPush } from "./push";
import { createSupabaseAdminClient } from "./supabase/admin";
import { driverCanServe } from "./vehicleEligibility";

/** At most this many drivers are emailed per job (alphabetical beyond drivers based at the pickup). */
const MAX_RECIPIENTS = 60;

/**
 * Email approved drivers that a job is open on the board (a booking moved to
 * "Open for drivers"). The email has what the job board shows: town-to-town
 * route (a typed place's real town, src/lib/placeLabel.ts), pickup time, travellers and the suggested payout. Never the client's
 * price, name or exact address. Drivers based in the pickup town are emailed
 * first and told it starts in their area. Only drivers with an approved vehicle of the
 * right category AND with enough seats are told (same rule as the job board, so nobody
 * is alerted about a job they cannot see). Never throws.
 */
export async function notifyDriversOfJobs(bookingIds: string[]): Promise<void> {
  try {
    const db = createSupabaseAdminClient();
    if (!db || bookingIds.length === 0) return;
    const [{ data: jobs }, { data: drivers }, catalog] = await Promise.all([
      db
        .from("bookings")
        .select("id, booking_ref, service_type, catalog_item_id, origin, destination, origin_coords, destination_coords, scheduled_at, passenger_count, driver_payout, status, vehicle_class")
        .in("id", bookingIds)
        .eq("status", "pending_bids")
        .not("driver_payout", "is", null),
      db.from("drivers").select("id, home_hub, profiles!drivers_id_fkey(full_name, email, role, app_lang), driver_vehicles(status, vehicle_class, passenger_capacity)").eq("kyc_status", "approved"),
      getCatalog(),
    ]);
    if (!jobs?.length || !drivers?.length) return;
    type D = { id: string; home_hub: string | null; driver_vehicles: { status: string; vehicle_class: string | null; passenger_capacity: number | null }[] | null; profiles: { full_name: string | null; email: string | null; role: string; app_lang: string | null } | null };
    const list = (drivers as unknown as D[]).filter((d) => d.profiles?.email && d.profiles.role === "driver");

    const { data: blocked } = await db.from("driver_unavailable").select("driver_id, day").in("driver_id", list.map((d) => d.id));
    for (const j of jobs) {
      // Drivers who blocked that day (Costa Rica date) aren't told about the job.
      const day = scheduledParts(j.scheduled_at)?.ymd;
      const off = new Set((blocked ?? []).filter((u) => u.day === day).map((u) => u.driver_id as string));
      // Only drivers with ONE approved vehicle that can take this job: right category and enough
      // seats (the job board's rule, src/lib/vehicleEligibility.ts and driver_jobs() in migration
      // 0039). Untagged vehicles and day tours are not filtered by category, only by seats.
      const available = list.filter((d) => !off.has(d.id) && driverCanServe(d.driver_vehicles ?? [], j.vehicle_class, j.passenger_count));
      const from = townOf(j.origin, j.origin_coords);
      const to = townOf(j.destination, j.destination_coords);
      const what =
        j.service_type === "transfer"
          ? `${placeLocality(j.origin, j.origin_coords) ?? townName(from ?? j.origin)} → ${placeLocality(j.destination, j.destination_coords) ?? townName(to ?? j.destination)}`
          : (catalog.dayTours.find((t) => t.id === j.catalog_item_id)?.name ?? "Day tour");
      const when = formatScheduledAt(j.scheduled_at);
      const whenEs = formatScheduledAtFor(j.scheduled_at, "es");
      // The exact payout (cents included): the same amount the board, the trip and the earnings show.
      const payout = Number(j.driver_payout);
      const pax = j.passenger_count ?? 1;
      const whatEs =
        j.service_type === "transfer"
          ? `${placeLocality(j.origin, j.origin_coords) ?? townName(from ?? j.origin, "es")} → ${placeLocality(j.destination, j.destination_coords) ?? townName(to ?? j.destination, "es")}`
          : (catalog.dayTours.find((t) => t.id === j.catalog_item_id)?.name ?? "Tour de un día");
      // Push to every approved driver's phone (driver app), then email as the backup. Both in the
      // driver's app language: Spanish unless they switched the app to English (src/lib/jobAlertText.ts).
      const inEnglish = available.filter((d) => d.profiles?.app_lang === "en").map((d) => d.id);
      const inSpanish = available.filter((d) => d.profiles?.app_lang !== "en").map((d) => d.id);
      const data = { screen: "job", id: j.id };
      await sendPush(inSpanish, { ...jobAlertPush({ lang: "es", what: whatEs, when: whenEs, pax, payout }), data }, "driver");
      await sendPush(inEnglish, { ...jobAlertPush({ lang: "en", what, when, pax, payout }), data }, "driver");
      const sorted = [...available].sort((a, b) => Number(b.home_hub === from) - Number(a.home_hub === from)).slice(0, MAX_RECIPIENTS);
      for (const d of sorted) {
        const lang = d.profiles?.app_lang === "en" ? "en" : "es";
        const mail = jobAlertEmail({
          lang,
          first: (d.profiles!.full_name ?? "").split(" ")[0],
          what: lang === "en" ? what : whatEs,
          when: lang === "en" ? when : whenEs,
          pax,
          payout,
          near: Boolean(d.home_hub && d.home_hub === from),
        });
        await sendEmail({
          to: d.profiles!.email!,
          subject: mail.subject,
          lines: mail.lines,
          button: { label: mail.button, url: `${SITE_URL}/driver/jobs` },
          lang,
        });
      }
    }
  } catch (e) {
    console.error("[job alerts]", e);
  }
}
