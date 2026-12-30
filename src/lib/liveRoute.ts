import "server-only";
import { roadPolyline } from "./googleMaps";
import { coordsOf, storedLine, type LatLng } from "./liveMap";
import { createSupabaseAdminClient } from "./supabase/admin";

/**
 * The live map's pickup → drop-off line (Jorge, 2026-12-30), looked up once per booking and kept
 * in bookings.road_route (migration 0076): { polyline, from, to } for the pickup and drop-off it
 * was made for. A new pickup or drop-off makes it stale and it is looked up again. Google bills it
 * at its cheapest rate (Essentials, no traffic), so a booking costs well under one US cent.
 *
 * When Google gives no road, { failed_at, from, to } is kept instead and the lookup waits
 * RETRY_AFTER_MS before trying again, so a page that refreshes every 20 seconds never repeats it.
 */
const RETRY_AFTER_MS = 6 * 3600000;

export interface RouteBooking {
  id: string;
  origin_coords?: unknown;
  destination_coords?: unknown;
  road_route?: unknown;
}

function failedRecently(raw: unknown, from: LatLng, to: LatLng, nowMs: number): boolean {
  if (!raw || typeof raw !== "object") return false;
  const r = raw as { failed_at?: unknown; from?: unknown; to?: unknown };
  if (typeof r.failed_at !== "string") return false;
  const same = storedLine({ polyline: "x", from: r.from, to: r.to }, to, from) !== null;
  return same && nowMs - new Date(r.failed_at).getTime() < RETRY_AFTER_MS;
}

/**
 * The pickup → drop-off line for each booking (encoded polyline), looking up and saving the
 * missing ones. Bookings without both places get null. Never throws: a failure means no line.
 */
export async function pickupToDropoffLines(bookings: readonly RouteBooking[], nowMs: number): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const db = createSupabaseAdminClient();
  await Promise.all(
    bookings.map(async (b) => {
      const from = coordsOf(b.origin_coords);
      const to = coordsOf(b.destination_coords);
      // No column yet (before migration 0076 runs): no line, and no lookup that couldn't be saved.
      if (!from || !to || !("road_route" in b)) return out.set(b.id, null);
      const have = storedLine(b.road_route, to, from);
      if (have) return out.set(b.id, have);
      if (!db || failedRecently(b.road_route, from, to, nowMs)) return out.set(b.id, null);
      try {
        const polyline = await roadPolyline(from, to);
        const value = polyline ? { polyline, from, to } : { failed_at: new Date(nowMs).toISOString(), from, to };
        // Only the line is written; a missing column (before migration 0076 runs) just means no line.
        await db.from("bookings").update({ road_route: value }).eq("id", b.id);
        out.set(b.id, polyline);
      } catch (e) {
        console.error("[live route]", (e as Error).message);
        out.set(b.id, null);
      }
    }),
  );
  return out;
}
