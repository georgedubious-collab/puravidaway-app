/**
 * What a traveller can ask for on a ride, and how that compares with what a
 * driver and vehicle offer. Extras are free requests for now (pricing them is
 * an open decision, docs/PROJECT.md §9).
 */

export type DriverLanguage = "english" | "spanish_ok";

export interface RidePrefs {
  /** "english": English-speaking driver. "spanish_ok": Spanish or basic English is fine. */
  language: DriverLanguage;
  wifi: boolean;
  stroller: boolean;
  /** Baby / child seats needed (0–4). */
  childSeats: number;
  /** Booster seats for older children (0–4). Older apps don't send it. */
  boosters?: number;
  pets: boolean;
  /**
   * "Electric vehicle, if available": a free request, never a guarantee and never a
   * different price. Older apps don't send it.
   */
  electric?: boolean;
}

export const DEFAULT_PREFS: RidePrefs = { language: "english", wifi: false, stroller: false, childSeats: 0, pets: false };

export const LANGUAGE_LABEL: Record<DriverLanguage, string> = {
  english: "English-speaking driver",
  spanish_ok: "Spanish or basic English is fine",
};

export const ENGLISH_LEVEL_LABEL: Record<"fluent" | "basic", string> = {
  fluent: "Speaks English",
  basic: "Spanish · basic English",
};

export function parsePrefs(raw: unknown): RidePrefs | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.language !== "english" && o.language !== "spanish_ok") return null;
  if (typeof o.wifi !== "boolean" || typeof o.stroller !== "boolean" || typeof o.pets !== "boolean") return null;
  if (!Number.isInteger(o.childSeats) || (o.childSeats as number) < 0 || (o.childSeats as number) > 4) return null;
  const boosters = o.boosters == null ? 0 : o.boosters;
  if (typeof boosters !== "number" || !Number.isInteger(boosters) || boosters < 0 || boosters > 4) return null;
  if (o.electric != null && typeof o.electric !== "boolean") return null;
  return {
    language: o.language,
    wifi: o.wifi,
    stroller: o.stroller,
    childSeats: o.childSeats as number,
    ...(boosters ? { boosters } : {}),
    pets: o.pets,
    ...(o.electric === true ? { electric: true } : {}),
  };
}

/** Short words for summaries ("Wi-Fi · 2 child seats · pet"). */
/** Spanish words for the team pages and driver portal. */
export const ENGLISH_LEVEL_LABEL_ES: Record<"fluent" | "basic", string> = {
  fluent: "Habla inglés",
  basic: "Español · inglés básico",
};

export function englishLevelLabel(level: "fluent" | "basic", lang: "en" | "es" = "en"): string {
  return (lang === "es" ? ENGLISH_LEVEL_LABEL_ES : ENGLISH_LEVEL_LABEL)[level];
}

/** Short words for summaries ("Wi-Fi · 2 child seats · pet"). */
export function prefsSummary(p: Partial<RidePrefs> | null | undefined, lang: "en" | "es" = "en"): string[] {
  if (!p) return [];
  const es = lang === "es";
  const out: string[] = [];
  if (p.language === "english") out.push(es ? "Conductor que habla inglés" : "English-speaking driver");
  if (p.language === "spanish_ok") out.push(es ? "Español / inglés básico está bien" : "Spanish / basic English OK");
  if (p.wifi) out.push("Wi-Fi");
  if (p.stroller) out.push(es ? "coche de bebé" : "stroller");
  if (p.childSeats)
    out.push(
      es
        ? `${p.childSeats} asiento${p.childSeats > 1 ? "s" : ""} para niños`
        : `${p.childSeats} child seat${p.childSeats > 1 ? "s" : ""}`,
    );
  if (p.boosters)
    out.push(es ? `${p.boosters} booster${p.boosters > 1 ? "s" : ""} (asiento elevador)` : `${p.boosters} booster seat${p.boosters > 1 ? "s" : ""}`);
  if (p.pets) out.push(es ? "viaja con una mascota" : "travelling with a pet");
  if (p.electric) out.push(es ? "vehículo eléctrico, si hay disponible" : "electric vehicle, if available");
  return out;
}

/** What the assigned driver / vehicle doesn't cover, for the admin's dispatch warning. */
export function prefMismatches(
  p: Partial<RidePrefs> | null | undefined,
  driver: { english_level: "fluent" | "basic" | null },
  vehicle: { has_wifi: boolean; child_seats: number; stroller_space: boolean; pet_friendly: boolean; is_electric?: boolean | null },
  lang: "en" | "es" = "en",
): string[] {
  if (!p) return [];
  const es = lang === "es";
  const out: string[] = [];
  if (p.language === "english" && driver.english_level !== "fluent")
    out.push(es ? "el conductor no habla inglés" : "not an English-speaking driver");
  if (p.wifi && !vehicle.has_wifi) out.push(es ? "sin Wi-Fi" : "no Wi-Fi");
  if (p.childSeats && vehicle.child_seats < p.childSeats)
    out.push(es ? `solo ${vehicle.child_seats} asiento(s) para niños` : `only ${vehicle.child_seats} child seat(s)`);
  if (p.stroller && !vehicle.stroller_space) out.push(es ? "sin espacio indicado para coche de bebé" : "no stroller space listed");
  if (p.pets && !vehicle.pet_friendly) out.push(es ? "no acepta mascotas" : "not pet friendly");
  // A request, not a promise: the team may still assign this vehicle, it just sees the gap.
  if (p.electric && !vehicle.is_electric) out.push(es ? "no es eléctrico" : "not electric");
  return out;
}

// "puravidavans.net", "mytours.travel/book": the domain endings the chat filter hides
// (src/lib/contactFilter.ts TLDS). Mirrors migration 0067.
const WEBSITE =
  /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|cr|io|me|co|info|biz|app|us|ca|uk|es|de|fr|nl|ly|gl|link|site|online|travel|tours|store|shop|xyz|ws|tv|club)\b/i;

/**
 * Phone numbers, emails or links in text meant for travellers or drivers.
 * Mirrors public.no_contact_details() in the database.
 */
export function hasContactDetails(t: string): boolean {
  if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(t)) return true; // email
  if (/(https?:\/\/|www\.|\.com\b|\.cr\b|wa\.me|\bdot\s+com\b)/i.test(t)) return true; // links
  if (WEBSITE.test(t)) return true; // a website on any common domain (same list chat hides)
  if (/\b(gmail|hotmail|yahoo|outlook|icloud|proton)\b/i.test(t)) return true; // email providers
  if (/(^|\s)@[a-z0-9_.]{3,}/i.test(t)) return true; // social handles
  const cleaned = t
    .replace(/(19|20)\d{2}\s*[-–]\s*(19|20)\d{2}/g, "") // year ranges
    .replace(/\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/g, "") // dates
    .replace(/(?<=\d)[ ().+_/,-]+(?=\d)/g, "");
  return /\d{8,}/.test(cleaned); // phone numbers
}
