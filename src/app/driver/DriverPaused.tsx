import Link from "next/link";
import { WHATSAPP_NUMBER } from "@/lib/catalog";
import { lostAccessText, type LostAccess } from "@/lib/driverStatusMessages";
import { makeT, type TeamLang } from "@/lib/teamLang";

/**
 * The red box a suspended or rejected driver sees on "Mis viajes", "Trabajos disponibles" and a
 * trip link: the same words as the profile page (status, the team's message, contact our team),
 * so no page pretends they simply have no trips or no jobs (launch rehearsal, 2026-12-31).
 * Only the driver's own status and the message our team wrote to them.
 */
export function DriverPaused({
  kind,
  note,
  lang,
  page,
}: {
  kind: LostAccess;
  note: string | null | undefined;
  lang: TeamLang;
  page: "trips" | "jobs" | "trip";
}) {
  const t = makeT(lang);
  const text = lostAccessText(kind, lang, page);
  const [before, after] = text.contact.split("WhatsApp");
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900" role="status">
      <p className="font-extrabold">{text.title}</p>
      <p className="mt-1 text-sm">
        {text.body} {before}
        <a href={`https://wa.me/${WHATSAPP_NUMBER}`} target="_blank" rel="noopener noreferrer" className="font-bold underline">
          WhatsApp
        </a>
        {after}
      </p>
      {note && (
        <p className="mt-2 text-sm font-semibold">
          {t("Mensaje de nuestro equipo:", "Message from our team:")} {note}
        </p>
      )}
      <p className="mt-2 text-sm">
        <Link href="/driver" className="font-bold underline">
          {t("Ver mi perfil y documentos", "See my profile & documents")}
        </Link>
      </p>
    </div>
  );
}
