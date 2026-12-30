/**
 * Where a tap on the Explore rides card leads (2026-12-30).
 *
 * Once the traveller has a drop-off, "Plan your ride" (BookWhere, with the "Popular from SJO"
 * list) is skipped: they land on the vehicles (BookRide) with "Date, time and travellers"
 * (BookWhen) open on top, so they set the day first and see the vehicles when they tap Done.
 * "Plan your ride" opens only when there is no drop-off yet (from a vehicle card) or when they
 * ask to change the route (the From field or "Change route").
 * No imports, so `npm run test:traveller-app` runs it directly in Node.
 */

/** What was tapped: the To field ("Where to?"), the From field, "Change route", or a vehicle type card. */
export type ExploreTap = "to" | "from" | "change" | "vehicle";

/** Where to go: the drop-off search, "Plan your ride", or the vehicles with the date panel on top. */
export type ExploreStep = "search-to" | "where" | "ride-when";

interface Route {
  from: { id: string } | null;
  to: { id: string } | null;
}

/** A pickup and a drop-off are chosen, so the vehicles can be priced. */
const hasRoute = (s: Route): boolean => Boolean(s.from && s.to);

export function nextFromExplore(state: Route, tapped: ExploreTap): ExploreStep {
  if (tapped === "from" || tapped === "change") return "where";
  if (tapped === "to" && !state.to) return "search-to";
  // A drop-off without a pickup (no default pickup) still needs "Plan your ride" to set it.
  return hasRoute(state) ? "ride-when" : "where";
}

/** After the drop-off is picked in the search opened from Explore. */
export function nextAfterDropOff(state: Route): ExploreStep {
  return hasRoute(state) ? "ride-when" : "where";
}
