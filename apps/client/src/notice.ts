/**
 * Minimum notice for online bookings (Jorge, 2026-12-19): a pickup booked on the website or in
 * the traveller app must be at least 6 hours away, in Costa Rica time (UTC−6 all year, no
 * daylight saving). Shorter notice goes through WhatsApp, where the team can still enter the
 * ride by hand (/admin/bookings/new is not limited).
 *
 * Used by the server (src/app/trip/actions.ts) and the website's date and time pickers. The
 * traveller app keeps an exact copy in apps/client/src/notice.ts; scripts/test-booking-notice.mjs
 * checks both give the same answers. No imports, so the copy stays a plain copy.
 */

export const MIN_NOTICE_HOURS = 6;

const HOUR_MS = 3_600_000;
const CR_OFFSET_MS = 6 * HOUR_MS;

/** A Costa Rica date ("YYYY-MM-DD") and time ("HH:MM") as milliseconds since 1970 (NaN if malformed). */
export function costaRicaMs(ymd: string, hhmm: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || !/^\d{2}:\d{2}$/.test(hhmm)) return NaN;
  return Date.parse(ymd + "T" + hhmm + ":00-06:00");
}

/** True when this pickup is less than MIN_NOTICE_HOURS from now (or can't be read). Exactly 6 h is fine. */
export function isTooSoon(ymd: string, hhmm: string, nowMs: number): boolean {
  const at = costaRicaMs(ymd, hhmm);
  return Number.isNaN(at) || at < nowMs + MIN_NOTICE_HOURS * HOUR_MS;
}

/** True when this Costa Rica day ("YYYY-MM-DD") is already over (before today in Costa Rica). */
export function isPastDay(ymd: string, nowMs: number): boolean {
  return ymd < new Date(nowMs - CR_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * What the server refuses for short notice: a pickup less than MIN_NOTICE_HOURS away on today or
 * a later day. A past day is left to the server's own "One of the dates is in the past" message.
 */
export function noticeRefuses(ymd: string, hhmm: string, nowMs: number): boolean {
  return !isPastDay(ymd, nowMs) && isTooSoon(ymd, hhmm, nowMs);
}

/** The pickup times on this day that can still be booked online. */
export function bookableTimes(ymd: string, times: readonly string[], nowMs: number): string[] {
  return times.filter((t) => !isTooSoon(ymd, t, nowMs));
}

/**
 * The first day that still has a bookable time among `times` (every pickup time for rides,
 * just the fixed start time for day tours).
 */
export function firstBookableDate(nowMs: number, times: readonly string[]): string {
  const day = new Date(nowMs + MIN_NOTICE_HOURS * HOUR_MS - CR_OFFSET_MS).toISOString().slice(0, 10);
  if (bookableTimes(day, times, nowMs).length) return day;
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** The message travellers see when a pickup is too soon (server and pickers). */
export function tooSoonMessage(lang: "en" | "es"): string {
  return lang === "es"
    ? "Las reservas en línea necesitan al menos " +
        MIN_NOTICE_HOURS +
        " horas de anticipación. Para recogidas dentro de las próximas " +
        MIN_NOTICE_HOURS +
        " horas, escríbanos por WhatsApp y trataremos de organizarlo."
    : "Online bookings need at least " +
        MIN_NOTICE_HOURS +
        " hours' notice. For pickups within " +
        MIN_NOTICE_HOURS +
        " hours, message us on WhatsApp and we'll try to arrange it.";
}
