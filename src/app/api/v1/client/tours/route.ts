import { QuoteError, tourQuotes } from "@/lib/appQuote";
import { localizeServerMessage } from "@/lib/serverMessagesEs";
import { json } from "../../shared";

/** GET ?date=YYYY-MM-DD&pax=2&lang=es → day tours with the total for this group and date. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const lang = url.searchParams.get("lang") === "es" ? "es" : "en";
  try {
    return json({ ok: true, ...(await tourQuotes(url.searchParams.get("date") ?? "", Number(url.searchParams.get("pax")), lang)) });
  } catch (e) {
    if (e instanceof QuoteError) return json({ ok: false, error: localizeServerMessage(e.message, lang) }, 400);
    console.error("[app tours]", e);
    return json({ ok: false, error: localizeServerMessage("We couldn't load the tours. Please try again.", lang) }, 500);
  }
}
