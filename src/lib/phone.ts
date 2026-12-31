/**
 * Phone numbers typed on the website: a country code picked from a short list plus the number
 * (src/components/PhoneField.tsx), joined here the same way in the browser and on the server.
 * Plain functions, so `npm run test:auth-code` checks them. No library (Jorge, 2026-12-31).
 *
 * - Travellers: the phone is optional and so is the code (email is their contact); a number
 *   typed without a code is kept as typed, like before.
 * - Drivers ("Drive with us" and the driver portal): Costa Rica +506 is preselected and the number
 *   must end up in international form (+506 8888 8888), so the team can open WhatsApp with it.
 * - A number typed with its own "+" (or "00") is kept as typed, whatever code is picked.
 */

/** Costa Rica first, then the countries most travellers and drivers come from. */
export const PHONE_COUNTRIES: readonly { code: string; en: string; es: string }[] = [
  { code: "+506", en: "Costa Rica", es: "Costa Rica" },
  { code: "+1", en: "US / Canada", es: "EE. UU. / Canadá" },
  { code: "+52", en: "Mexico", es: "México" },
  { code: "+44", en: "UK", es: "Reino Unido" },
  { code: "+49", en: "Germany", es: "Alemania" },
  { code: "+33", en: "France", es: "Francia" },
  { code: "+34", en: "Spain", es: "España" },
  { code: "+31", en: "Netherlands", es: "Países Bajos" },
  { code: "+39", en: "Italy", es: "Italia" },
  { code: "+41", en: "Switzerland", es: "Suiza" },
  { code: "+57", en: "Colombia", es: "Colombia" },
  { code: "+54", en: "Argentina", es: "Argentina" },
  { code: "+55", en: "Brazil", es: "Brasil" },
  { code: "+507", en: "Panama", es: "Panamá" },
  { code: "+505", en: "Nicaragua", es: "Nicaragua" },
  { code: "+972", en: "Israel", es: "Israel" },
  { code: "+61", en: "Australia", es: "Australia" },
];

/** The picker's "Other" choice: the person types the whole number, with its own "+". */
export const OTHER_CODE = "other";

/** The form field that carries the picked code next to a phone field called `name`. */
export const codeField = (name: string) => `${name}_code`;

const known = (code: unknown): string | null =>
  typeof code === "string" && PHONE_COUNTRIES.some((c) => c.code === code) ? code : null;

/**
 * The picked code + the typed number → the number to save. Empty when nothing was typed.
 * "+44 7700 900123" or "0044 7700 900123" typed: kept (00 becomes +). No code or "Other": as typed.
 */
export function joinPhone(code: unknown, typed: unknown): string {
  const n = typeof typed === "string" ? typed.trim().replace(/\s+/g, " ") : "";
  if (!n) return "";
  if (n.startsWith("+")) return n;
  if (n.startsWith("00")) return `+${n.slice(2).trim()}`;
  const c = known(code);
  return c ? `${c} ${n}` : n;
}

/**
 * A saved number → what the picker shows when editing it: a known code and the rest, "Other"
 * for an unknown "+" code, and the fallback code for a number saved without one (older
 * driver numbers like "8888 8888" keep working and are saved as +506 the next time).
 */
export function splitPhone(saved: string | null | undefined, fallback: string): { code: string; number: string } {
  const s = (saved ?? "").trim();
  if (!s) return { code: fallback, number: "" };
  if (!s.startsWith("+")) return { code: fallback, number: s };
  // Longest code first, so +506 wins over a shorter code that starts the same way.
  const match = [...PHONE_COUNTRIES].sort((a, b) => b.code.length - a.code.length).find((c) => s.startsWith(c.code));
  const rest = match ? s.slice(match.code.length).trim() : "";
  return match && rest ? { code: match.code, number: rest } : { code: OTHER_CODE, number: s };
}

/** International form: starts with "+" and has 8 to 15 digits (a driver's WhatsApp number). */
export function isInternationalPhone(phone: string): boolean {
  const digits = phone.replace(/\D/g, "");
  return phone.startsWith("+") && digits.length >= 8 && digits.length <= 15;
}

/** A traveller's optional number: empty is fine; otherwise at least 7 digits and at most 30 characters. */
export function travellerPhoneOk(phone: string): boolean {
  return phone === "" || (phone.replace(/\D/g, "").length >= 7 && phone.length <= 30);
}
