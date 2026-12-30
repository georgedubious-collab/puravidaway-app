import { SITE_URL } from "./config";

/**
 * Report, block and the chat rules in the trip chat (Google Play rule for 1:1 chat, 2026-12-29).
 * The same reasons and rules text as the website (src/lib/chatSafety.ts); scripts/test-chat-safety.mjs
 * checks they match. The server decides everything: this file is only what the screen shows.
 */
export const REPORT_REASONS = ["harassment", "threats", "inappropriate", "off_platform", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_NOTE_MAX = 500;

export const REPORT_REASON_LABELS: Record<ReportReason, { en: string; es: string }> = {
  harassment: { en: "Harassment or abuse", es: "Acoso o insultos" },
  threats: { en: "Threats", es: "Amenazas" },
  inappropriate: { en: "Sexual or inappropriate content", es: "Contenido sexual o inapropiado" },
  off_platform: { en: "Asking for contact details or payment outside the app", es: "Pide datos de contacto o pagos por fuera de la app" },
  other: { en: "Something else", es: "Otro motivo" },
};

export const CHAT_RULES_TEXT = {
  en: "Be respectful and keep the chat about this trip. No abuse, threats, harassment, hateful or sexual content, and no sharing contact details or arranging payment outside the app. Messages can be reported and chats blocked; we may suspend accounts that break these rules.",
  es: "Sea respetuoso y use el chat solo para este viaje. No se permiten insultos, amenazas, acoso, contenido de odio o sexual, ni compartir datos de contacto o acordar pagos por fuera de la app. Los mensajes se pueden reportar y los chats bloquear; podemos suspender las cuentas que no cumplan estas reglas.",
} as const;

/** Terms of Service §11 (trip chat), in the app's language. */
export function chatTermsUrl(lang: "en" | "es"): string {
  return SITE_URL + (lang === "es" ? "/es/terminos#chat" : "/terms#chat");
}
