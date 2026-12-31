import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Save "refund paid" on a cancelled booking (booking_refunds), but only if the amount recorded so
 * far is still the one the caller saw: `prev` = null for "not paid yet", or the amount it replaces.
 * `changed` is true only for the call that really moved it, so a double click on "Mark refund as
 * paid", or Stripe delivering the same refund event twice, tells the traveller "your refund has
 * been sent" once (launch rehearsal 2026-12-31). Nothing matched (already recorded by the other
 * call, or no refund row) is not an error: `changed` is false.
 *
 * No imports at run time, so `npm run test:stripe-record` runs it with Node.
 */
export async function saveRefundPaid(
  db: SupabaseClient,
  bookingId: string,
  patch: { refund_paid_amount: number; refund_paid_on: string; refund_method: string },
  prev: number | null,
): Promise<{ changed: boolean; error: string | null }> {
  const q = db.from("booking_refunds").update(patch).eq("booking_id", bookingId);
  const { data, error } = await (prev === null ? q.is("refund_paid_amount", null) : q.eq("refund_paid_amount", prev)).select("booking_id");
  if (error) return { changed: false, error: error.message };
  return { changed: (data ?? []).length > 0, error: null };
}
