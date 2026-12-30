import { NextResponse } from "next/server";
import { handleStripeWebhook } from "@/lib/stripePayments";

/**
 * Stripe calls this when a checkout finishes, a card hold is released, or a card payment is
 * refunded in Stripe's dashboard (src/lib/stripePayments.ts). Stripe signs every call; one without
 * a valid signature (STRIPE_WEBHOOK_SECRET) is refused (400). A payment or refund that couldn't be
 * saved yet answers 500, so Stripe sends it again later (2026-12-19). Other events answer 200.
 * Set up in Stripe → Developers → Webhooks: endpoint https://www.costaricaprivatetransfers.com/api/stripe/webhook,
 * events checkout.session.completed, payment_intent.canceled and charge.refunded (2026-12-30).
 */
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.text();
  const res = await handleStripeWebhook(body, req.headers.get("stripe-signature") ?? "");
  const status = res === "ok" ? 200 : res === "bad_signature" ? 400 : 500;
  return NextResponse.json({ received: res === "ok" }, { status });
}
