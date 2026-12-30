import Link from "next/link";
import { AdminActionForm } from "@/components/admin/AdminActionForm";
import { Card, Chip, EmptyState, Notice, PageHeader, link } from "@/components/admin/ui";
import { requireRole } from "@/lib/auth";
import { formatScheduledAt } from "@/lib/dates";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { makeT } from "@/lib/teamLang";
import { getTeamLang } from "@/lib/teamLangServer";
import { REPORT_REASON_LABELS, isReportReason } from "@/lib/chatSafety";
import { handleReport, reviewFlag, unblockChat } from "./actions";

interface Flag {
  id: string;
  booking_id: string;
  source: "chat" | "booking_notes";
  field: string | null;
  sender_role: "client" | "driver" | "admin" | null;
  sender_id: string | null;
  original: string;
  shown: string | null;
  kinds: string[];
  created_at: string;
  reviewed_at: string | null;
  bookings: { booking_ref: string } | null;
}

interface Report {
  id: string;
  booking_id: string;
  reporter_role: "client" | "driver";
  reporter_id: string | null;
  driver_id: string | null;
  reason: string;
  note: string | null;
  created_at: string;
  handled_at: string | null;
  bookings: { booking_ref: string } | null;
}

interface Block {
  id: string;
  booking_id: string;
  driver_id: string | null;
  blocked_by_role: "client" | "driver";
  created_at: string;
  bookings: { booking_ref: string; assigned_driver_id: string | null } | null;
}

interface Msg {
  booking_id: string;
  sender_role: string;
  message: string;
  sent_at: string;
}

/**
 * "Mensajes marcados": chat reports and blocks from travellers and drivers (migration 0073,
 * Google Play rule for 1:1 chat), then every message or booking note where the filter hid a phone
 * number, email, link or handle, with the original text (contact_flags, admins only).
 * A driver who keeps trying to pass their number is a sign of off-platform trips.
 */
export default async function FlaggedPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  await requireRole("admin", "/admin/flagged");
  const lang = await getTeamLang();
  const t = makeT(lang);
  const showAll = (await searchParams).all === "1";
  const supabase = (await createSupabaseServerClient())!;
  let q = supabase
    .from("contact_flags")
    .select("id, booking_id, source, field, sender_role, sender_id, original, shown, kinds, created_at, reviewed_at, bookings(booking_ref)")
    .order("created_at", { ascending: false })
    .limit(200);
  if (!showAll) q = q.is("reviewed_at", null);
  const { data, error } = await q.returns<Flag[]>();
  if (error) {
    return (
      <Notice>
        {t("Esta lista necesita la migración", "This list needs migration")} <code>20261110000034_trip_chat_privacy.sql</code>.{" "}
        {t("Se aplica sola después de la fusión; recargue en un minuto.", "It runs by itself after the merge; reload in a minute.")}
      </Notice>
    );
  }
  const rows = data ?? [];

  // Reports and blocks (migration 0073). Before that migration the tables aren't there: skip them.
  let rq = supabase
    .from("chat_reports")
    .select("id, booking_id, reporter_role, reporter_id, driver_id, reason, note, created_at, handled_at, bookings(booking_ref)")
    .order("created_at", { ascending: false })
    .limit(100);
  if (!showAll) rq = rq.is("handled_at", null);
  const [{ data: reportData }, { data: blockData }] = await Promise.all([
    rq.returns<Report[]>(),
    supabase
      .from("chat_blocks")
      .select("id, booking_id, driver_id, blocked_by_role, created_at, bookings(booking_ref, assigned_driver_id)")
      .is("lifted_at", null)
      .order("created_at", { ascending: false })
      .limit(100)
      .returns<Block[]>(),
  ]);
  const reports = reportData ?? [];
  const blocks = blockData ?? [];
  // A block whose driver was replaced no longer applies (the new driver chats normally).
  const inForce = (k: Block) => Boolean(k.driver_id) && k.driver_id === k.bookings?.assigned_driver_id;
  // The last messages before each report, for context (admins read every chat).
  const chatIds = [...new Set(reports.map((r) => r.booking_id))];
  const { data: msgData } = chatIds.length
    ? await supabase
        .from("trip_chats")
        .select("booking_id, sender_role, message, sent_at")
        .in("booking_id", chatIds)
        .order("sent_at", { ascending: false })
        .limit(500)
        .returns<Msg[]>()
    : { data: [] as Msg[] };
  const lastBefore = (r: Report) =>
    (msgData ?? [])
      .filter((m) => m.booking_id === r.booking_id && m.sent_at <= r.created_at)
      .slice(0, 5)
      .reverse();
  const roleName = (role: string) =>
    role === "client" ? t("Viajero", "Traveller") : role === "driver" ? t("Conductor", "Driver") : t("Nuestro equipo", "Our team");
  const reasonName = (reason: string) => (isReportReason(reason) ? REPORT_REASON_LABELS[reason][lang === "en" ? "en" : "es"] : reason);
  const senderIds = [
    ...new Set(
      [...rows.map((r) => r.sender_id), ...reports.map((r) => r.driver_id), ...blocks.map((k) => k.driver_id)].filter((x): x is string => Boolean(x)),
    ),
  ];
  const { data: people } = senderIds.length ? await supabase.from("profiles").select("id, full_name").in("id", senderIds) : { data: [] };
  // Repeat senders first catch the eye: count flags per driver in this list.
  const perSender = new Map<string, number>();
  for (const r of rows) if (r.sender_id) perSender.set(r.sender_id, (perSender.get(r.sender_id) ?? 0) + 1);

  const who = (r: Flag) => {
    if (r.sender_role === "client") return t("Cliente", "Traveller");
    if (r.sender_role === "admin") return t("Nuestro equipo", "Our team");
    const name = people?.find((p) => p.id === r.sender_id)?.full_name ?? t("Conductor", "Driver");
    return `${t("Conductor", "Driver")}: ${name}`;
  };
  const where = (r: Flag) =>
    r.source === "chat"
      ? t("Chat del viaje", "Trip chat")
      : r.field === "flight_or_hotel_notes"
        ? t("Notas de vuelo / hotel", "Flight / hotel notes")
        : r.field === "driver_notes"
          ? t("Mensaje para el conductor", "Message for the driver")
          : t("Notas del cliente", "Traveller's notes");
  const KIND: Record<string, [string, string]> = {
    phone: ["teléfono", "phone"],
    email: ["correo", "email"],
    link: ["enlace", "link"],
    handle: ["usuario de red social", "social handle"],
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("Mensajes marcados", "Flagged messages")}
        subtitle={t(
            "Chats que un viajero o un conductor reportó o bloqueó, y mensajes y notas donde se ocultaron datos de contacto (teléfono, correo, enlace o red social). Solo los administradores ven el texto original. Un conductor que insiste en pasar su número puede estar buscando viajes por fuera.",
            "Chats a traveller or driver reported or blocked, and messages and notes where contact details (phone, email, link or social handle) were hidden. Only admins see the original text. A driver who keeps trying to pass their number may be looking for off-platform trips.",
        )}
      />
      <div>
        <p className="text-sm">
          {showAll ? (
            <Link href="/admin/flagged" className={link}>
              {t("Ver solo los pendientes", "Show only open ones")}
            </Link>
          ) : (
            <Link href="/admin/flagged?all=1" className={link}>
              {t("Ver también los revisados", "Show reviewed ones too")}
            </Link>
          )}
        </p>
      </div>

      {blocks.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-extrabold text-[#14231C]">{t("Chats bloqueados", "Blocked chats")}</h2>
          <ul className="space-y-3">
            {blocks.map((k) => (
              <li key={k.id} className="rounded-2xl border border-red-200 bg-red-50 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <p className="text-[#14231C]">
                    <span className="font-bold">
                      {k.blocked_by_role === "client" ? t("El viajero bloqueó el chat", "The traveller blocked the chat") : t("El conductor bloqueó el chat", "The driver blocked the chat")}
                    </span>{" "}
                    · {t("Conductor", "Driver")}: {people?.find((p) => p.id === k.driver_id)?.full_name ?? "—"} ·{" "}
                    <Link href={`/admin/bookings/${k.booking_id}#chat-${k.booking_id}`} className={`font-mono ${link}`}>
                      {k.bookings?.booking_ref ?? t("Reserva", "Booking")}
                    </Link>{" "}
                    · {formatScheduledAt(k.created_at, lang)}
                  </p>
                  <AdminActionForm action={unblockChat} lang={lang} submitLabel={t("Desbloquear", "Unblock")} savedLabel={t("Desbloqueado", "Unblocked")}>
                    <input type="hidden" name="block_id" value={k.id} />
                  </AdminActionForm>
                </div>
                <p className="mt-2 text-xs text-[#5F6F67]">
                  {inForce(k)
                    ? t(
                        "Ninguno de los dos puede escribir en el chat; nuestro equipo sí. Coordine el viaje con cada uno.",
                        "Neither of them can write in the chat; our team still can. Coordinate the trip with each of them.",
                      )
                    : t(
                        "Ya no aplica: el viaje tiene otro conductor y el chat está abierto. Desbloquee para quitarlo de la lista.",
                        "No longer applies: the trip has another driver and the chat is open. Unblock to clear it from the list.",
                      )}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {reports.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-extrabold text-[#14231C]">{t("Chats reportados", "Reported chats")}</h2>
          <ul className="space-y-3">
            {reports.map((r) => (
              <li key={r.id} className="rounded-2xl border border-amber-200 bg-white p-4 sm:p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <p className="font-bold text-[#14231C]">
                    {t("Reportado por", "Reported by")}: {roleName(r.reporter_role)}
                    {r.reporter_role === "driver" && r.driver_id ? ` (${people?.find((p) => p.id === r.driver_id)?.full_name ?? "—"})` : ""}
                  </p>
                  <p className="text-[#5F6F67]">
                    <Link href={`/admin/bookings/${r.booking_id}#chat-${r.booking_id}`} className={`font-mono ${link}`}>
                      {r.bookings?.booking_ref ?? t("Reserva", "Booking")}
                    </Link>{" "}
                    · {formatScheduledAt(r.created_at, lang)}
                  </p>
                </div>
                <p className="mt-2 text-sm">
                  <Chip tone="red">{reasonName(r.reason)}</Chip>
                </p>
                {r.note && <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-amber-50 p-3 text-sm text-[#14231C]">{r.note}</p>}
                <div className="mt-3 rounded-lg bg-[#FAFBFA] p-3 text-sm">
                  <p className="text-xs font-bold uppercase tracking-wide text-[#5F6F67]">{t("Últimos mensajes antes del reporte", "Last messages before the report")}</p>
                  {lastBefore(r).length === 0 ? (
                    <p className="mt-1 text-[#5F6F67]">{t("No hay mensajes.", "No messages.")}</p>
                  ) : (
                    <ol className="mt-1 space-y-1">
                      {lastBefore(r).map((m, i) => (
                        <li key={i} className="break-words text-[#33443C]">
                          <span className="font-bold">{roleName(m.sender_role)}</span> · {formatScheduledAt(m.sent_at, lang)}: {m.message}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
                <div className="mt-3 flex justify-end">
                  {r.handled_at ? (
                    <Chip tone="green">{t("Atendido", "Handled")}</Chip>
                  ) : (
                    <AdminActionForm action={handleReport} lang={lang} submitLabel={t("Marcar como atendido", "Mark handled")} savedLabel={t("Atendido", "Handled")}>
                      <input type="hidden" name="report_id" value={r.id} />
                    </AdminActionForm>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(blocks.length > 0 || reports.length > 0) && (
        <h2 className="text-lg font-extrabold text-[#14231C]">{t("Datos de contacto ocultados", "Hidden contact details")}</h2>
      )}

      {rows.length === 0 && (
        <Card>
          <EmptyState title={t("No hay mensajes marcados por revisar.", "No flagged messages to review.")} />
        </Card>
      )}

      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.id} className="rounded-2xl border border-[#E3E8E5] bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <p className="font-bold text-[#14231C]">
                {who(r)}
                {r.sender_id && (perSender.get(r.sender_id) ?? 0) > 1 && (
                  <span className="ml-2">
                    <Chip tone="red">{t(`${perSender.get(r.sender_id)} veces`, `${perSender.get(r.sender_id)} times`)}</Chip>
                  </span>
                )}
              </p>
              <p className="text-[#5F6F67]">
                <Link href={`/admin/bookings/${r.booking_id}`} className={`font-mono ${link}`}>
                  {r.bookings?.booking_ref ?? t("Reserva", "Booking")}
                </Link>{" "}
                · {where(r)} · {formatScheduledAt(r.created_at, lang)}
              </p>
            </div>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <div className="rounded-lg bg-red-50 p-3">
                <dt className="text-xs font-bold uppercase tracking-wide text-red-800">{t("Original (solo administradores)", "Original (admins only)")}</dt>
                <dd className="mt-1 whitespace-pre-wrap break-words text-[#14231C]">{r.original}</dd>
              </div>
              <div className="rounded-lg bg-[#FAFBFA] p-3">
                <dt className="text-xs font-bold uppercase tracking-wide text-[#5F6F67]">{t("Lo que se mostró", "What was shown")}</dt>
                <dd className="mt-1 whitespace-pre-wrap break-words text-[#33443C]">{r.shown ?? "—"}</dd>
              </div>
            </dl>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[#5F6F67]">
                {r.kinds.length > 0 && `${t("Ocultado", "Hidden")}: ${r.kinds.map((k) => (KIND[k] ? t(KIND[k][0], KIND[k][1]) : k)).join(", ")}`}
              </p>
              {r.reviewed_at ? (
                <Chip tone="green">{t("Revisado", "Reviewed")}</Chip>
              ) : (
                <AdminActionForm action={reviewFlag} lang={lang} submitLabel={t("Marcar como revisado", "Mark reviewed")} savedLabel={t("Revisado", "Reviewed")}>
                  <input type="hidden" name="flag_id" value={r.id} />
                </AdminActionForm>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
