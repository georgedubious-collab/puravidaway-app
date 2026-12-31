import "server-only";
import { revalidateTag } from "next/cache";

/** Cache tag of the per-day ride counts behind busy-day pricing (src/lib/catalogSource.ts). */
export const DEMAND_TAG = "demand";

/**
 * A booking was made, paid, posted, confirmed, cancelled or moved to another day: count the
 * day's rides again on the next price shown, so the day's fill level (src/lib/demandPricing.ts)
 * stays current. Never throws: refreshing a price cache must not fail a booking or a payment
 * (the counts are also re-read every few minutes on their own).
 */
export function refreshDemand(): void {
  try {
    revalidateTag(DEMAND_TAG, { expire: 0 });
  } catch (e) {
    console.warn("[busy-day pricing] ride counts not refreshed now; they refresh by themselves within minutes:", (e as Error)?.message ?? e);
  }
}
