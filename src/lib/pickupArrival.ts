/**
 * Arrival at the pickup (Jorge, 2026-12-30, first live test). A driver picked up his travellers
 * and drove off without tapping "Voy en camino" or "Cliente recogido"; the lateness check measured
 * the drive from his moving car BACK to the hotel and told the team he was 40 minutes late.
 *
 * The database stamps bookings.arrived_at the first time the driver's reported position is within
 * ARRIVED_RADIUS_M of the pickup point before the trip starts (report_location(), migration 0075).
 * From then on the driver is not late: no late alert, no "X min tarde", no arrival estimate. If the
 * car then moves more than LEFT_PICKUP_M away with the trip still not started, the DRIVER gets one
 * reminder to tap "Cliente recogido" (never the team), and /admin/live shows a neutral hint.
 *
 * Plain TypeScript, no imports, so `npm run test:alerts` runs it with Node.
 */

/** The team is alerted when the driver would arrive more than this many minutes late. */
export const LATE_ALERT_MIN = 20;
/** Within this distance of the pickup point the driver has arrived (same number in migration 0075). */
export const ARRIVED_RADIUS_M = 300;
/** Farther than this from the pickup after arriving, the driver has probably left with the client. */
export const LEFT_PICKUP_M = 1000;
/** Faster than this (m/s, about 4 km/h) the car is moving. */
export const MOVING_MPS = 1;

export interface Point {
  lat: number;
  lng: number;
}

const usable = (p: Point | null | undefined): p is Point =>
  Boolean(p) && Number.isFinite(p!.lat) && Number.isFinite(p!.lng) && Math.abs(p!.lat) <= 90 && Math.abs(p!.lng) <= 180;

/** Metres between two points (haversine, the same formula as distance_m() in the database), or null. */
export function distanceMeters(a: Point | null | undefined, b: Point | null | undefined): number | null {
  if (!usable(a) || !usable(b)) return null;
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Should the team get the late-driver alert? Only when the estimate says more than LATE_ALERT_MIN
 * late, it wasn't sent before, the driver has never been at the pickup for this trip, and the car
 * isn't standing at the pickup right now.
 */
export function lateAlertDue(f: { lateMin: number; alreadyAlerted: boolean; arrivedAt: string | null | undefined; metersFromPickup: number | null }): boolean {
  if (f.alreadyAlerted || f.arrivedAt) return false;
  if (f.metersFromPickup != null && f.metersFromPickup <= ARRIVED_RADIUS_M) return false;
  return f.lateMin > LATE_ALERT_MIN;
}

export type PickupProgress = "heading" | "at_pickup" | "left_with_client" | "started";

/**
 * Where a trip stands around its pickup, for /admin/live:
 *   "heading"          — confirmed, the driver hasn't been at the pickup yet (estimates apply);
 *   "at_pickup"        — the driver arrived ("Llegó a la recogida 8:41 a. m.");
 *   "left_with_client" — arrived, and the car is now more than 1 km away and moving while the trip
 *                        is still not started: "Cliente recogido" was probably forgotten;
 *   "started"          — anything that isn't a confirmed trip.
 */
export function pickupProgress(f: { status: string; arrivedAt: string | null | undefined; metersFromPickup: number | null; speedMps: number | null | undefined }): PickupProgress {
  if (f.status !== "confirmed") return "started";
  if (!f.arrivedAt) return "heading";
  const away = f.metersFromPickup != null && f.metersFromPickup > LEFT_PICKUP_M;
  return away && (f.speedMps ?? 0) > MOVING_MPS ? "left_with_client" : "at_pickup";
}

/** One reminder to the driver: arrived, trip not started, car more than 1 km from the pickup. */
export function pickupNudgeDue(f: { status: string; arrivedAt: string | null | undefined; nudgedAt: string | null | undefined; metersFromPickup: number | null }): boolean {
  return f.status === "confirmed" && Boolean(f.arrivedAt) && !f.nudgedAt && f.metersFromPickup != null && f.metersFromPickup > LEFT_PICKUP_M;
}

/** The reminder's text: Spanish unless the driver uses the app in English (profiles.app_lang). */
export function pickupNudgeText(lang: "es" | "en"): { title: string; body: string } {
  return lang === "en"
    ? { title: "Trip not started yet", body: "Have you picked up your client? Tap “Client picked up” to start the trip." }
    : { title: "Viaje sin iniciar", body: "¿Ya recogió a su cliente? Toque «Cliente recogido» para iniciar el viaje." };
}
