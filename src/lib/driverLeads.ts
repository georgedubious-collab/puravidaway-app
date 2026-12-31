/**
 * Driver sign-up requests and invitations (Jorge, 2026-12-01; migration 0063, table driver_leads).
 *
 * Drivers leave their details on "Conduzca con nosotros" (/es/conduzca-con-nosotros, /drive-with-us).
 * The team sees them in /admin/drivers → Solicitudes and presses "Invitar": the driver gets an email
 * with the driver app's links (and the admin's WhatsApp opens with the same message ready).
 *
 * Pure rules only (no server imports), so the page, the server actions and
 * scripts/test-driver-leads.mjs share them.
 */
import { joinPhone } from "./phone";

export type LeadLang = "es" | "en";

const pick = (lang: LeadLang, es: string, en: string) => (lang === "en" ? en : es);

/**
 * The driver app while it is in testing (Jorge, 2026-11-23): TestFlight public link for iPhone and
 * the current Android build. At launch, replace both with the App Store and Google Play links;
 * nothing else changes.
 */
export const DRIVER_APP_LINKS = {
  ios: "https://testflight.apple.com/join/N7BvnQVY",
  android: "https://expo.dev/artifacts/eas/Qpi8voAYlZnQqzHt3tRUrCw-ja8I6lf7Y7jlPLWUftg.apk",
  /** True while the links are test links (TestFlight / an APK): the email explains how to install. */
  testing: true,
} as const;

/** Where drivers live: the pricing hubs (same ids as drivers.home_hub) plus Southern Nicoya and "other". */
export const LEAD_AREAS = [
  { id: "SJO", es: "San José / Aeropuerto SJO", en: "San José / SJO airport" },
  { id: "LIR", es: "Liberia / Aeropuerto LIR", en: "Liberia / LIR airport" },
  { id: "Tamarindo", es: "Tamarindo / playas de Guanacaste", en: "Tamarindo / Guanacaste beaches" },
  { id: "Arenal", es: "La Fortuna / Arenal", en: "La Fortuna / Arenal" },
  { id: "Monteverde", es: "Monteverde", en: "Monteverde" },
  { id: "ManuelAntonio", es: "Manuel Antonio / Quepos", en: "Manuel Antonio / Quepos" },
  { id: "Sierpe", es: "Uvita / Sierpe / Zona Sur", en: "Uvita / Sierpe / South Pacific" },
  { id: "PuertoJimenez", es: "Puerto Jiménez / Osa", en: "Puerto Jiménez / Osa" },
  { id: "PuertoViejo", es: "Puerto Viejo / Caribe", en: "Puerto Viejo / Caribbean" },
  { id: "SouthNicoya", es: "Santa Teresa / sur de Nicoya", en: "Santa Teresa / southern Nicoya" },
  { id: "other", es: "Otra zona", en: "Somewhere else" },
] as const;

/** Vehicle types: the app's categories (src/lib/vehicleEligibility.ts) with "or similar" examples. */
export const LEAD_VEHICLES = [
  { id: "economy", es: "Sedán pequeño (ej. Toyota Yaris, Hyundai Accent)", en: "Small sedan (e.g. Toyota Yaris, Hyundai Accent)" },
  { id: "sedan", es: "Sedán o SUV compacto (ej. Toyota Corolla, RAV4)", en: "Sedan or compact SUV (e.g. Toyota Corolla, RAV4)" },
  { id: "suv", es: "Minivan o SUV de 7 asientos (ej. Toyota Fortuner, Kia Carnival)", en: "Minivan or 7-seat SUV (e.g. Toyota Fortuner, Kia Carnival)" },
  { id: "4x4", es: "4x4 (ej. Toyota Prado, Hilux)", en: "4x4 (e.g. Toyota Prado, Hilux)" },
  { id: "van", es: "Van o microbús (ej. Toyota Hiace)", en: "Van or minibus (e.g. Toyota Hiace)" },
  { id: "van_4x4", es: "Van 4x4", en: "4x4 van" },
  { id: "none", es: "Todavía no tengo vehículo", en: "I don't have a vehicle yet" },
] as const;

export const LEAD_ICT = [
  { id: "yes", es: "Sí", en: "Yes" },
  { id: "pending", es: "En trámite", en: "In progress" },
  { id: "no", es: "No", en: "No" },
] as const;

export const LEAD_LANGUAGES = [
  { id: "es", es: "Español", en: "Spanish" },
  { id: "en", es: "Inglés", en: "English" },
  { id: "fr", es: "Francés", en: "French" },
  { id: "de", es: "Alemán", en: "German" },
  { id: "it", es: "Italiano", en: "Italian" },
  { id: "pt", es: "Portugués", en: "Portuguese" },
] as const;

export const LEAD_PHONES = [
  { id: "ios", es: "iPhone", en: "iPhone" },
  { id: "android", es: "Android", en: "Android" },
] as const;

type Option = { readonly id: string; readonly es: string; readonly en: string };
const ids = (list: readonly Option[]) => list.map((o) => o.id) as string[];
export function optionLabel(list: readonly Option[], id: string | null | undefined, lang: LeadLang): string {
  const o = list.find((x) => x.id === id);
  return o ? o[lang] : "";
}

export const LEAD_LIMITS = { name: 100, email: 254, phone: 40, maxSeats: 60 } as const;

export interface DriverLeadInput {
  full_name: string;
  email: string;
  phone: string | null;
  home_area: string | null;
  vehicle: string | null;
  seats: number | null;
  ict: string | null;
  languages: string[];
  phone_os: string | null;
  lang: LeadLang;
}

export type LeadProblem = "name" | "email" | "phone" | "area" | "vehicle" | "seats" | "ict" | "phone_os" | "agree";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const normaliseLeadEmail = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
export const validLeadEmail = (e: string) => e.length >= 3 && e.length <= LEAD_LIMITS.email && EMAIL.test(e) && !/[<>()[\],;:"\\]/.test(e);

/** A phone a person typed → only digits and a leading "+". Null when it can't be a phone number. */
export function cleanPhone(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  const digits = t.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return (t.startsWith("+") ? "+" : "") + digits;
}

/**
 * wa.me wants the full international number. Costa Rican numbers are 8 digits and are often
 * written without +506; those get it added.
 */
export function waNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 8) return `506${digits}`;
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

/**
 * The public form → a request to save, or the first problem to show. `get` reads one field
 * (FormData.get); `getAll` the checkboxes (languages).
 */
export function parseDriverLead(
  get: (k: string) => unknown,
  getAll: (k: string) => unknown[],
): { ok: true; lead: DriverLeadInput } | { ok: false; problem: LeadProblem } {
  const str = (k: string) => (typeof get(k) === "string" ? (get(k) as string).trim() : "");
  const lang: LeadLang = get("lang") === "en" ? "en" : "es";
  const full_name = str("full_name").replace(/\s+/g, " ");
  if (!full_name || full_name.length > LEAD_LIMITS.name) return { ok: false, problem: "name" };
  const email = normaliseLeadEmail(get("email"));
  if (!validLeadEmail(email)) return { ok: false, problem: "email" };
  // With the picked country code (Costa Rica preselected; an older page without the picker counts
  // as Costa Rica): saved in international form, so "Other" without a "+" is refused.
  const phone = cleanPhone(joinPhone(get("phone_code") ?? "+506", get("phone")));
  if (!phone || !phone.startsWith("+") || phone.length > LEAD_LIMITS.phone) return { ok: false, problem: "phone" };
  const home_area = str("home_area");
  if (!ids(LEAD_AREAS).includes(home_area)) return { ok: false, problem: "area" };
  const vehicle = str("vehicle");
  if (!ids(LEAD_VEHICLES).includes(vehicle)) return { ok: false, problem: "vehicle" };
  let seats: number | null = null;
  if (vehicle !== "none") {
    const n = Number(str("seats"));
    if (!Number.isInteger(n) || n < 1 || n > LEAD_LIMITS.maxSeats) return { ok: false, problem: "seats" };
    seats = n;
  }
  const ict = str("ict");
  if (!ids(LEAD_ICT).includes(ict)) return { ok: false, problem: "ict" };
  const phone_os = str("phone_os");
  if (!ids(LEAD_PHONES).includes(phone_os)) return { ok: false, problem: "phone_os" };
  const known = ids(LEAD_LANGUAGES);
  const languages = [...new Set(getAll("languages").filter((x): x is string => typeof x === "string" && known.includes(x)))];
  if (get("agree") !== "on") return { ok: false, problem: "agree" };
  return { ok: true, lead: { full_name, email, phone, home_area, vehicle, seats, ict, languages, phone_os, lang } };
}

/** What the form says for each problem. */
export function leadProblemText(p: LeadProblem, lang: LeadLang): string {
  const m: Record<LeadProblem, [string, string]> = {
    name: ["Por favor escriba su nombre completo.", "Please enter your full name."],
    email: ["Por favor escriba un correo válido.", "Please enter a valid email address."],
    phone: [
      "Por favor escriba su número de WhatsApp con el código de país, como +506 8888 8888.",
      "Please enter your WhatsApp number with the country code, like +506 8888 8888.",
    ],
    area: ["Por favor elija dónde vive.", "Please choose where you live."],
    vehicle: ["Por favor elija su tipo de vehículo.", "Please choose your vehicle type."],
    seats: ["Por favor escriba cuántos pasajeros caben en su vehículo.", "Please enter how many passengers your vehicle seats."],
    ict: ["Por favor díganos si tiene permiso ICT.", "Please tell us whether you have an ICT permit."],
    phone_os: ["Por favor díganos si usa iPhone o Android.", "Please tell us whether you use an iPhone or Android."],
    agree: ["Por favor acepte que le contactemos sobre su solicitud.", "Please agree that we may contact you about your request."],
  };
  return pick(lang, ...m[p]);
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/** The links section of the invitation: the driver's phone first, both when we don't know it. */
function appLinks(os: string | null, lang: LeadLang) {
  const ios = {
    label: DRIVER_APP_LINKS.testing ? pick(lang, "iPhone: abrir en TestFlight", "iPhone: open in TestFlight") : pick(lang, "iPhone: App Store", "iPhone: App Store"),
    url: DRIVER_APP_LINKS.ios,
  };
  const android = {
    label: DRIVER_APP_LINKS.testing ? pick(lang, "Android: descargar la app", "Android: download the app") : pick(lang, "Android: Google Play", "Android: Google Play"),
    url: DRIVER_APP_LINKS.android,
  };
  if (os === "ios") return { button: ios, links: [] };
  if (os === "android") return { button: android, links: [] };
  return { button: ios, links: [android] };
}

/** The invitation email (from hello@, in the language they used on the form; Spanish for admin invites). */
export function driverInviteEmail(
  lead: { full_name: string; email: string; phone_os: string | null; lang: string | null },
  whatsappDisplay: string,
) {
  const lang: LeadLang = lead.lang === "en" ? "en" : "es";
  const first = firstName(lead.full_name);
  const { button, links } = appLinks(lead.phone_os, lang);
  const install =
    !DRIVER_APP_LINKS.testing
      ? []
      : lead.phone_os === "android"
        ? [pick(lang,
            "La app está en etapa de prueba, por eso se descarga con este enlace y no desde Google Play. Su teléfono le pedirá permitir instalar apps de esta fuente la primera vez.",
            "The app is in testing, so it downloads from this link rather than Google Play. Your phone will ask you to allow installing apps from this source the first time.")]
        : lead.phone_os === "ios"
          ? [pick(lang,
              "La app está en etapa de prueba, por eso se instala con TestFlight, una app gratuita de Apple. Instale TestFlight desde la App Store y luego abra el enlace.",
              "The app is in testing, so it installs through TestFlight, a free Apple app. Install TestFlight from the App Store, then open the link.")]
          : [pick(lang,
              "La app está en etapa de prueba. En iPhone se instala con TestFlight, una app gratuita de Apple: instálela desde la App Store y luego abra el enlace. En Android se descarga con el enlace y el teléfono le pedirá permitir instalar apps de esta fuente.",
              "The app is in testing. On iPhone it installs through TestFlight, a free Apple app: install it from the App Store, then open the link. On Android it downloads from the link, and your phone will ask you to allow installing apps from this source.")];
  return {
    to: lead.email,
    lang,
    subject: pick(lang, "Su invitación a la app de conductores · Costa Rica Private Transfers", "Your invitation to the driver app · Costa Rica Private Transfers"),
    lines: [
      first ? pick(lang, `Hola ${first}:`, `Hi ${first},`) : pick(lang, "Hola:", "Hi,"),
      pick(lang,
        "Gracias por su interés en conducir con Costa Rica Private Transfers. Le invitamos a nuestra app de conductores: ahí completa su registro y, una vez aprobado, ve los viajes disponibles con lo que paga cada uno y pide los que le interesen.",
        "Thank you for your interest in driving with Costa Rica Private Transfers. We'd like to invite you to our driver app: you complete your sign-up there and, once approved, see the available trips with what each one pays and ask for the ones you want."),
      pick(lang, "1. Descargue la app con el enlace de abajo.", "1. Download the app with the link below."),
      pick(lang,
        `2. Entre con este correo (${lead.email}). Le llega un código de 6 números; no necesita contraseña.`,
        `2. Sign in with this email (${lead.email}). You'll receive a 6-digit code; no password needed.`),
      pick(lang,
        "3. Complete su perfil y suba sus documentos: su foto, cédula, licencia, hoja de delincuencia y los documentos de su vehículo (seguro del INS, Dekra, marchamo y tarjeta de circulación).",
        "3. Complete your profile and upload your documents: your photo, ID, driver's licence, criminal record certificate and your vehicle's papers (INS insurance, Dekra, marchamo and registration)."),
      pick(lang, "4. Nuestro equipo los revisa y le avisa cuando esté aprobado.", "4. Our team reviews them and lets you know when you're approved."),
      ...install,
      pick(lang, `¿Dudas? Escríbanos por WhatsApp al ${whatsappDisplay}.`, `Questions? Message us on WhatsApp at ${whatsappDisplay}.`),
    ],
    button,
    links,
    linksIntro: links.length ? pick(lang, "¿Usa Android?", "On Android?") : undefined,
  };
}

/** The same invitation as a WhatsApp message, for the admin to send from their phone. */
export function driverInviteWhatsApp(lead: { full_name: string; email: string; phone_os: string | null; lang: string | null }): string {
  const lang: LeadLang = lead.lang === "en" ? "en" : "es";
  const first = firstName(lead.full_name);
  const link =
    lead.phone_os === "android"
      ? DRIVER_APP_LINKS.android
      : lead.phone_os === "ios"
        ? DRIVER_APP_LINKS.ios
        : `iPhone: ${DRIVER_APP_LINKS.ios}\nAndroid: ${DRIVER_APP_LINKS.android}`;
  return pick(lang,
    `Hola ${first}, gracias por su interés en conducir con Costa Rica Private Transfers. Le enviamos a ${lead.email} la invitación con los pasos para registrarse. Descargue la app de conductores aquí:\n${link}\nEntre con ese mismo correo.`,
    `Hi ${first}, thank you for your interest in driving with Costa Rica Private Transfers. We've sent the invitation with the sign-up steps to ${lead.email}. Download the driver app here:\n${link}\nSign in with that same email.`);
}

/** wa.me link that opens the admin's WhatsApp with the message ready, or null without a usable number. */
export function driverInviteWhatsAppLink(lead: { full_name: string; email: string; phone: string | null; phone_os: string | null; lang: string | null }): string | null {
  const n = waNumber(lead.phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(driverInviteWhatsApp(lead))}` : null;
}

/** "+1 786 569 1734" from the WhatsApp number's digits (11-digit North American numbers; others as +digits). */
export function displayWhatsApp(digits: string): string {
  const d = digits.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) return `+1 ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
  if (d.length === 11 && d.startsWith("506")) return `+506 ${d.slice(3, 7)} ${d.slice(7)}`;
  return `+${d}`;
}

/** A request's state on the admin page: stored status, plus "signed up" when a driver account has its email. */
export type LeadView = "new" | "invited" | "registered" | "dismissed";
export function leadView(status: string, hasDriverAccount: boolean): LeadView {
  if (status === "dismissed") return "dismissed";
  if (hasDriverAccount) return "registered";
  return status === "invited" ? "invited" : "new";
}
