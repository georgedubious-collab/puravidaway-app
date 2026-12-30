"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { InputError, runAction, type FormState } from "@/lib/forms/formState";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { makeT } from "@/lib/teamLang";
import { getTeamLang } from "@/lib/teamLangServer";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mark one flagged message as reviewed (it moves to "Reviewed"). Admins only (RLS too). */
export async function reviewFlag(_prev: FormState, fd: FormData): Promise<FormState> {
  const t = makeT(await getTeamLang());
  return runAction(async () => {
    const me = await requireRole("admin", "/admin/flagged");
    const id = String(fd.get("flag_id") ?? "");
    if (!UUID.test(id)) throw new InputError(t("Mensaje no encontrado.", "Message not found."));
    const supabase = (await createSupabaseServerClient())!;
    const { error } = await supabase
      .from("contact_flags")
      .update({ reviewed_at: new Date().toISOString(), reviewed_by: me.id })
      .eq("id", id)
      .is("reviewed_at", null);
    if (error) throw new Error(error.message);
    revalidatePath("/admin/flagged");
  }, t("No se pudo marcar como revisado. Inténtelo de nuevo.", "Couldn't mark it reviewed. Please try again."));
}

/** Mark a chat report handled (Report in the trip chat, migration 0073). Admins only (RLS too). */
export async function handleReport(_prev: FormState, fd: FormData): Promise<FormState> {
  const t = makeT(await getTeamLang());
  return runAction(async () => {
    const me = await requireRole("admin", "/admin/flagged");
    const id = String(fd.get("report_id") ?? "");
    if (!UUID.test(id)) throw new InputError(t("Reporte no encontrado.", "Report not found."));
    const supabase = (await createSupabaseServerClient())!;
    const { error } = await supabase
      .from("chat_reports")
      .update({ handled_at: new Date().toISOString(), handled_by: me.id })
      .eq("id", id)
      .is("handled_at", null);
    if (error) throw new Error(error.message);
    revalidatePath("/admin/flagged");
  }, t("No se pudo marcar como atendido. Inténtelo de nuevo.", "Couldn't mark it handled. Please try again."));
}

/**
 * "Desbloquear": lift a chat block, so the traveller and the driver can write again
 * (on /admin/flagged and the booking page). Admins only (RLS too).
 */
export async function unblockChat(_prev: FormState, fd: FormData): Promise<FormState> {
  const t = makeT(await getTeamLang());
  return runAction(async () => {
    const me = await requireRole("admin", "/admin/flagged");
    const id = String(fd.get("block_id") ?? "");
    if (!UUID.test(id)) throw new InputError(t("Bloqueo no encontrado.", "Block not found."));
    const supabase = (await createSupabaseServerClient())!;
    const { data, error } = await supabase
      .from("chat_blocks")
      .update({ lifted_at: new Date().toISOString(), lifted_by: me.id })
      .eq("id", id)
      .is("lifted_at", null)
      .select("booking_id");
    if (error) throw new Error(error.message);
    revalidatePath("/admin/flagged");
    for (const r of data ?? []) revalidatePath(`/admin/bookings/${r.booking_id}`);
  }, t("No se pudo desbloquear. Inténtelo de nuevo.", "Couldn't unblock. Please try again."));
}
