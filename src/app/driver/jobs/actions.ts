"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireUser } from "@/lib/auth";
import { ADMIN_EMAIL, SITE_URL, sendEmail } from "@/lib/email";
import { InputError, runAction, type FormState } from "@/lib/forms/formState";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { driverDbMessage } from "@/lib/driverDbMessages";
import { driverRefusal, isNotApprovedRefusal } from "@/lib/driverStatusMessages";
import { makeT } from "@/lib/teamLang";
import { getTeamLang } from "@/lib/teamLangServer";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * "Lo quiero": the driver says they want an open job at its listed payout (no bidding since
 * 2026-12-19, migration 0071). The database function `offer_job` does the checks: approved
 * driver, own approved vehicle with current documents, enough seats, job still open. It always
 * records the job's current payout; no amount is sent (an `amount` from an older app is ignored).
 * The team picks one of the drivers who asked and accepts it (accept_offer).
 */
export async function offerJob(_prev: FormState, fd: FormData): Promise<FormState> {
  const lang = await getTeamLang();
  const t = makeT(lang);
  return runAction(async () => {
    const me = await requireUser("/driver/jobs");
    const bookingId = String(fd.get("booking_id") ?? "");
    const vehicleId = String(fd.get("vehicle_id") ?? "");
    const note = String(fd.get("note") ?? "").trim().slice(0, 300);
    if (!UUID.test(bookingId)) throw new InputError(t("Este trabajo ya no está en la lista.", "This job is no longer listed."));
    if (!UUID.test(vehicleId)) throw new InputError(t("Elija cuál de sus vehículos usaría.", "Pick which of your vehicles you'd drive."));

    const supabase = (await createSupabaseServerClient())!;
    const { data: ref, error } = await supabase.rpc("offer_job", {
      p_booking: bookingId,
      p_vehicle: vehicleId,
      p_amount: null,
      p_note: note || null,
    });
    if (error) {
      // The function raises plain-language messages; anything else is a real failure.
      if (/^(Your driver account|Your new documents|You marked that day|Pick one of|This job|That vehicle|Please keep)/.test(error.message)) {
        let message = error.message;
        // "Not approved yet" is wrong for a suspended driver: answer with their real status.
        if (isNotApprovedRefusal(message)) {
          const { data: d } = await supabase.from("drivers").select("kyc_status").eq("id", me.id).maybeSingle();
          message = driverRefusal(message, d?.kyc_status as string | undefined);
        }
        throw new InputError(driverDbMessage(message, lang));
      }
      throw new Error(error.message);
    }

    // Tell the team. Never blocks the offer.
    after(async () => {
      if (!ADMIN_EMAIL) return;
      await sendEmail({
        to: ADMIN_EMAIL,
        lang: "es",
        subject: `${me.full_name ?? me.email ?? "Un conductor"} quiere ${ref}`,
        lines: [
          `${me.full_name ?? "Un conductor"} quiere hacer ${ref} por el pago publicado.`,
          note ? `Su nota: ${note}` : "",
          "Elija un conductor en la página de la reserva.",
        ].filter(Boolean),
        button: { label: "Abrir la reserva", url: `${SITE_URL}/admin/bookings/${bookingId}` },
      });
    });
    revalidatePath("/driver/jobs");
    revalidatePath(`/admin/bookings/${bookingId}`);
  }, t("No pudimos enviar su solicitud. Recargue la página e intente de nuevo.", "We couldn't send your request. Please reload and try again."));
}

/** Take back a "Lo quiero" (an open offer). */
export async function withdrawOffer(_prev: FormState, fd: FormData): Promise<FormState> {
  const t = makeT(await getTeamLang());
  return runAction(async () => {
    const me = await requireUser("/driver/jobs");
    const bidId = String(fd.get("bid_id") ?? "");
    if (!UUID.test(bidId)) throw new InputError(t("Esa oferta ya no está abierta.", "That offer isn't open any more."));
    const supabase = (await createSupabaseServerClient())!;
    const { data, error } = await supabase
      .from("bids")
      .update({ status: "withdrawn", updated_at: new Date().toISOString() })
      .eq("id", bidId)
      .eq("driver_id", me.id)
      .eq("status", "submitted")
      .select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) throw new InputError(t("Esa oferta ya no está abierta.", "That offer isn't open any more."));
    revalidatePath("/driver/jobs");
  }, t("No pudimos retirar la solicitud. Recargue la página e intente de nuevo.", "We couldn't withdraw the request. Please reload and try again."));
}
