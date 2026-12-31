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

/** Under "This booking is cancelled" when the server sends no refund line (older servers). */
export const CANCELLED_PAYMENT_TEXT = {
  en: "Our team handles any refund and confirms it by email.",
  es: "Nuestro equipo se encarga de cualquier reembolso y se lo confirma por correo electrónico.",
} as const;

type Both = { en: string; es: string };

/**
 * The card at the top of a cancelled booking (launch rehearsal 2026-12-31): it says the booking
 * is cancelled and what happens with the money, with the refund line the website's trip page
 * shows (the server's `refund`: on its way, sent, or none under the policy, which links the
 * policy). Null on any booking that isn't cancelled.
 */
export function cancelledNote(b: {
  status: string;
  refund?: { state: "due" | "sent" | "no_refund"; en: string; es: string } | null;
}): { title: Both; text: Both; tone: "red" | "emerald"; policyLink: boolean } | null {
  if (b.status !== "cancelled") return null;
  const r = b.refund;
  return {
    title: { en: "This booking is cancelled", es: "Esta reserva está cancelada" },
    text: r ? { en: r.en, es: r.es } : { ...CANCELLED_PAYMENT_TEXT },
    tone: r?.state === "sent" ? "emerald" : "red",
    policyLink: r?.state === "no_refund",
  };
}
