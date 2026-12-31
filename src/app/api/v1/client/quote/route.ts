import { after } from "next/server";
import { QuoteError, rideQuote } from "@/lib/appQuote";
import { logQuoteSearch } from "@/lib/quoteSearchLog";
import { localizeServerMessage } from "@/lib/serverMessagesEs";
import { json } from "../../shared";

/**
 * POST { from, to, date, time?, pax, stopIds?, customStops?, lang? } → vehicles with exact totals, the stops on this
 * route and the route itself. `customStops` are the traveller's own stops, [{ id, label, minutes }]
 * (src/lib/customStops.ts): priced by the server and returned in `quote.custom`. `time` is the pickup time "HH:MM" in Costa Rica time: at night
 * the totals include the night premium (`quote.night`). App builds from before night pickups
 * send no time and get the daytime price, as before (they can't choose a night hour). `from` / `to` are "hub:SJO" or a Google place id from
 * /api/places/suggest + /api/places/lookup. Public, like the website's price display.
 */
export async function POST(req: Request) {
  const b = ((await req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
  // Errors in the app's language, like its prices and names.
  const lang = b.lang === "es" ? "es" : "en";
  try {
    const quote = await rideQuote({
      from: String(b.from ?? ""),
      to: String(b.to ?? ""),
      date: String(b.date ?? ""),
      time: typeof b.time === "string" ? b.time : null,
      pax: Number(b.pax),
      stopIds: Array.isArray(b.stopIds) ? b.stopIds.slice(0, 10).map(String) : [],
      // The traveller's own stops ("Add your own stop"); app builds from before 2026-11-12 send none.
      customStops: Array.isArray(b.customStops) ? b.customStops : undefined,
      lang,
    });
    // Count the quote (towns + travel date only) once the answer is on its way; never fails it.
    try {
      after(() => logQuoteSearch(quote.base.origin, quote.base.destination, String(b.date ?? "")));
    } catch {
      /* counting is optional */
    }
    return json({ ok: true, quote });
  } catch (e) {
    if (e instanceof QuoteError) return json({ ok: false, error: localizeServerMessage(e.message, lang) }, 400);
    console.error("[app quote]", e);
    return json({ ok: false, error: localizeServerMessage("We couldn't price that ride. Please try again.", lang) }, 500);
  }
}
