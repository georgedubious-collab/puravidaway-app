/**
 * What the screen after a request ("Sent", screens/Checkout.tsx) shows (audit 2026-12-30).
 *
 * A cancelled request has nothing left to pay either, so "nothing left to pay" alone must never
 * read as "paid": before this, "Cancel request" flipped the heading to "Payment received".
 * No imports, so `npm run test:traveller-app` runs it directly in Node.
 */

interface BookingLike {
  status: string;
  payByCard?: boolean;
}

/**
 * Card checkout only: the trips reloaded and the card is held or charged. True when at least one
 * booking is still alive and none of the trip's bookings has anything left to pay by card.
 * Never true once the traveller withdrew the request on this screen.
 */
export function cardSettled(s: {
  cardCheckout?: boolean;
  withdrawn: boolean;
  bookings?: BookingLike[];
}): boolean {
  if (!s.cardCheckout || s.withdrawn || !s.bookings) return false;
  const live = s.bookings.filter((b) => b.status !== "cancelled");
  return live.length > 0 && s.bookings.every((b) => !b.payByCard);
}

/** Which heading and cards to show. A withdrawn request is "cancelled" whatever else is set. */
export type CheckoutView = "cancelled" | "paid" | "sent";

export function checkoutView(s: {
  paid: boolean;
  withdrawn: boolean;
}): CheckoutView {
  return s.withdrawn ? "cancelled" : s.paid ? "paid" : "sent";
}

/**
 * Why "Cancel request" or "Change trip" was refused, in both languages. The server's own text is
 * English only (/api/v1/client/cancel-request), so the app words it from the HTTP status:
 * 409 = money already moved; no status = the server wasn't reached; anything else = try again.
 */
export function withdrawRefusal(
  status: number | undefined,
  change = false,
): { en: string; es: string } {
  if (status === 409) {
    return {
      en: "This trip was just paid or can't be changed here any more. Message us on WhatsApp and we'll help.",
      es: "Este viaje se acaba de pagar o ya no se puede cambiar aquí. Escríbanos por WhatsApp y le ayudamos.",
    };
  }
  if (status === undefined) {
    return {
      en: "We couldn't reach the server. Check your connection.",
      es: "No pudimos conectar con el servidor. Revise su conexión.",
    };
  }
  return change
    ? {
        en: "We couldn't change this request. Please try again.",
        es: "No pudimos cambiar esta solicitud. Inténtelo de nuevo.",
      }
    : {
        en: "We couldn't cancel this request. Please try again.",
        es: "No pudimos cancelar esta solicitud. Inténtelo de nuevo.",
      };
}
