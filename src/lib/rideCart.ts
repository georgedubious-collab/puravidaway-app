/**
 * Putting a ride from the ride builder into the trip (the "Continue" button, 2026-12-30).
 *
 * Continue adds the ride and opens the checkout, and the traveller may come back, add a stop or
 * pick another vehicle and press it again. So the trip never gets the same ride twice: a ride
 * with the same pickup, drop-off and date as one already in the trip IS that ride, and is updated
 * in place (same id, the new price and choices). A different pickup, drop-off or date is a new
 * ride (a return trip, the next leg). Tested in scripts/test-ride-cart.mjs.
 */
import type { CartItem } from "./cart";

/** "hub:SJO>ChIJ…@2027-01-10": pickup, drop-off (typed place by its Google id) and date. Null for anything but a ride. */
export function rideSlotKey(item: CartItem): string | null {
  const s = item.spec;
  if (item.kind !== "transfer" || s?.kind !== "transfer") return null;
  const from = s.originPlace?.id ?? `hub:${s.origin}`;
  const to = s.destinationPlace?.id ?? `hub:${s.destination}`;
  return `${from}>${to}@${item.date}`;
}

export type RideSaveResult = "added" | "updated" | "unchanged";

/** Same text, price and choices (the id aside); key order does not matter. */
function sameRide(a: CartItem, b: CartItem): boolean {
  return stable({ ...a, id: "" }) === stable({ ...b, id: "" });
}

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    const entries = Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${stable(x)}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

/**
 * The trip after saving `ride`: added at the end, updated in place (the last ride in the same
 * slot keeps its id and position), or unchanged (the same array back) when nothing differs.
 */
export function saveRide(items: CartItem[], ride: CartItem): { items: CartItem[]; result: RideSaveResult; id: string } {
  const key = rideSlotKey(ride);
  let at = -1;
  if (key) items.forEach((x, i) => (rideSlotKey(x) === key ? (at = i) : undefined));
  if (at < 0) return { items: [...items, ride], result: "added", id: ride.id };
  const old = items[at];
  const next: CartItem = { ...ride, id: old.id };
  if (sameRide(old, next)) return { items, result: "unchanged", id: old.id };
  return { items: items.map((x, i) => (i === at ? next : x)), result: "updated", id: old.id };
}
