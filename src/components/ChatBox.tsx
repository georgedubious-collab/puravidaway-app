"use client";

import { Ban, Flag, Lock, MessageCircle, MoreHorizontal, Phone, Send, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { unblockChat } from "@/app/admin/flagged/actions";
import { acceptChatRules, blockChat, getChat, reportChat, sendChat, type ChatMessage, type ChatResult, type ChatViewer } from "@/app/chat/actions";
import { CHAT_RULES_TEXT, REPORT_NOTE_MAX, REPORT_REASONS, REPORT_REASON_LABELS, type ReportReason } from "@/lib/chatSafety";
import { hideContactDetails } from "@/lib/contactFilter";
import { localizeServerMessage } from "@/lib/serverMessagesEs";
import { teamLocale, type TeamLang } from "@/lib/teamLang";

const POLL_MS = 8000;
/** Fired on the page when a chat's rules are accepted, so the page's other chat boxes pick it up at once. */
const RULES_ACCEPTED_EVENT = "crpt:chat-rules-accepted";

/**
 * Trip chat for one booking (traveller ↔ assigned driver; our team reads every thread
 * and can step in). New messages arrive by checking every few seconds while the page
 * is open: travellers on the website have no account, so live database subscriptions
 * aren't available to them. Contact details from travellers and drivers are hidden by
 * the server; this box only warns before sending and shows the server's notice.
 *
 * Travellers and drivers get a "⋯" menu with Report and Block (Google Play, 2026-12-29), and
 * accept the chat rules before their first message. A blocked chat shows a banner and sends
 * them to our team; on the team's booking page the banner has "Desbloquear".
 */
export function ChatBox({
  bookingId,
  viewer,
  intro,
  allowContactDetails = false,
  lang = "en",
}: {
  /** Team pages and the driver portal pass their language; the traveller's trip page passes the trip's. */
  lang?: TeamLang;
  bookingId: string;
  viewer: ChatViewer;
  intro?: string;
  /** The team may share phone numbers; travellers and drivers may not. */
  allowContactDetails?: boolean;
}) {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [open, setOpen] = useState(true);
  const [closedNote, setClosedNote] = useState<string | null>(null);
  const [support, setSupport] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();
  const [blocked, setBlocked] = useState(false);
  const [rulesAccepted, setRulesAccepted] = useState(true);
  const [canBlock, setCanBlock] = useState(false);
  const [canReport, setCanReport] = useState(false);
  const [block, setBlock] = useState<{ id: string; by: "client" | "driver" } | null>(null);
  /** The "⋯" menu and its in-box steps (no system dialogs). */
  const [panel, setPanel] = useState<null | "menu" | "report" | "block">(null);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const es = lang === "es";
  const willHide = !allowContactDetails && hideContactDetails(text).kinds.length > 0;

  // The viewer is a small object that callers recreate on every render; key on its contents.
  const viewerKey = JSON.stringify(viewer);
  const apply = useCallback((res: Extract<ChatResult, { ok: true }>) => {
    setMessages(res.messages);
    setOpen(res.open);
    setClosedNote(res.closedNote ?? null);
    setSupport(res.support);
    setBlocked(Boolean(res.blocked));
    setRulesAccepted(res.rulesAccepted !== false);
    setCanBlock(Boolean(res.canBlock));
    setCanReport(Boolean(res.canReport));
    setBlock(res.block ?? null);
  }, []);
  const refresh = useCallback(async () => {
    const res = await getChat(bookingId, JSON.parse(viewerKey) as ChatViewer, lang);
    if (res.ok) {
      apply(res);
      setError(null);
    } else setError(res.error);
  }, [bookingId, viewerKey, lang, apply]);

  useEffect(() => {
    let stop = false;
    const tick = () => {
      if (!stop && document.visibilityState === "visible") void refresh();
    };
    tick();
    const t = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      stop = true;
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  // Another chat box on this page (a trip with several rides) just had its rules accepted:
  // ask the server again, which knows whether that acceptance covers this chat too.
  useEffect(() => {
    const onAccepted = () => void refresh();
    window.addEventListener(RULES_ACCEPTED_EVENT, onAccepted);
    return () => window.removeEventListener(RULES_ACCEPTED_EVENT, onAccepted);
  }, [refresh]);

  const count = messages?.length ?? 0;
  useEffect(() => {
    list.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [count]);

  function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    startTransition(async () => {
      const res = await sendChat(bookingId, viewer, text, lang);
      if (res.ok) {
        apply(res);
        setNotice(res.notice ?? null);
        setText("");
        setError(null);
      } else {
        setError(res.error);
        if (res.code === "rules") setRulesAccepted(false);
        if (res.code === "blocked") void refresh();
      }
    });
  }

  /** Report, block or "I agree": the answer is the chat as it now stands. */
  function act(run: () => Promise<ChatResult>, after?: () => void) {
    startTransition(async () => {
      const res = await run();
      if (res.ok) {
        apply(res);
        setNotice(res.notice ?? null);
        setError(null);
        after?.();
      } else setError(res.error);
    });
  }

  function lift() {
    if (!block) return;
    const fd = new FormData();
    fd.set("block_id", block.id);
    startTransition(async () => {
      const r = await unblockChat({}, fd);
      if (r.error) setError(r.error);
      await refresh();
    });
  }

  const other = viewer.kind === "traveller" ? (es ? "su conductor" : "your driver") : es ? "el cliente" : "the traveller";
  const termsHref = es ? "/es/terminos#chat" : "/terms#chat";
  const small = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-bold";

  return (
    <div id={`chat-${bookingId}`} className="scroll-mt-24 rounded-xl border border-slate-200 bg-white">
      {canReport && (
        <div className="flex items-center justify-end border-b border-slate-100 px-2 py-1">
          <button
            type="button"
            onClick={() => setPanel(panel ? null : "menu")}
            aria-expanded={panel !== null}
            aria-label={es ? "Más opciones del chat" : "More chat options"}
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100"
          >
            <MoreHorizontal className="h-5 w-5" aria-hidden />
          </button>
        </div>
      )}
      {panel === "menu" && (
        <div className="flex flex-col gap-2 border-b border-slate-100 p-3 sm:flex-row">
          <button type="button" onClick={() => setPanel("report")} className={`${small} flex-1 border border-slate-300 text-slate-800 hover:bg-slate-50`}>
            <Flag className="h-4 w-4" aria-hidden />
            {es ? "Reportar" : "Report"}
          </button>
          {canBlock && (
            <button type="button" onClick={() => setPanel("block")} className={`${small} flex-1 border border-red-300 text-red-800 hover:bg-red-50`}>
              <Ban className="h-4 w-4" aria-hidden />
              {es ? "Bloquear" : "Block"}
            </button>
          )}
        </div>
      )}
      {panel === "report" && (
        <form
          className="space-y-2 border-b border-slate-100 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason) return;
            act(() => reportChat(bookingId, viewer, reason, note, lang), () => {
              setPanel(null);
              setReason(null);
              setNote("");
            });
          }}
        >
          <p className="text-sm font-bold text-slate-900">{es ? "¿Por qué reporta este chat?" : "Why are you reporting this chat?"}</p>
          <fieldset className="space-y-1">
            <legend className="sr-only">{es ? "Motivo" : "Reason"}</legend>
            {REPORT_REASONS.map((r) => (
              <label key={r} className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm text-slate-800 hover:bg-slate-50">
                <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} />
                {REPORT_REASON_LABELS[r][es ? "es" : "en"]}
              </label>
            ))}
          </fieldset>
          <label className="block text-sm text-slate-700">
            {es ? "Nota (opcional)" : "Note (optional)"}
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={REPORT_NOTE_MAX}
              rows={2}
              className="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-base sm:text-sm"
            />
          </label>
          <p className="text-xs text-slate-500">{es ? "Solo nuestro equipo ve su reporte." : "Only our team sees your report."}</p>
          {error && (
            <p role="alert" className="text-xs font-semibold text-red-700">
              {localizeServerMessage(error, lang)}
            </p>
          )}
          <div className="flex gap-2">
            <button type="submit" disabled={pending || !reason} className={`${small} flex-1 bg-emerald-700 text-white disabled:opacity-40`}>
              {es ? "Enviar reporte" : "Send report"}
            </button>
            <button type="button" onClick={() => setPanel(null)} className={`${small} flex-1 border border-slate-300 text-slate-800`}>
              {es ? "Cancelar" : "Cancel"}
            </button>
          </div>
        </form>
      )}
      {panel === "block" && (
        <div className="space-y-2 border-b border-slate-100 p-3">
          <p className="text-sm font-bold text-slate-900">{es ? "¿Bloquear este chat?" : "Block this chat?"}</p>
          <p className="text-sm text-slate-700">
            {es
              ? `Ni usted ni ${other} podrán escribir aquí. Para cualquier cosa sobre este viaje, nuestro equipo le ayuda por WhatsApp o por teléfono.`
              : `Neither you nor ${other} will be able to write here. For anything about this trip, our team helps you on WhatsApp or by phone.`}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => act(() => blockChat(bookingId, viewer, lang), () => setPanel(null))}
              className={`${small} flex-1 bg-red-700 text-white disabled:opacity-40`}
            >
              {es ? "Sí, bloquear" : "Yes, block"}
            </button>
            <button type="button" onClick={() => setPanel(null)} className={`${small} flex-1 border border-slate-300 text-slate-800`}>
              {es ? "Cancelar" : "Cancel"}
            </button>
          </div>
        </div>
      )}
      {blocked && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-red-100 bg-red-50 p-3 text-sm font-semibold text-red-900">
          <span className="flex items-start gap-2">
            <Ban className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {block
              ? es
                ? `Chat bloqueado por ${block.by === "client" ? "el viajero" : "el conductor"}: ellos no pueden escribirse; nuestro equipo sí.`
                : `Chat blocked by the ${block.by === "client" ? "traveller" : "driver"}: they can't write to each other; our team still can.`
              : es
                ? "Este chat está bloqueado. Contacte a nuestro equipo por WhatsApp o por teléfono."
                : "This chat is blocked. Contact our team on WhatsApp or by phone."}
          </span>
          {error && !open && (
            <span role="alert" className="w-full text-xs text-red-700">
              {localizeServerMessage(error, lang)}
            </span>
          )}
          {block && (
            <button type="button" onClick={lift} disabled={pending} className={`${small} border border-red-300 bg-white text-red-800 disabled:opacity-40`}>
              {es ? "Desbloquear" : "Unblock"}
            </button>
          )}
        </div>
      )}
      <ol ref={list} aria-live="polite" className="max-h-96 space-y-2 overflow-y-auto p-3">
        {messages === null && <li className="text-sm text-slate-500">{es ? "Cargando mensajes…" : "Loading messages…"}</li>}
        {messages?.length === 0 && (
          <li className="text-sm text-slate-500">{intro ?? (es ? "Aún no hay mensajes. ¡Salude!" : "No messages yet. Say hello!")}</li>
        )}
        {messages?.map((m) => (
          <li key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
                m.mine
                  ? "bg-emerald-700 text-white"
                  : m.party === "admin"
                    ? "bg-amber-50 text-slate-900 border border-amber-200"
                    : "bg-slate-100 text-slate-900"
              }`}
            >
              <p className={`text-xs font-bold ${m.mine ? "text-emerald-100" : "text-slate-500"}`}>
                {m.mine ? (es ? "Usted" : "You") : es ? (NAMES_ES[m.name] ?? m.name) : m.name} · {formatTime(m.at, lang)}
              </p>
              <p className="whitespace-pre-wrap break-words">{m.text}</p>
            </div>
          </li>
        ))}
      </ol>

      {notice && (
        <p role="status" className="mx-3 mb-2 flex items-start gap-2 rounded-lg bg-amber-50 p-2.5 text-xs font-semibold text-amber-900">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {notice}
        </p>
      )}

      {open && !rulesAccepted ? (
        <div className="space-y-2 border-t border-slate-100 p-3">
          <p className="text-sm font-bold text-slate-900">{es ? "Reglas del chat" : "Chat rules"}</p>
          <p className="text-sm text-slate-700">{CHAT_RULES_TEXT[es ? "es" : "en"]}</p>
          <p className="text-sm">
            <a href={termsHref} target="_blank" rel="noopener noreferrer" className="font-semibold text-emerald-800 underline">
              {es ? "Términos del servicio, sección 11" : "Terms of Service, section 11"}
            </a>
          </p>
          <button
            type="button"
            disabled={pending}
            onClick={() => act(() => acceptChatRules(bookingId, viewer, lang), () => window.dispatchEvent(new Event(RULES_ACCEPTED_EVENT)))}
            className={`${small} w-full bg-emerald-700 text-white disabled:opacity-40`}
          >
            {es ? "Acepto las reglas" : "I agree to the rules"}
          </button>
          {error && (
            <p role="alert" className="text-xs font-semibold text-red-700">
              {localizeServerMessage(error, lang)}
            </p>
          )}
        </div>
      ) : open ? (
        <form onSubmit={send} className="border-t border-slate-100 p-3">
          <label className="sr-only" htmlFor={`chat-input-${bookingId}`}>
            {es ? "Mensaje" : "Message"}
          </label>
          <div className="flex items-end gap-2">
            <textarea
              id={`chat-input-${bookingId}`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              rows={2}
              maxLength={2000}
              placeholder={es ? "Escriba un mensaje…" : "Write a message…"}
              className="min-h-11 flex-1 resize-none rounded-xl border border-slate-300 p-2.5 text-base sm:text-sm"
            />
            <button
              type="submit"
              disabled={pending || !text.trim()}
              aria-label={es ? "Enviar mensaje" : "Send message"}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white disabled:opacity-40"
            >
              <Send className="h-5 w-5" />
            </button>
          </div>
          {willHide && (
            <p className="mt-2 text-xs font-semibold text-amber-800">
              {es
                ? "Por su seguridad, los teléfonos, correos y enlaces se ocultarán al enviar."
                : "For your safety, phone numbers, emails and links will be hidden when you send."}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-2 text-xs font-semibold text-red-700">
              {localizeServerMessage(error, lang)}
            </p>
          )}
        </form>
      ) : (
        <p className="flex items-start gap-2 border-t border-slate-100 p-3 text-sm text-slate-600">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {closedNote}
        </p>
      )}

      {!allowContactDetails && support && <TeamContact support={support} lang={lang} driver={viewer.kind === "staff"} />}
    </div>
  );
}

/**
 * "Call our team" / WhatsApp, under the chat for travellers and drivers. A masked
 * "Call the traveller" button (Twilio, later PR) belongs in this row too.
 */
function TeamContact({ support, lang, driver }: { support: string; lang: TeamLang; driver: boolean }) {
  const es = lang === "es";
  const hello = driver
    ? es
      ? "Hola, soy conductor socio y necesito ayuda con un viaje."
      : "Hi, I'm a partner driver and I need help with a trip."
    : es
      ? "Hola, necesito ayuda con mi viaje."
      : "Hi, I need help with my trip.";
  const btn = "inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-sm font-bold";
  return (
    <div className="flex gap-2 border-t border-slate-100 p-3">
      <a href={`tel:+${support}`} className={`${btn} border border-emerald-700 text-emerald-800 hover:bg-emerald-50`}>
        <Phone className="h-4 w-4" aria-hidden />
        {es ? "Llamar a nuestro equipo" : "Call our team"}
      </a>
      <a
        href={`https://wa.me/${support}?text=${encodeURIComponent(hello)}`}
        target="_blank"
        rel="noopener noreferrer"
        className={`${btn} bg-emerald-700 text-white hover:bg-emerald-800`}
      >
        <MessageCircle className="h-4 w-4" aria-hidden />
        WhatsApp
      </a>
    </div>
  );
}

/** The stand-in names the server uses when it has no first name (src/app/chat/actions.ts). */
const NAMES_ES: Record<string, string> = { "Our team": "Nuestro equipo", Driver: "Conductor", Traveller: "Viajero" };

function formatTime(iso: string, lang: TeamLang): string {
  const d = new Date(iso);
  return d.toLocaleString(lang === "es" ? teamLocale(lang) : undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
