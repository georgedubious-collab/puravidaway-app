/**
 * Report, block and the chat rules in the trip chat (Google Play rule for 1:1 chat, Jorge
 * 2026-12-29; migration 0073, docs/PROJECT.md §4.5). Pure rules and wording, no server-only
 * imports: the chat actions, the chat box and the tests use them. The apps keep their own copy
 * of the reasons and the rules text (apps/client/src/chatSafety.ts, apps/driver/src/chatSafety.ts);
 * scripts/test-chat-safety.mjs checks they match.
 */
import type { ChatParty } from "./chatRules";

/** Bump when the rules text changes enough that everyone should accept it again. */
export const CHAT_RULES_VERSION = "2026-12-30";

export const REPORT_REASONS = ["harassment", "threats", "inappropriate", "off_platform", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_NOTE_MAX = 500;
/** A traveller or driver can send this many reports per booking a day (a backstop against floods). */
export const REPORTS_PER_DAY = 5;

export const REPORT_REASON_LABELS: Record<ReportReason, { en: string; es: string }> = {
  harassment: { en: "Harassment or abuse", es: "Acoso o insultos" },
  threats: { en: "Threats", es: "Amenazas" },
  inappropriate: { en: "Sexual or inappropriate content", es: "Contenido sexual o inapropiado" },
  off_platform: { en: "Asking for contact details or payment outside the app", es: "Pide datos de contacto o pagos por fuera de la app" },
  other: { en: "Something else", es: "Otro motivo" },
};

export function isReportReason(v: unknown): v is ReportReason {
  return typeof v === "string" && (REPORT_REASONS as readonly string[]).includes(v);
}

/** The short rules shown before the first message (with a link to Terms §11). */
export const CHAT_RULES_TEXT = {
  en: "Be respectful and keep the chat about this trip. No abuse, threats, harassment, hateful or sexual content, and no sharing contact details or arranging payment outside the app. Messages can be reported and chats blocked; we may suspend accounts that break these rules.",
  es: "Sea respetuoso y use el chat solo para este viaje. No se permiten insultos, amenazas, acoso, contenido de odio o sexual, ni compartir datos de contacto o acordar pagos por fuera de la app. Los mensajes se pueden reportar y los chats bloquear; podemos suspender las cuentas que no cumplan estas reglas.",
} as const;

/** The block that applies now: not lifted, and its driver is still the booking's driver. */
export function activeBlock<T extends { driver_id: string | null; lifted_at: string | null }>(blocks: readonly T[], assignedDriverId: string | null): T | null {
  if (!assignedDriverId) return null;
  return blocks.find((k) => !k.lifted_at && k.driver_id === assignedDriverId) ?? null;
}

/** Block needs someone on the other side: travellers once a driver is assigned; never the team. */
export function canBlock(party: ChatParty, assignedDriverId: string | null): boolean {
  return party !== "admin" && Boolean(assignedDriverId);
}

/**
 * Why a message may not be sent (on top of the chat being open). Our team can always write.
 * "blocked" first: a blocked person is told to contact our team, not asked to accept rules.
 */
export function sendRefusal(a: { party: ChatParty; blocked: boolean; rulesAccepted: boolean }): null | "blocked" | "rules" {
  if (a.party === "admin") return null;
  if (a.blocked) return "blocked";
  if (!a.rulesAccepted) return "rules";
  return null;
}

/** A report as the server stores it, or the English error to show (see serverMessagesEs). */
export function cleanReport(reason: unknown, note: unknown): { reason: ReportReason; note: string | null } | { error: string } {
  if (!isReportReason(reason)) return { error: "Please choose a reason." };
  const n = typeof note === "string" ? note.trim() : "";
  if (n.length > REPORT_NOTE_MAX) return { error: `Please keep the note under ${REPORT_NOTE_MAX} characters.` };
  return { reason, note: n || null };
}

/** The English server messages for these refusals (Spanish in src/lib/serverMessagesEs.ts). */
export const SAFETY_MESSAGES = {
  blocked: "This chat is blocked. Please contact our team on WhatsApp or by phone instead.",
  rules: "Please accept the chat rules before your first message.",
  tooManyReports: "You've sent several reports already. Our team will look at them; contact us on WhatsApp if it's urgent.",
  noOtherSide: "There's no driver on this trip yet, so there's no one to block.",
} as const;

/** The blocked note in the viewer's language (shown in place of the message box). */
export function blockedNote(lang: "en" | "es", party: ChatParty): string {
  if (party === "admin") {
    return lang === "es"
      ? "Este chat está bloqueado: el viajero y el conductor no pueden escribirse. Nuestro equipo sí puede escribir. Desbloquéelo en Mensajes marcados o aquí."
      : "This chat is blocked: the traveller and the driver can't write to each other. Our team still can. Unblock it in Flagged messages or here.";
  }
  return lang === "es"
    ? "Este chat está bloqueado. Si necesita algo sobre este viaje, contacte a nuestro equipo por WhatsApp o por teléfono."
    : "This chat is blocked. If you need anything about this trip, contact our team on WhatsApp or by phone.";
}
