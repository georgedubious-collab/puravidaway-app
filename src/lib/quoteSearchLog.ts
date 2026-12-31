import "server-only";
import { isValidYmd } from "./dates";
import { createSupabaseAdminClient } from "./supabase/admin";

/**
 * Count one price quote for a town pair and travel date (quote_search_counts, migration 0077):
 * data for demand-based pricing later (docs/PRICING.md §4.6). Numbers only: the two towns (a
 * typed hotel counts as its nearest town) and the date asked for; no person, no IP, no place
 * name. Never throws and is run after the answer has been sent, so a quote is never slowed
 * down or failed by it.
 */
export async function logQuoteSearch(originHub: string, destinationHub: string, travelDate: string): Promise<void> {
  try {
    if (!originHub || !destinationHub || !isValidYmd(travelDate)) return;
    const db = createSupabaseAdminClient();
    if (!db) return;
    const { error } = await db.rpc("log_quote_search", { p_origin: originHub, p_destination: destinationHub, p_travel_date: travelDate });
    if (error) console.warn("[quote count]", error.message);
  } catch (e) {
    console.warn("[quote count]", (e as Error)?.message ?? e);
  }
}
