import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Car, CheckCircle2, CreditCard, Languages, MessageCircle, Phone, ShieldCheck, Zap } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { ChatBox } from "@/components/ChatBox";
import { HtmlLang } from "@/components/site/HtmlLang";
import { CostaRicaFlag, UsFlag } from "@/components/site/LangSwitch";
import { LiveMap } from "@/components/LiveMap";
import { LiveRefresh } from "@/components/LiveRefresh";
import { RateDriver } from "@/components/RateDriver";
import { SignEditor } from "@/components/SignEditor";
import { rateDriver, saveSign, startTripPayment } from "./actions";
import { onlineDueCents } from "@/lib/cardHold";
import { STRIPE_ENABLED, recordCheckout } from "@/lib/stripePayments";
import { signEditable } from "@/lib/sign";
import { TRIP_TOKEN, bookingDue, serviceLabel, usd, type BookingRow, type BookingStatus } from "@/lib/bookings";
import { tripRefundNote, type RefundRecord } from "@/lib/cancellationMessages";
import { localizeCatalog, placeNameFor } from "@/lib/catalogEs";
import { WHATSAPP_NUMBER, bookedItemName } from "@/lib/catalog";
import { getCatalog } from "@/lib/catalogSource";
import { CUSTOM_STOP_ENTRANCE, isStoredCustomStop, savedStopLabel } from "@/lib/customStops";
import { formatScheduledAtFor, formatYmdFor, nowMs } from "@/lib/dates";
import { coordsOf, storedLine } from "@/lib/liveMap";
import { pickupToDropoffLines } from "@/lib/liveRoute";
import { englishLevelLabel, prefsSummary } from "@/lib/preferences";
import { parsePublicLang, t as pick, type PublicLang } from "@/lib/publicLang";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { travellerPhotoPaths } from "@/lib/vehiclePhotos";
import { CarPhotoGallery } from "./CarPhotoGallery";

type Props = {
  params: Promise<{ token: string }>;
  /** paid = Stripe's checkout id on the way back from paying; pay = "cancelled" | "error". */
  searchParams: Promise<{ lang?: string | string[]; paid?: string | string[]; pay?: string | string[] }>;
};

/**
 * The page's language: the one the trip request was sent in (trips.language), unless
 * the traveller used the flag button on this page (?lang=en|es, this visit only;
 * emails keep following the trip's language).
 */
function pageLang(stored: unknown, asked: string | string[] | undefined): PublicLang {
  return asked === "en" || asked === "es" ? asked : parsePublicLang(stored);
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { token } = await params;
  const db = TRIP_TOKEN.test(token) ? createSupabaseAdminClient() : null;
  const { data } = db ? await db.from("trips").select("language").eq("access_token", token).maybeSingle() : { data: null };
  const lang = pageLang(data?.language, (await searchParams).lang);
  return {
    title: pick(lang, "Your trip | Costa Rica Private Transfers", "Su viaje | Costa Rica Private Transfers"),
    robots: { index: false, follow: false },
  };
}

/** What travellers see for each status. */
const TRAVELLER_STATUS: Record<BookingStatus, string> = {
  pending_payment: "Request received · we're confirming availability",
  pending_bids: "Finding your driver",
  confirmed: "Confirmed",
  in_progress: "On the road",
  completed: "Completed",
  cancelled: "Cancelled",
};
const TRAVELLER_STATUS_ES: Record<BookingStatus, string> = {
  pending_payment: "Solicitud recibida · estamos confirmando la disponibilidad",
  pending_bids: "Buscando su conductor",
  confirmed: "Confirmado",
  in_progress: "En ruta",
  completed: "Completado",
  cancelled: "Cancelado",
};

interface DriverCard {
  firstName: string;
  bio: string | null;
  english: "fluent" | "basic" | null;
  ict: boolean;
  photo: string | null;
}
interface CarCard {
  name: string;
  color: string | null;
  plate: string | null;
  seats: number | null;
  offers: string[];
  photos: string[];
  /** Our team marked this vehicle as electric: shown as a badge. */
  electric: boolean;
}

/**
 * Private trip page, reached by the link shown after sending a request and in
 * every email (a 64-character random code, kept in the server-only trips table). Shows each booking and, once a driver is
 * assigned, their profile and car photos. Read with the server key because
 * travellers don't have accounts; only safe, traveller-facing fields are shown.
 * Shown in the language the request was sent in (texts side by side: t("English", "Español")).
 */
export default async function TripPage({ params, searchParams }: Props) {
  await connection();
  const { token } = await params;
  if (!TRIP_TOKEN.test(token)) notFound();
  const db = createSupabaseAdminClient();
  if (!db) notFound();
  const { data: trip } = await db.from("trips").select("id, guest_name, language").eq("access_token", token).maybeSingle();
  if (!trip) notFound();
  const tripId = trip.id as string;
  const sp = await searchParams;
  const lang = pageLang(trip.language, sp.lang);
  const other: PublicLang = lang === "es" ? "en" : "es";
  const t = <T,>(en: T, es: T): T => pick(lang, en, es);

  // Back from Stripe's page: save the payment now (Stripe's webhook does the same; once only).
  const paidParam = typeof sp.paid === "string" ? sp.paid : "";
  const justPaid = paidParam ? (await recordCheckout(paidParam, tripId)).state : "none";
  const payNote = typeof sp.pay === "string" ? sp.pay : "";

  const { data: bookings } = await db
    .from("bookings")
    .select("*")
    .eq("trip_id", tripId)
    .order("scheduled_at")
    .returns<BookingRow[]>();
  if (!bookings?.length) notFound();
  const payDueCents = bookings.reduce((n, b) => n + onlineDueCents(b), 0);
  const catalog = localizeCatalog(await getCatalog(), lang);
  // Ratings already given (one per booking).
  const { data: reviews } = await db
    .from("driver_reviews")
    .select("booking_id, stars")
    .in("booking_id", bookings.map((b) => b.id));
  // Where each driver is, only while they share location for that booking (trip window).
  const LOC_COLUMNS = "booking_id, lat, lng, heading, recorded_at, eta_at, late_min";
  const locsWithRoute = await db
    .from("driver_locations")
    .select(`${LOC_COLUMNS}, eta_route`)
    .in("booking_id", bookings.map((b) => b.id));
  // Safety net for the minutes between a deploy and its database update (migration 0076):
  // the map never disappears because the road line's column isn't there yet.
  const { data: locs } = locsWithRoute.error
    ? await db.from("driver_locations").select(LOC_COLUMNS).in("booking_id", bookings.map((b) => b.id))
    : locsWithRoute;
  type Loc = {
    booking_id: string;
    lat: number;
    lng: number;
    heading: number | null;
    recorded_at: string;
    eta_at: string | null;
    late_min: number | null;
    eta_route?: unknown;
  };
  const locationOf = (id: string) => (locs as Loc[] | null)?.find((l) => l.booking_id === id);
  // The road lines on the map (2026-12-30): only for trips whose driver is on the map right now.
  const dropLines = await pickupToDropoffLines(
    bookings.filter((b) => locationOf(b.id) && (b.status === "confirmed" || b.status === "in_progress")),
    nowMs(),
  );
  // The refund of each CANCELLED booking of this trip, as saved when the team cancelled it
  // (booking_refunds; the same numbers the team's booking page shows). Only this trip's bookings.
  const cancelledIds = bookings.filter((b) => b.status === "cancelled").map((b) => b.id);
  const { data: refundRows } = cancelledIds.length
    ? await db
        .from("booking_refunds")
        .select("booking_id, amount_received, refund_policy, refund_rule, refund_due, refund_paid_amount, refund_paid_on, refund_method")
        .in("booking_id", cancelledIds)
    : { data: [] };
  const refundOf = (id: string) => (refundRows as (RefundRecord & { booking_id: string })[] | null)?.find((r) => r.booking_id === id) ?? null;
  const ratingOf = (id: string) => (reviews as { booking_id: string; stars: number }[] | null)?.find((r) => r.booking_id === id)?.stars;

  // Driver + car cards for confirmed bookings only.
  const assigned = bookings.filter(
    (b) => b.assigned_driver_id && b.assigned_vehicle_id && ["confirmed", "in_progress", "completed"].includes(b.status),
  );
  const driverIds = [...new Set(assigned.map((b) => b.assigned_driver_id!))];
  const vehicleIds = [...new Set(assigned.map((b) => b.assigned_vehicle_id!))];
  const VEHICLE_COLUMNS = "id, make_model, year, color, plate, passenger_capacity, has_wifi, child_seats, stroller_space, pet_friendly, photos";
  // Safety net for the minutes between a deploy and its database update (migration 0042):
  // the car card never disappears because the electric mark's column isn't there yet.
  const loadVehicles = async (): Promise<{ data: unknown[] | null }> => {
    if (!vehicleIds.length) return { data: [] };
    const res = await db.from("driver_vehicles").select(`${VEHICLE_COLUMNS}, is_electric`).in("id", vehicleIds);
    return res.error ? db.from("driver_vehicles").select(VEHICLE_COLUMNS).in("id", vehicleIds) : res;
  };
  const [drivers, vehicles] = await Promise.all([
    driverIds.length
      ? db.from("drivers").select("id, bio, english_level, ict_verified, documents, profiles!drivers_id_fkey(full_name)").in("id", driverIds)
      : Promise.resolve({ data: [] as never[] }),
    loadVehicles(),
  ]);

  type DriverRow = {
    id: string;
    bio: string | null;
    english_level: "fluent" | "basic" | null;
    ict_verified: boolean | null;
    documents: Record<string, string>;
    profiles: { full_name: string | null } | null;
  };
  type VehicleRow = {
    id: string;
    make_model: string | null;
    year: number | null;
    color: string | null;
    plate: string | null;
    passenger_capacity: number | null;
    has_wifi: boolean;
    child_seats: number;
    stroller_space: boolean;
    pet_friendly: boolean;
    photos: string[];
    is_electric?: boolean | null;
  };
  const driverRows = (drivers.data ?? []) as unknown as DriverRow[];
  const vehicleRows = (vehicles.data ?? []) as unknown as VehicleRow[];

  // Only the driver's profile photo and the car photos are ever signed for travellers.
  const paths = travellerPhotoPaths(driverRows, vehicleRows);
  const urls: Record<string, string> = {};
  if (paths.length) {
    const { data } = await db.storage.from("driver-kyc-docs").createSignedUrls(paths, 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) urls[s.path] = s.signedUrl;
  }
  const driverCard = (id: string | null): DriverCard | null => {
    const d = driverRows.find((x) => x.id === id);
    if (!d) return null;
    const photo = d.documents?.driver_photo;
    return {
      firstName: (d.profiles?.full_name ?? "").split(" ")[0] || t("Your driver", "Su conductor"),
      bio: d.bio,
      english: d.english_level,
      // Only once the team checked the permit (migration 0065), never just because a number was typed.
      ict: d.ict_verified === true,
      photo: photo ? (urls[photo] ?? null) : null,
    };
  };
  const carCard = (id: string | null): CarCard | null => {
    const v = vehicleRows.find((x) => x.id === id);
    if (!v) return null;
    return {
      name: [v.make_model, v.year].filter(Boolean).join(" ") || t("Vehicle", "Vehículo"),
      color: v.color,
      plate: v.plate,
      seats: v.passenger_capacity,
      offers: [
        v.has_wifi && "Wi-Fi",
        v.child_seats > 0 &&
          t(`${v.child_seats} child seat${v.child_seats > 1 ? "s" : ""}`, `${v.child_seats} asiento${v.child_seats > 1 ? "s" : ""} para niños`),
        v.stroller_space && t("Room for a stroller", "Espacio para un coche de bebé"),
        v.pet_friendly && t("Pets welcome", "Se aceptan mascotas"),
      ].filter((x): x is string => Boolean(x)),
      photos: (v.photos ?? []).map((p) => urls[p]).filter((u): u is string => Boolean(u)),
      electric: v.is_electric === true,
    };
  };

  const stopCatalog = catalog.stops;
  const itemName = (b: BookingRow) =>
    b.service_type === "transfer"
      ? `${lang === "es" ? placeNameFor(b.origin, lang) : b.origin} → ${lang === "es" ? placeNameFor(b.destination, lang) : b.destination}`
      : (bookedItemName(catalog.dayTours, b.catalog_item_id, lang) ?? t("Trip", "Viaje"));
  // A completed trip that hasn't been rated: its rating form is the first thing on the page
  // (the latest one, if there are several) instead of sitting inside its card further down.
  const toRate = [...bookings].reverse().find((b) => b.status === "completed" && driverCard(b.assigned_driver_id) && !ratingOf(b.id));
  const toRateDriver = toRate ? driverCard(toRate.assigned_driver_id) : null;
  /** "Chat about this ride" / "Chat sobre este traslado". */
  const chatTitle = (type: string) =>
    t(
      `Chat about this ${serviceLabel(type, "en").toLowerCase()}`,
      `Chat sobre ${type === "transfer" ? "este traslado" : type === "day_tour" ? "este tour" : "este viaje"}`,
    );

  return (
    <div className="flex-1 bg-slate-50" lang={lang}>
      {lang === "es" && <HtmlLang lang="es" />}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <Link href={t("/", "/es")} aria-label="Costa Rica Private Transfers" className="flex min-h-11 items-center">
            <Logo on="light" />
          </Link>
          <Link
            href={`/trip/${token}?lang=${other}`}
            hrefLang={other}
            lang={other}
            aria-label={other === "es" ? "Cambiar a español" : "Switch to English"}
            title={other === "es" ? "Español" : "English"}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-slate-300 px-2.5 text-xs font-extrabold text-slate-700 hover:bg-slate-50"
          >
            {other === "es" ? <CostaRicaFlag /> : <UsFlag />}
            <span>{other === "es" ? "ES" : "EN"}</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-5 px-4 py-8">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            {trip.guest_name
              ? t(`${String(trip.guest_name).split(" ")[0]}'s trip`, `Viaje de ${String(trip.guest_name).split(" ")[0]}`)
              : t("Your trip", "Su viaje")}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {t(
              "Keep this page: your driver's profile and car photos appear here once each ride is confirmed.",
              "Guarde esta página: el perfil de su conductor y las fotos del vehículo aparecen aquí una vez confirmado cada traslado.",
            )}
          </p>
        </div>

        {toRate && toRateDriver && (
          <RateDriver action={rateDriver} token={token} bookingId={toRate.id} driverFirstName={toRateDriver.firstName} ride={itemName(toRate)} lang={lang} />
        )}

        {(justPaid === "paid" || justPaid === "held") && (
          <div role="status" className="flex gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
            <p>
              <strong>{t("Payment received. Thank you!", "Pago recibido. ¡Gracias!")}</strong>{" "}
              {justPaid === "held"
                ? t(
                    "The amount is held on your card and charged once your driver is confirmed (6 days after booking at the latest). If we can't serve your trip, the hold is released.",
                    "El monto queda retenido en su tarjeta y se cobra cuando su conductor esté confirmado (a más tardar 6 días después de reservar). Si no podemos atender su viaje, la retención se libera.",
                  )
                : t("Your card has been charged.", "Su tarjeta ha sido cobrada.")}
            </p>
          </div>
        )}
        {justPaid === "refunded" && (
          <div role="status" className="flex gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-950">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-sky-600" />
            <p>
              <strong>{t("We refunded this payment in full.", "Le devolvimos este pago completo.")}</strong>{" "}
              {t(
                "This trip didn't owe it: it was already paid, or its price changed while you were paying. Your bank may take a few days to show the refund.",
                "Este viaje no lo debía: ya estaba pagado, o su precio cambió mientras usted pagaba. Su banco puede tardar unos días en mostrar el reembolso.",
              )}
            </p>
          </div>
        )}
        {justPaid === "error" && (
          <div role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            <strong>{t("We're still confirming your payment.", "Todavía estamos confirmando su pago.")}</strong>{" "}
            {t(
              "Please don't pay again. Reload this page in a few minutes; if it still doesn't show as paid, message us on WhatsApp and our team will check it.",
              "Por favor no pague de nuevo. Vuelva a cargar esta página en unos minutos; si todavía no aparece como pagado, escríbanos por WhatsApp y nuestro equipo lo revisará.",
            )}
          </div>
        )}
        {/* Hidden while a payment that just came back is still being confirmed: no second payment. */}
        {STRIPE_ENABLED && payDueCents > 0 && justPaid !== "error" && (
          <form action={startTripPayment} className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4">
            <input type="hidden" name="token" value={token} />
            {payNote === "cancelled" && (
              <p className="text-sm font-semibold text-amber-900">{t("Your payment wasn't finished. You can try again here.", "Su pago no se completó. Puede intentarlo de nuevo aquí.")}</p>
            )}
            {payNote === "error" && (
              <p className="text-sm font-semibold text-red-800">
                {t("We couldn't open the payment page. Please try again, or message us.", "No pudimos abrir la página de pago. Inténtelo de nuevo o escríbanos.")}
              </p>
            )}
            <p className="text-sm text-slate-700">
              {t(
                `To pay online: ${usd(payDueCents / 100)}. Your card is charged when you pay. Cancel 24 hours or more before pickup and we refund it minus the card processing fee.`,
                `Por pagar en línea: ${usd(payDueCents / 100)}. Su tarjeta se cobra al pagar. Si cancela 24 horas o más antes de la recogida, se lo reembolsamos menos la comisión de procesamiento de la tarjeta.`,
              )}
            </p>
            <button
              type="submit"
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-amber-400 font-extrabold text-slate-950 hover:bg-amber-300"
            >
              <CreditCard className="h-5 w-5" /> {t(`Pay ${usd(payDueCents / 100)} by card`, `Pagar ${usd(payDueCents / 100)} con tarjeta`)}
            </button>
          </form>
        )}

        {(locs ?? []).length > 0 && <LiveRefresh seconds={20} />}
        {bookings.map((b) => {
          const driver = driverCard(b.assigned_driver_id);
          const car = carCard(b.assigned_vehicle_id);
          const asked = prefsSummary(b.preferences, lang);
          // Stops on a ride: the catalog's and the traveller's own ("La Fortuna Waterfall (1 h 30 min)").
          const rideStops = b.service_type === "transfer" ? (b.sightseeing_stops ?? []) : [];
          const stopNames = rideStops.map((s) => savedStopLabel(s, stopCatalog));
          const hasOwnStops = rideStops.some(isStoredCustomStop);
          const showDriver = driver && car && ["confirmed", "in_progress", "completed"].includes(b.status);
          // A cancelled booking: what happens with the money (refund on its way, sent, or none),
          // and no promise of a payment link or of cash to the driver any more.
          const cancelled = b.status === "cancelled";
          const refund = cancelled ? refundOf(b.id) : null;
          const refundNote = tripRefundNote(lang, refund, refund?.refund_paid_on ? formatYmdFor(refund.refund_paid_on, lang) : "");
          const paidInFull = Number(b.amount_paid ?? 0) >= Number(b.total_price) && Number(b.total_price) > 0;
          return (
            <section key={b.id} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-slate-500">
                    {formatScheduledAtFor(b.scheduled_at, lang)} · {serviceLabel(b.service_type, lang)} ·{" "}
                    <span className="font-mono">{b.booking_ref}</span>
                  </p>
                  <h2 className="text-lg font-extrabold text-slate-900">{itemName(b)}</h2>
                  {b.service_type !== "transfer" && b.pickup_place && (
                    <p className="text-sm text-slate-600">
                      {t("Pickup:", "Recogida:")} <span className="font-semibold text-slate-900">{b.pickup_place}</span>
                    </p>
                  )}
                  {stopNames.length > 0 && (
                    <p className="text-sm text-slate-600">
                      {t("Stops:", "Paradas:")} <span className="font-semibold text-slate-900">{stopNames.join(" · ")}</span>
                      {hasOwnStops && <span className="block text-xs text-slate-500">{CUSTOM_STOP_ENTRANCE[lang]}</span>}
                    </p>
                  )}
                  {asked.length > 0 && <p className="text-sm text-slate-600">{t("You asked for:", "Usted pidió:")} {asked.join(", ")}</p>}
                </div>
                <div className="text-right">
                  <p className="text-lg font-extrabold text-emerald-700">{usd(bookingDue(b))}</p>
                  {(!cancelled || (paidInFull && b.payment_mode !== "cash_driver")) && (
                    <p className="text-xs text-slate-500">
                      {b.payment_mode === "cash_driver"
                        ? t(
                            `Cash to your driver · incl. ${usd(b.cash_fee ?? 0)} cash booking fee`,
                            `Efectivo al conductor · incluye ${usd(b.cash_fee ?? 0)} de cargo por reserva en efectivo`,
                          )
                        : Number(b.amount_paid ?? 0) >= Number(b.total_price) && Number(b.total_price) > 0
                          ? t("Paid online by card", "Pagado en línea con tarjeta")
                          : Number(b.amount_held ?? 0) > 0
                            ? t(
                                "Card held · charged once your driver is confirmed",
                                "Tarjeta retenida · se cobra cuando su conductor esté confirmado",
                              )
                            : STRIPE_ENABLED
                              ? t("Online in full · not paid yet", "En línea, pago completo · aún sin pagar")
                              : t(
                                  "Online in full · secure payment link once confirmed",
                                  "En línea, pago completo · enlace de pago seguro una vez confirmado",
                                )}
                    </p>
                  )}
                  {Number(b.night_premium ?? 0) > 0 && (
                    <p className="text-xs text-slate-500">
                      {t(
                        `Includes ${usd(b.night_premium ?? 0)} night pickup premium`,
                        `Incluye ${usd(b.night_premium ?? 0)} de recargo por recogida nocturna`,
                      )}
                    </p>
                  )}
                  {b.promo_code && Number(b.promo_discount ?? 0) > 0 && (
                    <p className="text-xs font-semibold text-emerald-800">
                      {t(
                        `Promo ${b.promo_code} −${usd(b.promo_discount ?? 0)} applied`,
                        `Promoción ${b.promo_code} −${usd(b.promo_discount ?? 0)} aplicada`,
                      )}
                    </p>
                  )}
                  <p className={`text-xs font-bold ${b.status === "confirmed" ? "text-emerald-700" : "text-slate-500"}`}>
                    {(lang === "es" ? TRAVELLER_STATUS_ES : TRAVELLER_STATUS)[b.status]}
                  </p>
                </div>
              </div>

              {refundNote.state !== "none" && (
                <p
                  className={`rounded-xl p-3 text-sm font-semibold ${
                    refundNote.state === "sent" ? "bg-emerald-50 text-emerald-900" : "bg-slate-50 text-slate-700"
                  }`}
                >
                  {refundNote.text}
                  {refundNote.state === "no_refund" && (
                    <>
                      {" "}
                      <Link href={t("/cancellation", "/es/cancelacion")} className="underline">
                        {t("Read the cancellation policy", "Ver la política de cancelación")}
                      </Link>
                    </>
                  )}
                </p>
              )}

              {showDriver ? (
                <div className="grid gap-4 rounded-xl bg-emerald-50 p-4 sm:grid-cols-[96px_1fr]">
                  {driver.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element -- short-lived private link
                    <img src={driver.photo} alt={t(`${driver.firstName}, your driver`, `${driver.firstName}, su conductor`)} className="h-24 w-24 rounded-full object-cover" />
                  ) : (
                    <div className="h-24 w-24 rounded-full bg-emerald-200" />
                  )}
                  <div>
                    <p className="flex items-center gap-1.5 font-extrabold text-emerald-950">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" /> {t(`${driver.firstName} is your driver`, `${driver.firstName} es su conductor`)}
                    </p>
                    <p className="mt-1 flex flex-wrap gap-2 text-xs font-bold">
                      {driver.english && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-emerald-900">
                          <Languages className="h-3.5 w-3.5" /> {englishLevelLabel(driver.english, lang)}
                        </span>
                      )}
                      {driver.ict && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-emerald-900">
                          <ShieldCheck className="h-3.5 w-3.5" /> {t("ICT tourist-transport permit", "Permiso de transporte turístico del ICT")}
                        </span>
                      )}
                    </p>
                    {driver.bio && <p className="mt-2 whitespace-pre-line text-sm text-emerald-950">{driver.bio}</p>}
                  </div>
                  <div className="sm:col-span-2">
                    <p className="flex items-center gap-1.5 text-sm font-extrabold text-emerald-950">
                      <Car className="h-4 w-4" /> {car.name}
                      {car.color && <span className="font-semibold">· {car.color}</span>}
                      {car.plate && <span className="rounded bg-white px-1.5 font-mono text-xs">{car.plate}</span>}
                    </p>
                    {car.electric && (
                      <p className="mt-1.5 text-xs font-bold">
                        <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-emerald-900">
                          <Zap className="h-3.5 w-3.5" /> {t("Electric vehicle", "Vehículo eléctrico")}
                        </span>
                      </p>
                    )}
                    {(car.offers.length > 0 || car.seats) && (
                      <p className="mt-1 text-xs text-emerald-900">
                        {[car.seats && t(`${car.seats} passenger seats`, `${car.seats} asientos para pasajeros`), ...car.offers].filter(Boolean).join(" · ")}
                      </p>
                    )}
                    {car.photos.length > 0 && <CarPhotoGallery photos={car.photos} name={car.name} lang={lang} />}
                  </div>
                </div>
              ) : (
                b.status !== "cancelled" && (
                  <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
                    {t(
                      "We're matching you with a hand-picked local driver. Their profile and car photos will show here.",
                      "Le estamos asignando un conductor local elegido por nuestro equipo. Su perfil y las fotos del vehículo aparecerán aquí.",
                    )}
                  </p>
                )
              )}

              {showDriver && locationOf(b.id) && (b.status === "confirmed" || b.status === "in_progress") && (
                <div className="rounded-xl border border-emerald-200 bg-white p-4">
                  <p className="text-sm font-extrabold text-slate-900">
                    {b.status === "in_progress"
                      ? t("You're on the road", "Usted va en ruta")
                      : t(`Where ${driver.firstName} is now`, `Dónde está ${driver.firstName} ahora`)}
                  </p>
                  {b.status === "confirmed" && b.arrived_at && (
                    <p className="text-sm font-bold text-emerald-800">
                      {t("Your driver has arrived at the pickup point.", "Su conductor ya llegó al punto de recogida.")}
                    </p>
                  )}
                  {b.status === "confirmed" && !b.arrived_at && locationOf(b.id)!.eta_at && (
                    <p className="text-sm text-slate-700">
                      {t(
                        `Arriving at your pickup around ${formatScheduledAtFor(locationOf(b.id)!.eta_at, "en").split(" · ").pop()} with current traffic.`,
                        `Llega a su recogida alrededor de las ${formatScheduledAtFor(locationOf(b.id)!.eta_at, "es").split(" · ").pop()} con el tráfico actual.`,
                      )}
                    </p>
                  )}
                  <LiveMap
                    driver={{ lat: locationOf(b.id)!.lat, lng: locationOf(b.id)!.lng, heading: locationOf(b.id)!.heading }}
                    pickup={coordsOf(b.origin_coords)}
                    dropoff={coordsOf(b.destination_coords)}
                    status={b.status}
                    toPickup={storedLine(locationOf(b.id)!.eta_route, coordsOf(b.origin_coords))}
                    toDropoff={dropLines.get(b.id) ?? null}
                    arrived={Boolean(b.arrived_at)}
                    lang={lang}
                    title={t(`Map: ${driver.firstName}`, `Mapa: ${driver.firstName}`)}
                    className="relative mt-2 h-64 w-full rounded-lg border border-slate-200"
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    {t(
                      "Updates by itself. Shown from 3 hours before your pickup until the trip ends.",
                      "Se actualiza sola. Se muestra desde 3 horas antes de su recogida hasta que termina el viaje.",
                    )}
                  </p>
                </div>
              )}

              {b.status === "completed" && driver && (
                ratingOf(b.id) ? (
                  <p className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-900">
                    {t(
                      `You rated ${driver.firstName} ${ratingOf(b.id)} star${ratingOf(b.id) === 1 ? "" : "s"}. Thank you!`,
                      `Usted calificó a ${driver.firstName} con ${ratingOf(b.id)} estrella${ratingOf(b.id) === 1 ? "" : "s"}. ¡Gracias!`,
                    )}
                  </p>
                ) : b.id === toRate?.id ? null : (
                  <RateDriver action={rateDriver} token={token} bookingId={b.id} driverFirstName={driver.firstName} lang={lang} />
                )
              )}

              {b.service_type === "transfer" && ["pending_payment", "pending_bids", "confirmed"].includes(b.status) && (
                <SignEditor
                  action={saveSign}
                  token={token}
                  bookingId={b.id}
                  signText={b.sign_text ?? null}
                  hideName={Boolean(b.sign_hide_name)}
                  guestName={(trip.guest_name as string | null) ?? null}
                  editable={signEditable(b)}
                  lang={lang}
                />
              )}

              {/* The chat of a cancelled booking is closed: our team stays one tap away. */}
              {cancelled && (
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="text-sm text-slate-700">
                    {t(
                      "This booking was cancelled, so its chat is closed. Questions? Our team is glad to help.",
                      "Esta reserva fue cancelada y su chat está cerrado. ¿Tiene preguntas? Nuestro equipo le ayuda con gusto.",
                    )}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <a
                      href={`tel:+${WHATSAPP_NUMBER}`}
                      className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-emerald-700 px-3 text-sm font-bold text-emerald-800 hover:bg-emerald-50"
                    >
                      <Phone className="h-4 w-4" aria-hidden />
                      {t("Call our team", "Llamar a nuestro equipo")}
                    </a>
                    <a
                      href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
                        t(`Hi, I have a question about my cancelled booking ${b.booking_ref}.`, `Hola, tengo una pregunta sobre mi reserva cancelada ${b.booking_ref}.`),
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-3 text-sm font-bold text-white hover:bg-emerald-800"
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden />
                      WhatsApp
                    </a>
                  </div>
                </div>
              )}

              {!cancelled && (
                <div>
                  <h3 className="mb-2 text-sm font-extrabold text-slate-900">{chatTitle(b.service_type)}</h3>
                  <ChatBox
                    bookingId={b.id}
                    viewer={{ kind: "traveller", token }}
                    lang={lang}
                    intro={
                      showDriver
                        ? t(
                            `Questions for ${driver.firstName} or our team? Write here: your phone number stays private. If a reply waits unread, we'll email you.`,
                            `¿Preguntas para ${driver.firstName} o para nuestro equipo? Escriba aquí: su número de teléfono se mantiene privado. Si una respuesta queda sin leer, le avisaremos por correo.`,
                          )
                        : t(
                            "Questions about this booking? Write here. Our team replies here, and if a reply waits unread we'll email you.",
                            "¿Preguntas sobre esta reserva? Escriba aquí. Nuestro equipo responde aquí y, si una respuesta queda sin leer, le avisaremos por correo.",
                          )
                    }
                  />
                </div>
              )}
            </section>
          );
        })}
      </main>
    </div>
  );
}
