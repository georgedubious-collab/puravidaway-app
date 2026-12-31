/**
 * What a booking is called in an email or a push: "Pickup → Drop-off" for a ride, the tour's name
 * for a day tour (a tour has no origin or destination, so a route would print as " → "). Always in
 * the reader's language. One helper so no message builds an empty route for a tour.
 *
 * Pure (no database, no sending): `npm run test:crm` checks it.
 */
import { bookedItemName } from "./catalog";
import { localizeCatalog, placeNameFor } from "./catalogEs";
import type { CatalogData } from "./catalogModel";
import type { PublicLang } from "./publicLang";

export interface BookingWhatRow {
  service_type: string | null;
  catalog_item_id?: string | null;
  origin: string | null;
  destination: string | null;
}

/** The booked tour's name in English and Spanish; "" when the catalog no longer has it. */
export function tourNames(catalog: CatalogData, catalogItemId: string | null | undefined): { en: string; es: string } {
  const name = (l: PublicLang) => bookedItemName(localizeCatalog(catalog, l).dayTours, catalogItemId, l) ?? "";
  return { en: name("en"), es: name("es") };
}

/** The route (ride) or the tour's name, in `lang`. Never an empty route, never an internal id. */
export function bookingWhat(b: BookingWhatRow, catalog: CatalogData, lang: PublicLang): string {
  if (b.service_type === "transfer") return `${placeNameFor(b.origin, lang)} → ${placeNameFor(b.destination, lang)}`;
  return tourNames(catalog, b.catalog_item_id)[lang] || "Tour";
}
