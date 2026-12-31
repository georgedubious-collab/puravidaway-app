/**
 * Small rules of the driver app, kept free of imports so the website's test script
 * (scripts/test-driver-app.mjs) can check them.
 */

/**
 * The vehicle an offer is sent with: the one the driver tapped while it is still theirs,
 * otherwise their first vehicle. Worked out on every screen draw, because the job list can
 * load before the vehicles do (the offer button then stayed greyed out for good).
 */
export function chosenVehicleId(vehicles: { id: string }[], picked: string): string {
  return vehicles.some((v) => v.id === picked) ? picked : (vehicles[0]?.id ?? "");
}

/** set_unavailable() refusals (migration 0032), word for word, with the Spanish the app shows. */
const CALENDAR_ES: Record<string, string> = {
  "Only drivers have a calendar.": "Solo los conductores tienen calendario.",
  "Pick a day from today up to a year ahead.": "Elija un día entre hoy y un año a partir de hoy.",
  "You have a trip that day. Contact support to reassign it before blocking the day.":
    "Tiene un viaje ese día. Pida a nuestro equipo que lo reasigne antes de bloquear el día.",
};

/** The calendar refusal in the app's language; null when it isn't one of ours. */
export function calendarErrorText(message: string, lang: "es" | "en"): string | null {
  const es = CALENDAR_ES[message];
  if (!es) return null;
  return lang === "es" ? es : message;
}

/**
 * Was a database call refused because nobody is signed in any more (session ended or
 * expired)? Then location sharing must stop: report_location may only be called by a
 * signed-in driver (anon gets "permission denied", code 42501; an expired token PGRST301/303).
 */
export function isSignedOutError(err: { code?: string | null; message?: string | null; status?: number | null } | null | undefined): boolean {
  if (!err) return false;
  if (err.status === 401 || err.status === 403) return true;
  if (err.code === "42501" || err.code === "PGRST301" || err.code === "PGRST302" || err.code === "PGRST303") return true;
  return /\bJWT\b|not authenticated|permission denied/i.test(err.message ?? "");
}

/** Where an upload goes (the same shape as UploadTarget in upload.ts). */
type DocTarget = { type: "driver"; key: string } | { type: "vehicle"; vehicleId: string; key: string } | { type: "photo"; vehicleId: string };

/**
 * Documents that must be a picture, never a PDF: the same list as the website's driver portal
 * (imageOnly in src/lib/driverKyc.ts; the server refuses a PDF for them too). Travellers see the
 * face photo, and a PDF would show as a broken image (launch rehearsal, 2026-12-31).
 */
export const IMAGE_ONLY_DOCS: readonly string[] = ["driver_photo", "plate_photo"];

/** Vehicle photos and the photo-only documents are pictures; every other document may also be a PDF. */
export function pdfAllowed(target: DocTarget): boolean {
  return target.type !== "photo" && !IMAGE_ONLY_DOCS.includes(target.key);
}

/** The face photo: "Tomar selfie" opens the front camera. */
export function isSelfie(target: DocTarget): boolean {
  return target.type === "driver" && target.key === "driver_photo";
}
