/**
 * What the payment box on a booking (TripDetail) says. A cancelled booking never asks to pay
 * and never says "Paid": our team handles any refund and confirms it by email.
 * No imports, so the website's test script (scripts/test-traveller-app.mjs) can load it.
 */
export type PaymentCardKind = "cancelled" | "cash" | "held" | "pay_by_card" | "link_coming" | "paid";

export function paymentCardKind(b: { status: string; paymentMode: string | null; dueUsd: number; heldUsd?: number | null; payByCard?: boolean }): PaymentCardKind {
  if (b.status === "cancelled") return "cancelled";
  if (b.paymentMode === "cash_driver") return "cash";
  if ((b.heldUsd ?? 0) > 0) return "held";
  if (b.payByCard) return "pay_by_card";
  if (b.dueUsd > 0) return "link_coming";
  return "paid";
}

export const CANCELLED_PAYMENT_TEXT = {
  en: "Cancelled. Our team handles any refund and confirms it by email.",
  es: "Cancelado. Nuestro equipo se encarga de cualquier reembolso y se lo confirma por correo electrónico.",
} as const;
