"use client";

import { ArrowDown, ArrowRight, Camera, Car, Check, ChevronDown, ExternalLink, Languages, Link2, MapPin, MessageCircle, PencilLine, Ticket, Trash2, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { orSimilar, stopFitsRoute, stopTotalCents } from "@/lib/catalog";
import { entranceLabel, hubName } from "@/lib/catalogEs";
import { priceSeasonForYmd, seasonForYmd } from "@/lib/catalogModel";
import { CUSTOM_STOP_ENTRANCE, CUSTOM_STOP_MINUTES, customStopCents, customStopsProblem, isAskUsError, stopTimeText } from "@/lib/customStops";
import { useCatalog } from "./CatalogContext";
import { BuilderHero, HERO_BUTTON, HERO_CONTROL, HeroField, StepTitle, type BuilderTabs } from "./BuilderHero";
import { PlaceInput } from "./PlaceInput";
import { Photo } from "./site/Photo";
import { usePublicLang, useT } from "./PublicLangContext";
import { localizeServerMessage } from "@/lib/serverMessagesEs";
import { hubPlace, isAirportPickup, isHubPlace, mapsDirectionsUrl, needsRoute, placeSpecFields, type RidePlace, type RideRoute } from "@/lib/places";
import { trackQuoteView, trackVehicleSelect } from "@/lib/analytics";
import { newItemId, whatsAppLink, type CartItem } from "@/lib/cart";
import { saveRide } from "@/lib/rideCart";
import { MIN_NOTICE_HOURS, bookableTimes, firstBookableDate } from "@/lib/bookingNotice";
import { DEFAULT_PICKUP_TIME, PICKUP_TIMES, addDays, formatShortDate, formatTime12h, isValidYmd } from "@/lib/dates";
import { useMinuteClock } from "./useMinuteClock";
import { applyMultiplier, ferryCents, formatDuration, formatUSD, nightPremiumCents, perPersonCents, perPersonShare, quoteTransfer, rideCents, rideDriveCents } from "@/lib/pricing";
import { isNightPickup, nightChip, nightPercent, nightWindow } from "@/lib/nightPremium";
import { MAX_SHARED_PAX, rideLinkQuery, type RideLinkState } from "@/lib/shareLink";
import { MAX_BAGS } from "@/lib/tripRequest";
import { bagsSummary, defaultBags, luggageCapacity } from "@/lib/bags";
import { vehiclePhoto } from "@/lib/photos";
import { ridePromises } from "@/lib/trust";
import { SIGN_MAX, cleanSignText, signTextProblem } from "@/lib/sign";
import { DEFAULT_PREFS, LANGUAGE_LABEL, hasContactDetails, prefsSummary, type DriverLanguage, type RidePrefs } from "@/lib/preferences";

/** Spanish wording of LANGUAGE_LABEL for the /es storefront. */
const LANGUAGE_LABEL_ES: Record<DriverLanguage, string> = {
  english: "Conductor que habla inglés",
  spanish_ok: "Español o inglés básico está bien",
};

export function TransfersView({
  today,
  onAdd,
  onCheckout,
  initial = {},
  suggestion,
  tabs,
  cartItems,
  tripTotalCents,
}: {
  /** Today's date in Costa Rica (YYYY-MM-DD), computed on the server. */
  today: string;
  /** Puts the ride in the trip; a ride already there (same pickup, drop-off, date) is updated (src/lib/rideCart.ts). */
  onAdd: (item: CartItem) => void;
  /** Opens the review and checkout (the trip drawer, or the trip sidebar on wide screens). */
  onCheckout: () => void;
  /** Pre-filled from a shared link or a route page (?from=&to=…), already validated. */
  initial?: Partial<RideLinkState>;
  /** "While you're there" suggestions after a ride is added, shown under the add button. */
  suggestion?: React.ReactNode;
  /** Transfers / Day tours switch, shown in the hero form on phones. */
  tabs: BuilderTabs;
  /** What is in the trip now: the pinned bar shows "Checkout" once this ride is in it. */
  cartItems: CartItem[];
  /** The trip's total as the checkout shows it. */
  tripTotalCents: number;
}) {
  const lang = usePublicLang();
  const t = useT();
  const routeFailed = t("We couldn't work out this route. Please try again.", "No pudimos calcular esta ruta. Por favor, inténtelo de nuevo.");
  const [originPlace, setOriginPlace] = useState<RidePlace>(initial.origin ?? hubPlace("SJO"));
  const [destPlace, setDestPlace] = useState<RidePlace>(initial.destination ?? hubPlace("ManuelAntonio"));
  // The pre-filled SJO → Manuel Antonio is only an example until the traveller picks a place (even
  // the same one) or taps "See prices for this route": no prices are shown for it before that.
  const [routeChosen, setRouteChosen] = useState(false);
  const isExample =
    !routeChosen && !initial.origin && !initial.destination && originPlace.id === hubPlace("SJO").id && destPlace.id === hubPlace("ManuelAntonio").id;
  // Tapping a vehicle card replays the pinned bar's highlight (the count is its key).
  const [picks, setPicks] = useState(0);
  // Our town for each end (a typed place's nearest town): area factor, stops, vehicles.
  const origin = originPlace.hub;
  const destination = destPlace.hub;
  const [pickedDate, setDate] = useState(() => initial.date ?? addDays(today, 14));
  const [pickedTime, setPickupTime] = useState(initial.pickupTime ?? DEFAULT_PICKUP_TIME);
  // Online bookings need MIN_NOTICE_HOURS' notice (Costa Rica time): days and times that are too
  // soon are not offered, and a date or time picked earlier (or from a shared link) that has
  // become too soon moves to the first one still open. Until the browser knows the time, all show.
  const nowAt = useMinuteClock();
  const minDate = nowAt === null ? today : firstBookableDate(nowAt, PICKUP_TIMES);
  const date = isValidYmd(pickedDate) && pickedDate < minDate ? minDate : pickedDate;
  const pickupTimes = useMemo(() => (nowAt === null ? PICKUP_TIMES : bookableTimes(date, PICKUP_TIMES, nowAt)), [nowAt, date]);
  const pickupTime = useMemo(
    () => (pickupTimes.includes(pickedTime) ? pickedTime : (pickupTimes[0] ?? pickedTime)),
    [pickupTimes, pickedTime],
  );
  const [pax, setPax] = useState(initial.pax ?? 2);
  const [vehicleId, setVehicleId] = useState(initial.vehicleId ?? "sedan");
  const [stopIds, setStopIds] = useState<string[]>(initial.stopIds ?? []);
  // "Add your own stop": any place from the place search + how long to stay, in the traveller's order.
  const [ownStops, setOwnStops] = useState<{ place: RidePlace; minutes: number }[]>([]);
  const [copied, setCopied] = useState(false);
  const [showAllStops, setShowAllStops] = useState(false);
  const [notes, setNotes] = useState("");
  const [prefs, setPrefs] = useState<RidePrefs>(DEFAULT_PREFS);
  const [driverNotes, setDriverNotes] = useState("");
  // Bags: large suitcases and carry-ons. null = not changed, so each follows the travellers
  // (1 of each per person) until the traveller picks a number.
  const [largePick, setLargePick] = useState<number | null>(null);
  const [carryPick, setCarryPick] = useState<number | null>(null);
  const largeBags = largePick ?? defaultBags(pax, MAX_BAGS);
  const carryOns = carryPick ?? defaultBags(pax, MAX_BAGS);
  const driverNotesBlocked = hasContactDetails(driverNotes);
  // Name sign at the pickup: the traveller's own text, or "Don't show my name" (src/lib/sign.ts).
  const [signText, setSignText] = useState("");
  const [signHideName, setSignHideName] = useState(false);
  const signProblem = signHideName ? null : signTextProblem(cleanSignText(signText), hasContactDetails);

  // Typed places are priced from Google's road route (fetched through our server).
  const typed = needsRoute(originPlace, destPlace);
  const samePlace = typed ? originPlace.id === destPlace.id : origin === destination;
  const routeKey = typed && !samePlace ? `${originPlace.id}>${destPlace.id}` : "";
  const [routeState, setRouteState] = useState<{ key: string; route?: RideRoute; error?: string }>({ key: "" });
  useEffect(() => {
    if (!routeKey) return;
    const ctrl = new AbortController();
    const q = new URLSearchParams({ from: originPlace.id, to: destPlace.id });
    fetch(`/api/places/route?${q}`, { signal: ctrl.signal })
      .then((res) => res.json() as Promise<{ route?: RideRoute; error?: string }>)
      .then((d) =>
        setRouteState(
          d.route
            ? { key: routeKey, route: d.route }
            : { key: routeKey, error: d.error ? localizeServerMessage(d.error, lang) : routeFailed },
        ),
      )
      .catch(() => {
        if (!ctrl.signal.aborted) setRouteState({ key: routeKey, error: routeFailed });
      });
    return () => ctrl.abort();
  }, [routeKey, originPlace.id, destPlace.id, lang, routeFailed]);
  const route = routeKey && routeState.key === routeKey ? (routeState.route ?? null) : null;
  const routeError = routeKey && routeState.key === routeKey ? routeState.error : undefined;
  const routeLoading = Boolean(routeKey) && routeState.key !== routeKey;
  // Prices can be shown: two of our towns, or the road route has arrived, for a route the traveller chose.
  const priceReady = !samePlace && (!typed || route !== null) && !isExample;

  const catalog = useCatalog();
  // `season` is only for the season note (its own name and percentage). Every price uses
  // `priceSeason`: the season × the date's busy-day factor (src/lib/demandPricing.ts), which is
  // never shown as a label; the traveller just sees the price for the date.
  const season = useMemo(() => seasonForYmd(date, catalog), [date, catalog]);
  const priceSeason = useMemo(() => priceSeasonForYmd(date, catalog), [date, catalog]);
  // Cards show prices for the chosen date, so they add up to the total below.
  const seasonal = (cents: number) => applyMultiplier(cents, priceSeason.multiplierBps);
  const seasonPct = Math.round((season.multiplierBps - 10000) / 100);
  // Night pickup: the ride itself costs a percentage more (values from /admin/pricing).
  const night = catalog.nightPremium;
  const nightPickup = isNightPickup(pickupTime, night);

  // A stop is offered only when it sits on the road between pickup and drop-off.
  const availableStops = useMemo(
    () => catalog.stops.filter((s) => stopFitsRoute(s, origin, destination)),
    [catalog, origin, destination],
  );

  const availableVehicles = useMemo(
    () =>
      catalog.vehicles.filter(
        (v) =>
          v.maxPax >= pax &&
          (!v.onlyForHubs ||
            v.onlyForHubs.includes(origin) ||
            v.onlyForHubs.includes(destination)),
      ),
    [catalog, pax, origin, destination],
  );

  // Keep the selected vehicle valid when pax or route changes.
  // No vehicle fits (e.g. a large group after the van was switched off in /admin):
  // still show a price for reference, but don't allow adding the ride.
  const noVehicleFits = availableVehicles.length === 0;
  const effectiveVehicleId = availableVehicles.some((v) => v.id === vehicleId)
    ? vehicleId
    : (availableVehicles[0]?.id ?? catalog.vehicles[0].id);
  const selectedVehicle = catalog.vehicles.find((v) => v.id === effectiveVehicleId);
  // Economy is a direct ride: no stops, and the driver speaks Spanish (basic English at most).
  const stopsAllowed = selectedVehicle?.allowsStops ?? true;
  const spanishDriver = selectedVehicle?.spanishSpeakingDriver ?? false;
  const effectiveStopIds = useMemo(
    () => (stopsAllowed ? stopIds.filter((id) => availableStops.some((s) => s.id === id)) : []),
    [stopsAllowed, stopIds, availableStops],
  );
  const effectivePrefs: RidePrefs = spanishDriver ? { ...prefs, language: "spanish_ok" } : prefs;
  // "4 large bags + 4 carry-ons" / "4 maletas grandes + 4 de mano" for the trip summary and the extras line.
  const bagWords = [bagsSummary(largeBags, carryOns, lang)];
  const stopsKey = effectiveStopIds.join(",");

  // The traveller's own stops. What each adds to the drive comes from our server (Google's road
  // route through the stops minus the direct route); the server works it out again when the trip is sent.
  const ownLimits = catalog.customStopLimits;
  const effectiveOwn = useMemo(() => (stopsAllowed && !samePlace ? ownStops : []), [stopsAllowed, samePlace, ownStops]);
  const ownIds = effectiveOwn.map((s) => s.place.id).join(",");
  const ownKey = ownIds ? `${originPlace.id}>${destPlace.id}|${ownIds}` : "";
  const [ownState, setOwnState] = useState<{ key: string; detours?: { id: string; detourKm: number; detourMin: number }[]; error?: string }>({ key: "" });
  useEffect(() => {
    if (!ownKey) return;
    const ctrl = new AbortController();
    // A short pause, so adding or removing several stops in a row asks once.
    const timer = window.setTimeout(() => {
      const q = new URLSearchParams({ from: originPlace.id, to: destPlace.id, stops: ownIds });
      fetch(`/api/places/stops?${q}`, { signal: ctrl.signal })
        .then((res) => res.json() as Promise<{ stops?: { id: string; detourKm: number; detourMin: number }[]; error?: string }>)
        .then((d) => setOwnState(d.stops ? { key: ownKey, detours: d.stops } : { key: ownKey, error: d.error || "We couldn't check the road distance for your stops. Please try again." }))
        .catch(() => {
          if (!ctrl.signal.aborted) setOwnState({ key: ownKey, error: "We couldn't check the road distance for your stops. Please try again." });
        });
    }, 400);
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [ownKey, ownIds, originPlace.id, destPlace.id]);
  const ownDetours = ownKey && ownState.key === ownKey ? ownState.detours : undefined;
  const ownLoading = Boolean(ownKey) && ownState.key !== ownKey;
  // Each own stop with its detour, once the server has answered.
  const ownPriced = useMemo(
    () =>
      ownDetours && ownDetours.length === effectiveOwn.length
        ? effectiveOwn.map((s, i) => ({ id: s.place.id, label: s.place.label, minutes: s.minutes, detourKm: ownDetours[i].detourKm, detourMin: ownDetours[i].detourMin }))
        : null,
    [ownDetours, effectiveOwn],
  );
  const catalogStopMinutes = catalog.stops.filter((s) => effectiveStopIds.includes(s.id)).reduce((n, s) => n + s.durationMin, 0);
  // Why the own stops can't be booked online (server's answer first, then the limits), in English.
  const ownProblem =
    effectiveOwn.length === 0
      ? null
      : ((ownKey && ownState.key === ownKey ? ownState.error : undefined) ?? customStopsProblem(ownPriced ?? effectiveOwn, catalogStopMinutes, ownLimits));
  // Own stops that are part of the price right now.
  const ownInPrice = useMemo(() => (ownPriced && !ownProblem ? ownPriced : []), [ownPriced, ownProblem]);
  const ownBlocked = effectiveOwn.length > 0 && (ownLoading || !ownPriced || Boolean(ownProblem));

  // Shareable link: mirror the ride choices in the address bar (debounced), never personal details.
  const skipFirstSync = useRef(true);
  useEffect(() => {
    if (skipFirstSync.current) {
      skipFirstSync.current = false;
      return;
    }
    // The example route stays out of the address: a link (or coming back to this tab) never
    // turns the example into a route the traveller "chose".
    if (isExample) return;
    const timer = window.setTimeout(() => {
      const q = rideLinkQuery(
        { origin: originPlace, destination: destPlace, date, pickupTime, pax, vehicleId: effectiveVehicleId, stopIds: stopsKey ? stopsKey.split(",") : [] },
        window.location.search,
      );
      if (`?${q}` !== window.location.search) {
        window.history.replaceState(null, "", `${window.location.pathname}?${q}${window.location.hash}`);
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [isExample, originPlace, destPlace, date, pickupTime, pax, effectiveVehicleId, stopsKey]);

  async function copyLink() {
    try {
      const q = rideLinkQuery(
        { origin: originPlace, destination: destPlace, date, pickupTime, pax, vehicleId: effectiveVehicleId, stopIds: effectiveStopIds },
        window.location.search,
      );
      await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}?${q}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      /* clipboard blocked: the address bar already has the link */
    }
  }

  const quote = useMemo(
    () =>
      quoteTransfer({
        origin,
        destination,
        vehicleId: effectiveVehicleId,
        stopIds: effectiveStopIds,
        customStops: ownInPrice,
        season: priceSeason,
        catalog,
        route,
        pax,
        pickupTime,
      }),
    [origin, destination, effectiveVehicleId, effectiveStopIds, ownInPrice, priceSeason, catalog, route, pax, pickupTime],
  );

  // SJO / LIR pickups, picked from the list or typed: flight tracking and free waiting apply.
  const airportPickup = isAirportPickup(originPlace);
  // Our towns are named in the page's language; a typed place keeps the name Google gave it.
  const nameOf = (p: RidePlace) => (isHubPlace(p) ? hubName(p.hub, lang) : p.label);
  const originName = nameOf(originPlace);
  const destName = nameOf(destPlace);
  const paxWord = (n: number) => t(`${n} passenger${n > 1 ? "s" : ""}`, `${n} pasajero${n > 1 ? "s" : ""}`);
  const duration = (min: number) => formatDuration(min, lang);
  const vehicle = catalog.vehicles.find((v) => v.id === effectiveVehicleId)!;
  const selectedStops = catalog.stops.filter((s) => effectiveStopIds.includes(s.id));
  const cantAdd = !priceReady || noVehicleFits || driverNotesBlocked || Boolean(signProblem) || ownBlocked;
  // Why "Continue" is greyed out, said next to it (the details are where each field is).
  const cantAddWhy = noVehicleFits
    ? t(`No vehicle for ${pax} passengers on this route online. Ask us on WhatsApp and we'll arrange it.`, `No hay un vehículo en línea para ${pax} pasajeros en esta ruta. Escríbanos por WhatsApp y lo organizamos.`)
    : ownBlocked && ownProblem
      ? t("Change or remove your own stops below to continue.", "Cambie o quite sus propias paradas abajo para continuar.")
      : driverNotesBlocked
        ? t("Remove the phone number, email or link from the message for your driver (Extras) to continue.", "Quite el teléfono, correo o enlace del mensaje para su conductor (Extras) para continuar.")
        : signProblem
          ? t("Check the name on the sign (in the summary) to continue.", "Revise el nombre en el rótulo (en el resumen) para continuar.")
          : null;
  // Every stop's name for the trip summary and messages: the catalog's, then the traveller's own.
  const stopNames = [...selectedStops.map((s) => s.name), ...effectiveOwn.map((s) => `${s.place.label} (${stopTimeText(s.minutes)})`)];
  const price = (cents: number) => (priceReady ? formatUSD(cents) : "…");
  // Car price on a vehicle card: the ride for the date + ferries for this group.
  const ferry = ferryCents(route, pax, catalog);
  // Same order as quoteTransfer(): ride × season, + the night premium on the driving part, + ferries.
  const carCents = (v: (typeof catalog.vehicles)[number]) =>
    seasonal(rideCents(origin, destination, v, catalog, route)) +
    nightPremiumCents(rideDriveCents(origin, destination, v, catalog, route), priceSeason.multiplierBps, pickupTime, night) +
    ferry;

  // "See prices · from $X": the cheapest vehicle that fits this group, named under the button.
  const fromVehicle = availableVehicles.reduce<(typeof availableVehicles)[number] | null>(
    (best, v) => (best === null || carCents(v) < carCents(best) ? v : best),
    null,
  );
  const fromCarCents = fromVehicle ? carCents(fromVehicle) : quote.totalCents;

  // Measurement (only with the visitor's consent, src/lib/analytics.ts): our towns by their
  // code, a typed hotel or address only as "custom". Never the place itself.
  const gaFrom = isHubPlace(originPlace) ? origin : "custom";
  const gaTo = isHubPlace(destPlace) ? destination : "custom";
  const vehicleCount = availableVehicles.length;
  useEffect(() => {
    if (priceReady && vehicleCount > 0) trackQuoteView({ from: gaFrom, to: gaTo, vehicleCount, fromCents: fromCarCents });
  }, [priceReady, gaFrom, gaTo, vehicleCount, fromCarCents]);

  function toggleStop(id: string) {
    setStopIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  /** The ride as it would go in the trip (the id is given when it is saved). */
  function rideItem(id: string): CartItem {
    const names = stopNames.join(", ");
    const stopsText = stopNames.length
      ? t(
          ` + ${stopNames.length} stop${stopNames.length > 1 ? "s" : ""} (${names})`,
          ` + ${stopNames.length} parada${stopNames.length > 1 ? "s" : ""} (${names})`,
        )
      : "";
    const paxText = t(`${pax} pax`, paxWord(pax));
    const prefWords = [...bagWords, ...prefsSummary(effectivePrefs, lang)];
    return {
      kind: "transfer",
      id,
      title: `${originName} → ${destName}`,
      detail: `${vehicle.name}, ${paxText}${stopsText}${notes ? ` — ${notes}` : ""}` + (prefWords.length ? ` · ${prefWords.join(", ")}` : ""),
      date,
      totalCents: quote.totalCents,
      spec: {
        kind: "transfer",
        ...placeSpecFields(originPlace, destPlace),
        vehicleId: effectiveVehicleId,
        stopIds: effectiveStopIds,
        ...(ownInPrice.length ? { customStops: ownInPrice.map(({ id, label, minutes }) => ({ id, label, minutes })) } : {}),
        pax,
        pickupTime,
        notes: notes.trim() || undefined,
        prefs: effectivePrefs,
        driverNotes: driverNotes.trim() || undefined,
        bags: largeBags,
        carryOns,
        ...(signHideName ? { signHideName: true } : cleanSignText(signText) ? { signText: cleanSignText(signText) } : {}),
      },
    };
  }

  // This exact ride is already in the trip: the pinned bar offers "Checkout" instead of "Continue".
  const rideInTrip = !cantAdd && saveRide(cartItems, rideItem("")).result === "unchanged";

  /** "Continue": put the ride in the trip (or update it there) and open the review and checkout. */
  function continueToCheckout() {
    if (cantAdd) return;
    onAdd(rideItem(newItemId()));
    onCheckout();
  }

  /** Example route or no price yet: take the traveller to the "From" field. */
  function enterRoute() {
    const box = document.getElementById("ride-route");
    box?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    box?.querySelector("input")?.focus({ preventScroll: true });
  }

  const routeWhatsApp = whatsAppLink(
    t(
      `Hi! I'm looking at a private transfer ${originName} → ${destName} on ${date} at ${formatTime12h(pickupTime)} (Costa Rica time) for ${pax} passengers${
        stopNames.length ? ` with stops at ${stopNames.join(", ")}` : ""
      }. ${priceReady && !ownBlocked ? `Quoted ${formatUSD(quote.totalCents)}.` : ""} Can you confirm availability?`,
      `¡Hola! Estoy viendo un traslado privado ${originName} → ${destName} el ${date} a las ${formatTime12h(pickupTime, "es")} (hora de Costa Rica) para ${paxWord(pax)}${
        stopNames.length ? ` con paradas en ${stopNames.join(", ")}` : ""
      }. ${priceReady && !ownBlocked ? `Precio cotizado: ${formatUSD(quote.totalCents)}.` : ""} ¿Me pueden confirmar la disponibilidad?`,
    ),
  );

  // Short names for the pinned bar: "SJO Airport → Manuel Antonio".
  const shortRoute = `${originName.split(" /")[0]} → ${destName.split(" /")[0]}`;
  // Long stop lists start folded to three cards (plus any already picked).
  const STOPS_SHOWN = 3;
  const stopsFolded = availableStops.length > STOPS_SHOWN && !showAllStops;
  const shownStops = stopsFolded
    ? availableStops.filter((s, i) => i < STOPS_SHOWN || effectiveStopIds.includes(s.id))
    : availableStops;
  const prefWordsNow = [...bagWords, ...prefsSummary(effectivePrefs, lang)];
  const continueLabel = priceReady
    ? t(`Continue · ${formatUSD(quote.totalCents)}`, `Continuar · ${formatUSD(quote.totalCents)}`)
    : t("Continue", "Continuar");
  const exampleNote = t("Example route — enter your own to see your price.", "Ruta de ejemplo: ingrese la suya para ver su precio.");
  const enterRouteLabel = t("Enter your route", "Ingrese su ruta");

  return (
    <section className="space-y-5 pb-20 xl:pb-0">
      {/* 1 · ROUTE & DATE: the hero form */}
      <BuilderHero
        tabs={tabs}
        title={t("Private transfers across Costa Rica", "Traslados privados por toda Costa Rica")}
        text={t(
          "Fixed price per car. Cancel up to 24 h before for a refund (minus card fee). Add sightseeing stops on the way.",
          "Precio fijo por vehículo. Reembolso si cancela hasta 24 h antes (menos la comisión de la tarjeta). Agregue paradas turísticas en el camino.",
        )}
      >
        <div id="ride-route" className="grid grid-cols-2 gap-x-2 gap-y-2.5 scroll-mt-24">
          <div className="col-span-2">
            <PlaceInput
              label={t("From", "Desde")}
              value={originPlace}
              onChange={(p) => {
                setOriginPlace(p);
                setRouteChosen(true);
              }}
            />
          </div>
          <div className="col-span-2">
            <PlaceInput
              label={t("To", "Hasta")}
              value={destPlace}
              onChange={(p) => {
                setDestPlace(p);
                setRouteChosen(true);
              }}
            />
          </div>
          <HeroField label={t("Date", "Fecha")}>
            <input type="date" value={date} min={minDate} onChange={(e) => setDate(e.target.value)} className={HERO_CONTROL} />
          </HeroField>
          <HeroField label={t("Pickup time", "Hora de recogida")}>
            <select
              value={pickupTime}
              onChange={(e) => setPickupTime(e.target.value)}
              aria-describedby="pickup-time-hint"
              className={HERO_CONTROL}
            >
              {pickupTimes.map((pt) => (
                <option key={pt} value={pt}>
                  {formatTime12h(pt, lang)}
                  {isNightPickup(pt, night) ? ` · +${nightPercent(night)}` : ""}
                </option>
              ))}
            </select>
          </HeroField>
          <HeroField label={t("Travellers", "Viajeros")} className="col-span-2">
            <select value={pax} onChange={(e) => setPax(Number(e.target.value))} className={HERO_CONTROL}>
              {Array.from({ length: MAX_SHARED_PAX }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {t(`${n} traveller${n > 1 ? "s" : ""}`, `${n} viajero${n > 1 ? "s" : ""}`)}
                </option>
              ))}
            </select>
          </HeroField>
        </div>
        <p id="pickup-time-hint" className={airportPickup ? "mt-1.5 text-xs text-slate-600" : "sr-only"}>
          {t(
            "Costa Rica time. For airport pickups, enter your flight's landing time.",
            "Hora de Costa Rica. Para recogidas en aeropuerto, indique la hora de aterrizaje de su vuelo.",
          )}
        </p>
        {pickupTimes.length < PICKUP_TIMES.length && (
          <p className="mt-1.5 text-xs text-slate-600">
            {t(
              `Online bookings need ${MIN_NOTICE_HOURS} hours' notice. Sooner? Message us on WhatsApp.`,
              `Las reservas en línea necesitan ${MIN_NOTICE_HOURS} horas de anticipación. ¿Antes? Escríbanos por WhatsApp.`,
            )}
          </p>
        )}
        {nightPickup && (
          <p className="mt-1.5 text-xs font-bold text-amber-800" aria-live="polite">
            {t(
              `${nightChip(night, "en")}: rides that start ${nightWindow(night)} cost ${nightPercent(night)} more.`,
              `${nightChip(night, "es")}: los traslados que empiezan ${nightWindow(night, "es")} cuestan un ${nightPercent(night)} más.`,
            )}
          </p>
        )}
        {samePlace && (
          <p role="alert" className="mt-2 text-sm font-semibold text-red-700">
            {t("Pick a different drop-off to see prices.", "Elija un destino diferente para ver los precios.")}
          </p>
        )}
        {routeLoading && (
          <p className="mt-2 text-sm font-semibold text-slate-600" aria-live="polite">
            {t("Checking the road distance…", "Verificando la distancia por carretera…")}
          </p>
        )}
        {routeError && (
          <p role="alert" className="mt-2 text-sm font-semibold text-red-700">
            {routeError}
          </p>
        )}
        <button
          type="button"
          onClick={() => {
            // On the example, this button is how a traveller says "yes, this is my route".
            setRouteChosen(true);
            document
              .getElementById("step-vehicle")
              ?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
          }}
          className={HERO_BUTTON}
        >
          {isExample
            ? t("See prices for this route", "Ver precios de esta ruta")
            : priceReady
              ? t(`See prices · from ${formatUSD(fromCarCents)}`, `Ver precios · desde ${formatUSD(fromCarCents)}`)
              : t("See prices", "Ver precios")}
          <ArrowDown className="h-4 w-4" aria-hidden />
        </button>
        {isExample ? (
          <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1.5 text-center text-xs font-bold text-amber-900">{exampleNote}</p>
        ) : (
          priceReady &&
          fromVehicle && (
            // What "from $X" means: the cheapest vehicle for this group, its real capacity, per car.
            <p className="mt-2 text-center text-xs font-semibold text-slate-600">
              {t(
                `From ${formatUSD(fromCarCents)} · ${fromVehicle.name}, up to ${fromVehicle.maxPax} traveller${fromVehicle.maxPax > 1 ? "s" : ""}, per car`,
                `Desde ${formatUSD(fromCarCents)} · ${fromVehicle.name}, hasta ${fromVehicle.maxPax} viajero${fromVehicle.maxPax > 1 ? "s" : ""}, por vehículo`,
              )}
            </p>
          )
        )}
      </BuilderHero>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          {/* 2 · VEHICLE (fixed price per car) */}
          <div id="step-vehicle" className="scroll-mt-20">
            <Card>
              <StepTitle n={2} icon={<Car className="w-5 h-5 text-emerald-700" aria-hidden />}>
                {t("Choose your vehicle", "Elija su vehículo")}
              </StepTitle>

              <p className="mt-2 text-sm text-slate-600">
                {t(
                  "Fixed price per car, confirmed before you pay. No fuel surcharge.",
                  "Precio fijo por vehículo, confirmado antes de pagar. Sin recargo por combustible.",
                )}
              </p>
              {isExample && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3">
                  <p className="text-sm font-bold text-amber-900">{exampleNote}</p>
                  <button
                    type="button"
                    onClick={enterRoute}
                    className="min-h-11 shrink-0 rounded-xl border border-amber-400 bg-white px-3 text-sm font-extrabold text-slate-900 hover:bg-amber-100 inline-flex items-center gap-1.5"
                  >
                    <PencilLine className="h-4 w-4" aria-hidden /> {enterRouteLabel}
                  </button>
                </div>
              )}
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {availableVehicles.map((v) => {
                  const on = v.id === effectiveVehicleId;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setVehicleId(v.id);
                        setPicks((n) => n + 1);
                        if (priceReady) trackVehicleSelect({ from: gaFrom, to: gaTo, vehicleId: v.id, priceCents: carCents(v) });
                      }}
                      aria-pressed={on}
                      className={`relative flex gap-3 text-left rounded-xl border-2 p-2.5 transition ${
                        on
                          ? "border-emerald-700 bg-emerald-50 ring-2 ring-emerald-700 ring-offset-2 shadow-md"
                          : "border-slate-200 hover:border-emerald-400 bg-white"
                      }`}
                    >
                      <Photo
                        id={vehiclePhoto(v.id)}
                        lang={lang}
                        decorative
                        sizes="112px"
                        className="w-24 sm:w-28 shrink-0 self-start aspect-[4/3] rounded-lg"
                      />
                      <span className="min-w-0 flex-1 py-0.5">
                        {on ? (
                          <span className="float-right ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-700 px-2.5 py-1 text-xs font-extrabold text-white">
                            <Check className="h-3.5 w-3.5" strokeWidth={4} aria-hidden /> {t("Selected", "Elegido")}
                          </span>
                        ) : (
                          // An empty circle: the card can be picked.
                          <span className="float-right ml-2 mt-0.5 h-5 w-5 rounded-full border-2 border-slate-300 bg-white" aria-hidden />
                        )}
                        <span className="block text-[15px] font-extrabold leading-snug text-slate-900">{v.name}</span>
                        {orSimilar(v.exampleModels, lang) && (
                          <span className="block text-xs font-semibold text-slate-600">{orSimilar(v.exampleModels, lang)}</span>
                        )}
                        <span className="mt-0.5 block text-xs font-bold text-amber-800">{v.badge}</span>
                        <span className="mt-1 flex items-center gap-1 text-xs text-slate-600">
                          <Users className="w-3.5 h-3.5 shrink-0" aria-hidden /> {t("Up to", "Hasta")} {v.maxPax} · {v.luggage}
                        </span>
                        {isExample ? (
                          <span className="mt-1.5 block text-xs font-bold text-slate-600">
                            {t("Enter your route to see the price", "Ingrese su ruta para ver el precio")}
                          </span>
                        ) : (
                          <>
                            <span className="mt-1.5 block text-lg font-extrabold text-emerald-700">
                              {price(carCents(v))} <span className="text-xs font-bold text-slate-600">{t("per car", "por vehículo")}</span>
                            </span>
                            <span className="block text-xs font-semibold text-slate-600">
                              {t(
                                `from ${price(perPersonCents(carCents(v), v.maxPax))} per person (${perPersonShare(v.maxPax)} travellers)`,
                                `desde ${price(perPersonCents(carCents(v), v.maxPax))} por persona (${perPersonShare(v.maxPax)} viajeros)`,
                              )}
                            </span>
                          </>
                        )}
                        {ferry > 0 && (
                          <span className="block text-xs font-semibold text-slate-600">{t("Ferry fares included", "Tarifas del ferry incluidas")}</span>
                        )}
                        {seasonPct !== 0 && (
                          <span className="block text-xs font-bold text-amber-800">
                            {season.name} {seasonPct > 0 ? "+" : "−"}
                            {Math.abs(seasonPct)}%
                          </span>
                        )}
                        {nightPickup && <span className="block text-xs font-bold text-amber-800">{nightChip(night, lang)}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
              {/* The one next step, right under the cards: the chosen vehicle, its total, and Continue. */}
              {!isExample && (
                <div className="mt-4 rounded-xl border-2 border-emerald-700 bg-emerald-50 p-3 sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
                  <p className="text-sm text-slate-700" aria-live="polite">
                    <span className="flex items-center gap-1.5 font-extrabold text-slate-900">
                      <Check className="h-4 w-4 shrink-0 text-emerald-700" strokeWidth={3} aria-hidden />
                      {vehicle.name}
                      {effectiveStopIds.length + effectiveOwn.length > 0 &&
                        t(
                          ` + ${effectiveStopIds.length + effectiveOwn.length} stop${effectiveStopIds.length + effectiveOwn.length > 1 ? "s" : ""}`,
                          ` + ${effectiveStopIds.length + effectiveOwn.length} parada${effectiveStopIds.length + effectiveOwn.length > 1 ? "s" : ""}`,
                        )}
                    </span>
                    <span className="block">
                      {t("Total", "Total")} <span className="text-lg font-extrabold text-emerald-700">{price(quote.totalCents)}</span>{" "}
                      <span className="text-xs font-semibold text-slate-600">{t("per car, for your whole group", "por vehículo, para todo su grupo")}</span>
                    </span>
                  </p>
                  <button
                    type="button"
                    onClick={continueToCheckout}
                    disabled={cantAdd}
                    data-testid="ride-continue"
                    className="mt-3 sm:mt-0 w-full sm:w-auto min-h-12 shrink-0 rounded-xl bg-emerald-700 px-5 text-[15px] font-extrabold text-white shadow-md hover:bg-emerald-600 disabled:opacity-50 inline-flex items-center justify-center gap-2 transition"
                  >
                    {continueLabel} <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
                  </button>
                  {cantAddWhy && <p className="mt-2 w-full text-sm font-semibold text-amber-800 sm:basis-full">{cantAddWhy}</p>}
                  <p className="mt-2 text-xs text-slate-600 sm:hidden">
                    {stopsAllowed
                      ? t("Optional: add sightseeing stops and extras below, before or after you continue.", "Opcional: agregue paradas y extras abajo, antes o después de continuar.")
                      : t("Optional: extras below, before or after you continue.", "Opcional: extras abajo, antes o después de continuar.")}
                  </p>
                </div>
              )}
              {/* The pictures are stock photos of each body type until we have photos of our own vehicles (docs/PHOTOS.md). */}
              <p className="mt-2 text-xs text-slate-500">{t("Photos show example vehicles.", "Las fotos muestran vehículos de ejemplo.")}</p>
              <LuggageHint luggage={selectedVehicle?.luggage} largeBags={largeBags} />
              <RidePromises airport={airportPickup} />
            </Card>
          </div>

          {/* 3 · STOPS */}
          <Card>
            <div className="flex items-start justify-between gap-3">
              <StepTitle n={3} icon={<Camera className="w-5 h-5 text-emerald-700" aria-hidden />}>
                {t("Make it a sightseeing ride", "Conviértalo en un traslado con paradas")}
              </StepTitle>
              <span className="text-xs font-bold bg-emerald-100 text-emerald-900 px-2.5 py-1 rounded-full whitespace-nowrap">
                {effectiveStopIds.length + effectiveOwn.length} {t("added", effectiveStopIds.length + effectiveOwn.length === 1 ? "agregada" : "agregadas")}
              </span>
            </div>
            <p className="mt-1 mb-3 text-sm text-slate-600">
              {t(
                "Optional paid stops on the road between your pickup and drop-off. Your driver waits with your luggage in the locked vehicle while you explore.",
                "Paradas opcionales con costo en el camino entre su recogida y su destino. Su conductor espera con su equipaje en el vehículo cerrado con llave mientras usted explora.",
              )}
            </p>
            {!stopsAllowed ? (
              <p className="text-sm text-slate-600 rounded-xl bg-slate-50 border border-slate-200 p-3">
                {t(
                  `${selectedVehicle?.name ?? "This vehicle"} is a direct ride without stops. Choose another vehicle above to add sightseeing stops.`,
                  `${selectedVehicle?.name ?? "Este vehículo"} es un traslado directo sin paradas. Elija otro vehículo arriba para agregar paradas turísticas.`,
                )}
              </p>
            ) : availableStops.length === 0 ? (
              <p className="text-sm text-slate-600">
                {ownLimits.maxStops > 0
                  ? t("No ready-made stops on this route yet. Add your own below.", "Aún no hay paradas listas en esta ruta. Agregue la suya abajo.")
                  : t(
                      "No stops on this route yet. Ask us on WhatsApp if you have one in mind.",
                      "Aún no hay paradas en esta ruta. Escríbanos por WhatsApp si tiene alguna en mente.",
                    )}
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {shownStops.map((s) => {
                    const on = effectiveStopIds.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => toggleStop(s.id)}
                        aria-pressed={on}
                        className={`text-left rounded-xl border-2 p-3.5 transition ${
                          on ? "border-emerald-700 bg-emerald-50" : "border-slate-200 hover:border-emerald-300 bg-white"
                        }`}
                      >
                        <span className="flex items-start justify-between gap-2">
                          <span className="text-[15px] font-extrabold leading-snug text-slate-900">{s.name}</span>
                          <span
                            className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 ${
                              on ? "border-emerald-700 bg-emerald-700 text-white" : "border-slate-300 bg-white"
                            }`}
                            aria-hidden
                          >
                            {on && <Check className="h-3.5 w-3.5" strokeWidth={4} />}
                          </span>
                        </span>
                        <span className="mt-1 block text-sm font-extrabold text-emerald-700">
                          +{formatUSD(seasonal(stopTotalCents(s, pax)))}
                          {s.tourPerPersonCents > 0
                            ? t(` for ${pax} traveller${pax > 1 ? "s" : ""}`, ` para ${pax} viajero${pax > 1 ? "s" : ""}`)
                            : ""}{" "}
                          · {t("adds", "agrega")} {duration(s.durationMin)}
                        </span>
                        <span className="mt-1 block text-sm text-slate-600">{s.description}</span>
                        {s.tourPerPersonCents > 0 && (
                          <span className="mt-1 block text-xs text-slate-600">
                            {t(
                              `Guided visit ${formatUSD(seasonal(s.tourPerPersonCents))} per person + ${formatUSD(seasonal(s.priceCents))} driver time`,
                              `Visita guiada ${formatUSD(seasonal(s.tourPerPersonCents))} por persona + ${formatUSD(seasonal(s.priceCents))} por el tiempo del conductor`,
                            )}
                          </span>
                        )}
                        <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-slate-600">
                          <Ticket className="w-3.5 h-3.5" aria-hidden />
                          {entranceLabel(s.entrance, lang)}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {availableStops.length > STOPS_SHOWN && (
                  <button
                    type="button"
                    onClick={() => setShowAllStops((x) => !x)}
                    aria-expanded={!stopsFolded}
                    className="mt-3 w-full min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-emerald-800 hover:border-emerald-500 flex items-center justify-center gap-1.5"
                  >
                    {stopsFolded
                      ? t(`Show all ${availableStops.length} stops on this route`, `Ver las ${availableStops.length} paradas de esta ruta`)
                      : t("Show fewer stops", "Ver menos paradas")}
                    <ChevronDown className={`h-4 w-4 transition ${stopsFolded ? "" : "rotate-180"}`} aria-hidden />
                  </button>
                )}
              </>
            )}

            {/* Add your own stop: any place from the place search, priced by waiting time + extra driving. */}
            {stopsAllowed && !samePlace && ownLimits.maxStops > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <h3 className="text-[15px] font-extrabold text-slate-900">{t("Add your own stop", "Agregue su propia parada")}</h3>
                <p className="mt-1 text-sm text-slate-600">
                  {t(
                    `A waterfall, a garden, a restaurant: search any place and choose how long you stay. Up to ${ownLimits.maxStops} stops, in the order you add them. The price is the waiting time plus the extra driving.`,
                    `Una catarata, un jardín, un restaurante: busque cualquier lugar y elija cuánto tiempo se queda. Hasta ${ownLimits.maxStops} paradas, en el orden en que las agrega. El precio es el tiempo de espera más el recorrido adicional.`,
                  )}
                </p>
                {effectiveOwn.length > 0 && (
                  <ol className="mt-3 space-y-2">
                    {effectiveOwn.map((s, i) => {
                      const priced = ownPriced?.[i];
                      return (
                        <li key={s.place.id} className="rounded-xl border-2 border-emerald-700 bg-emerald-50 p-3.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="min-w-0 text-[15px] font-extrabold leading-snug text-slate-900">
                              {i + 1}. {s.place.label}
                            </p>
                            <button
                              type="button"
                              onClick={() => setOwnStops((prev) => prev.filter((x) => x.place.id !== s.place.id))}
                              aria-label={t(`Remove ${s.place.label}`, `Quitar ${s.place.label}`)}
                              className="-mr-1.5 -mt-1.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-white hover:text-red-700"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden />
                            </button>
                          </div>
                          <label className="mt-1 flex items-center gap-2 text-sm font-semibold text-slate-700">
                            {t("Time there", "Tiempo en el lugar")}
                            <select
                              value={s.minutes}
                              onChange={(e) =>
                                setOwnStops((prev) => prev.map((x) => (x.place.id === s.place.id ? { ...x, minutes: Number(e.target.value) } : x)))
                              }
                              className="min-h-11 rounded-lg border border-slate-300 bg-white px-2 text-base font-bold"
                            >
                              {CUSTOM_STOP_MINUTES.filter((m) => m <= ownLimits.maxWaitMinutes).map((m) => (
                                <option key={m} value={m}>
                                  {stopTimeText(m)}
                                </option>
                              ))}
                            </select>
                          </label>
                          <p className="mt-1 text-sm font-extrabold text-emerald-700" aria-live="polite">
                            {priced && !ownProblem
                              ? `+${formatUSD(seasonal(customStopCents(priced, catalog)))}`
                              : ownLoading || (!ownPriced && !ownProblem)
                                ? t("Working out the price…", "Calculando el precio…")
                                : ""}
                            {priced && !ownProblem && (
                              <span className="font-semibold text-slate-600">
                                {" · "}
                                {priced.detourMin > 0 || priced.detourKm > 0
                                  ? t(
                                      `adds ${Math.round(priced.detourKm)} km / ${duration(priced.detourMin)} of driving`,
                                      `agrega ${Math.round(priced.detourKm)} km / ${duration(priced.detourMin)} de recorrido`,
                                    )
                                  : t("on your way", "queda de camino")}
                              </span>
                            )}
                          </p>
                          <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-slate-600">
                            <Ticket className="w-3.5 h-3.5 shrink-0" aria-hidden />
                            {CUSTOM_STOP_ENTRANCE[lang]}
                          </p>
                        </li>
                      );
                    })}
                  </ol>
                )}
                {ownProblem && (
                  <p role="alert" className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-900">
                    {localizeServerMessage(ownProblem, lang)}{" "}
                    {isAskUsError(ownProblem) && (
                      <a href={routeWhatsApp} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-extrabold text-emerald-800 underline">
                        {t("Message us on WhatsApp", "Escríbanos por WhatsApp")}
                      </a>
                    )}
                  </p>
                )}
                {effectiveOwn.length < ownLimits.maxStops ? (
                  <div className="mt-3">
                    <PlaceInput
                      label={effectiveOwn.length ? t("Add another stop", "Agregar otra parada") : t("Search a place to stop at", "Busque un lugar donde parar")}
                      value={null}
                      towns={false}
                      placeholder={t("e.g. La Fortuna Waterfall", "p. ej. Catarata La Fortuna")}
                      onChange={(place) =>
                        setOwnStops((prev) =>
                          prev.some((x) => x.place.id === place.id) || place.id === originPlace.id || place.id === destPlace.id
                            ? prev
                            : [...prev, { place, minutes: 60 }],
                        )
                      }
                    />
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-slate-600">
                    {t(
                      `That's the most stops of your own on one ride (${ownLimits.maxStops}). For a longer route, message us and we'll quote it.`,
                      `Ese es el máximo de paradas propias en un traslado (${ownLimits.maxStops}). Para un recorrido más largo, escríbanos y le cotizamos.`,
                    )}{" "}
                    <a href={routeWhatsApp} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-extrabold text-emerald-800 underline">
                      {t("Message us on WhatsApp", "Escríbanos por WhatsApp")}
                    </a>
                  </p>
                )}
              </div>
            )}
          </Card>

          {/* 4 · DRIVER & EXTRAS (all optional, folded) */}
          <details className="group bg-white rounded-2xl shadow-sm border border-slate-200">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 sm:px-5 py-3 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0">
                <StepTitle n={4} icon={<Languages className="w-5 h-5 text-emerald-700" aria-hidden />}>
                  {t("Extras", "Extras")}
                  <span className="text-sm font-semibold text-slate-600">{t("(optional)", "(opcional)")}</span>
                </StepTitle>
                <span className="mt-0.5 block text-sm text-slate-600 group-open:hidden">
                  {prefWordsNow.length
                    ? prefWordsNow.join(" · ")
                    : t("Bags, driver's language, child seats, Wi-Fi, a note for your driver", "Maletas, idioma del conductor, sillas para niños, Wi-Fi, una nota para su conductor")}
                </span>
              </span>
              <ChevronDown className="h-5 w-5 shrink-0 text-slate-600 transition group-open:rotate-180" aria-hidden />
            </summary>
            <div className="px-4 sm:px-5 pb-5">
              <fieldset className="mb-4">
                <legend className="text-sm font-bold text-slate-700 mb-2">{t("How many bags?", "¿Cuántas maletas?")}</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                  <BagSelect label={t("Large suitcases", "Maletas grandes")} value={largeBags} onChange={setLargePick} />
                  <BagSelect label={t("Carry-ons", "Maletas de mano")} value={carryOns} onChange={setCarryPick} />
                </div>
                <p className="mt-2 text-sm text-slate-600">
                  {t(
                    "We start with 1 large suitcase and 1 carry-on per person. Change it if you bring more or less.",
                    "Empezamos con 1 maleta grande y 1 de mano por persona. Cámbielo si lleva más o menos.",
                  )}
                </p>
                <LuggageHint luggage={selectedVehicle?.luggage} largeBags={largeBags} />
              </fieldset>
              <fieldset>
                <legend className="text-sm font-bold text-slate-700 mb-2">{t("Driver's language", "Idioma del conductor")}</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(Object.keys(LANGUAGE_LABEL) as DriverLanguage[]).map((l) => (
                    <label
                      key={l}
                      className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border-2 px-3 text-sm font-bold ${
                        effectivePrefs.language === l ? "border-emerald-700 bg-emerald-50" : "border-slate-200"
                      } ${spanishDriver && l === "english" ? "opacity-50 cursor-not-allowed" : ""}`}
                    >
                      <input
                        type="radio"
                        name="driver-language"
                        checked={effectivePrefs.language === l}
                        disabled={spanishDriver && l === "english"}
                        onChange={() => setPrefs({ ...prefs, language: l })}
                        className="h-4 w-4 accent-emerald-700"
                      />
                      {t(LANGUAGE_LABEL, LANGUAGE_LABEL_ES)[l]}
                    </label>
                  ))}
                </div>
                {spanishDriver && (
                  <p className="mt-2 text-sm text-slate-600">
                    {t(
                      `${selectedVehicle?.name} has a Spanish-speaking driver. For an English-speaking driver, choose the Standard Sedan or another vehicle.`,
                      `${selectedVehicle?.name} tiene conductor de habla hispana. Si desea un conductor que hable inglés, elija el Sedán Estándar u otro vehículo.`,
                    )}
                  </p>
                )}
              </fieldset>
              <fieldset className="mt-4">
                <legend className="text-sm font-bold text-slate-700 mb-2">
                  {t("Extras (free, subject to availability)", "Extras (gratis, sujetos a disponibilidad)")}
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                  {(
                    [
                      ["wifi", t("Wi-Fi on board", "Wi-Fi a bordo")],
                      ["stroller", t("Stroller", "Coche de bebé")],
                      ["pets", t("Travelling with a pet", "Viaja con una mascota")],
                      // A free request, never a guarantee and never a different price.
                      ["electric", t("Electric vehicle, if available", "Vehículo eléctrico, si hay disponible")],
                    ] as const
                  ).map(([k, label]) => (
                    <label key={k} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-1 font-semibold">
                      <input
                        type="checkbox"
                        checked={Boolean(prefs[k])}
                        onChange={(e) => setPrefs({ ...prefs, [k]: e.target.checked })}
                        className="h-4 w-4 accent-emerald-700"
                      />
                      {label}
                    </label>
                  ))}
                  <label className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 pl-3 pr-1 font-semibold">
                    <span>{t("Baby / child seats", "Sillas para bebés / niños")}</span>
                    <select
                      value={prefs.childSeats}
                      onChange={(e) => setPrefs({ ...prefs, childSeats: Number(e.target.value) })}
                      className="ml-auto min-h-11 min-w-16 rounded-lg border border-slate-300 bg-white px-2 text-base font-bold"
                    >
                      {[0, 1, 2, 3, 4].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {prefs.childSeats > 0 && (
                  <p className="mt-2 text-sm text-slate-600">
                    {t(
                      "Add the children's ages in the message below so the right seats come along.",
                      "Indique las edades de los niños en el mensaje de abajo para llevar las sillas adecuadas.",
                    )}
                  </p>
                )}
              </fieldset>
              <label className="mt-4 block text-sm font-bold text-slate-700">
                {t("Message for your driver (optional)", "Mensaje para su conductor (opcional)")}
                <textarea
                  value={driverNotes}
                  onChange={(e) => setDriverNotes(e.target.value)}
                  rows={2}
                  maxLength={500}
                  placeholder={t(
                    "e.g. Kids are 2 and 5 · we'd love a stop for fresh fruit · large surfboard bag",
                    "p. ej. Los niños tienen 2 y 5 años · nos gustaría parar a comprar fruta fresca · llevamos una tabla de surf grande",
                  )}
                  aria-invalid={driverNotesBlocked}
                  className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-base font-normal text-slate-900"
                />
              </label>
              {driverNotesBlocked && (
                <p role="alert" className="mt-2 text-sm font-semibold text-red-700">
                  {t(
                    "Please leave out phone numbers, emails and links. You and your driver can message each other in the trip chat once confirmed.",
                    "Por favor, no incluya teléfonos, correos ni enlaces. Usted y su conductor podrán escribirse en el chat del viaje una vez confirmado.",
                  )}
                </p>
              )}
            </div>
          </details>
        </div>

        {/* 5 · SUMMARY (sticky on desktop) */}
        <div>
          <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-md border border-slate-200 lg:sticky lg:top-20">
            <div className="border-b border-slate-100 pb-3 flex items-center justify-between gap-2">
              <StepTitle n={5}>{t("Live route summary", "Resumen de la ruta")}</StepTitle>
              <span className="text-xs bg-slate-100 text-slate-700 px-2.5 py-1 rounded-full font-bold whitespace-nowrap">
                {priceReady ? duration(quote.totalMinutes) : "…"}
              </span>
            </div>

            <ol className="my-4 space-y-3 text-sm">
              <TimelineRow
                label={`${t("Pickup", "Recogida")} · ${formatShortDate(date, lang)} · ${formatTime12h(pickupTime, lang)}`}
                text={originName}
              />
              {selectedStops.map((s) => (
                <TimelineRow key={s.id} label={duration(s.durationMin)} text={s.name} accent />
              ))}
              {effectiveOwn.map((s) => (
                <TimelineRow key={s.place.id} label={duration(s.minutes)} text={s.place.label} accent />
              ))}
              <TimelineRow label={t("Drop-off", "Destino")} text={destName} />
            </ol>
            <p className="text-xs text-slate-600 -mt-2 mb-3">
              {priceReady ? (
                <>
                  {t("Driving:", "Conducción:")} {duration(quote.driveMinutes)}
                  {route?.ferries ? t(" incl. ferry", " con ferry") : ""}
                  {route ? ` · ${Math.round(route.km)} km` : ""} · {t("Stops:", "Paradas:")} {duration(quote.stopsMinutes)}
                </>
              ) : (
                t(
                  "Choose your pickup and drop-off to see the drive time.",
                  "Elija su recogida y su destino para ver el tiempo de viaje.",
                )
              )}
            </p>
            {(route || effectiveOwn.length > 0) && !samePlace && (
              <a
                href={mapsDirectionsUrl(originPlace, destPlace, effectiveOwn.map((s) => s.place))}
                target="_blank"
                rel="noopener noreferrer"
                className="-mt-1 mb-3 inline-flex min-h-11 items-center gap-1 text-sm font-bold text-emerald-700 underline"
              >
                {t("See the route on Google Maps", "Ver la ruta en Google Maps")} <ExternalLink className="w-3.5 h-3.5" aria-hidden />
              </a>
            )}

            <label className="block text-xs font-bold text-slate-600">
              {airportPickup ? t("Flight number", "Número de vuelo") : t("Flight number or hotel name", "Número de vuelo o nombre del hotel")}{" "}
              <span className="font-semibold text-slate-500">{t("(optional)", "(opcional)")}</span>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={airportPickup ? t("e.g. AA 1234", "p. ej. AA 1234") : t("e.g. AA 1234 / Arenas del Mar", "p. ej. AA 1234 / Arenas del Mar")}
                className="mt-1 w-full min-h-11 border border-slate-300 rounded-xl px-3 text-base font-semibold text-slate-900 focus:outline-none focus:border-emerald-600"
              />
            </label>
            {airportPickup && (
              <p className="mt-1 text-xs text-slate-600">{t("So we can track your flight.", "Para darle seguimiento a su vuelo.")}</p>
            )}

            <label className="mt-3 block text-xs font-bold text-slate-600">
              {t("Name on the sign", "Nombre en el rótulo")}{" "}
              <span className="font-semibold text-slate-500">{t("(optional)", "(opcional)")}</span>
              <input
                type="text"
                value={signHideName ? "" : signText}
                onChange={(e) => setSignText(e.target.value)}
                disabled={signHideName}
                maxLength={SIGN_MAX}
                autoComplete="off"
                placeholder={signHideName ? "Costa Rica Private Transfers" : t("e.g. The Smith Family", "p. ej. Familia Rodríguez")}
                aria-invalid={Boolean(signProblem)}
                className="mt-1 w-full min-h-11 border border-slate-300 rounded-xl px-3 text-base font-semibold text-slate-900 focus:outline-none focus:border-emerald-600 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </label>
            <p className="mt-1 text-xs text-slate-600">
              {signHideName
                ? t(
                    "Your driver waits with a sign. It will show “Costa Rica Private Transfers” instead of your name.",
                    "Su conductor lo espera con un rótulo. Mostrará “Costa Rica Private Transfers” en lugar de su nombre.",
                  )
                : t(
                    "Your driver waits with a sign. Leave it empty and it will show your first name and last initial.",
                    "Su conductor lo espera con un rótulo. Si lo deja vacío, mostrará su nombre y la inicial de su apellido.",
                  )}
            </p>
            <label className="mt-1 flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={signHideName}
                onChange={(e) => setSignHideName(e.target.checked)}
                className="h-4 w-4 accent-emerald-700"
              />
              {t("Don't show my name", "No mostrar mi nombre")}
            </label>
            {signProblem && (
              <p role="alert" className="text-sm font-semibold text-red-700">
                {localizeServerMessage(signProblem, lang)}
              </p>
            )}

            <div className="mt-4 bg-slate-50 p-3.5 rounded-xl space-y-1.5 text-sm">
              {/* Same season-adjusted prices as the cards; stops take the remainder so the rows always add up. */}
              <Row label={vehicle.name} value={price(seasonal(quote.baseCents))} />
              {quote.nightCents > 0 && <Row label={nightChip(night, lang)} value={`+${price(quote.nightCents)}`} />}
              {quote.stopsCents > 0 && (
                <Row
                  label={t("Stops (optional extras)", "Paradas (extras opcionales)")}
                  value={`+${price(quote.totalCents - quote.ferryCents - quote.nightCents - seasonal(quote.baseCents))}`}
                  green
                />
              )}
              {quote.ferryCents > 0 && route && (
                <Row
                  label={t(
                    `Ferry, ${route.ferries} crossing${route.ferries > 1 ? "s" : ""} (car, driver + ${pax} passenger${pax > 1 ? "s" : ""})`,
                    `Ferry, ${route.ferries} cruce${route.ferries > 1 ? "s" : ""} (vehículo, conductor + ${paxWord(pax)})`,
                  )}
                  value={`+${price(quote.ferryCents)}`}
                />
              )}
              {seasonPct !== 0 && (
                <p className="text-xs text-slate-600">
                  {t("Prices include", "Los precios incluyen")} {season.name} {seasonPct > 0 ? "+" : "−"}
                  {Math.abs(seasonPct)}%.
                </p>
              )}
              {quote.nightCents > 0 && (
                <p className="text-xs text-slate-600">
                  {t(
                    `Night pickup: rides that start ${nightWindow(night)} cost ${nightPercent(night)} more. Stops and ferry fares are not marked up.`,
                    `Recogida nocturna: los traslados que empiezan ${nightWindow(night, "es")} cuestan un ${nightPercent(night)} más. Las paradas y las tarifas del ferry no tienen recargo.`,
                  )}
                </p>
              )}
              <div className="flex justify-between text-sm font-extrabold text-slate-900 pt-2 border-t border-slate-200">
                <span>{t("Total private ride", "Total del traslado privado")}</span>
                <span className="text-emerald-700 text-lg">{price(quote.totalCents)}</span>
              </div>
            </div>

            {noVehicleFits && (
              <p className="mt-3 text-sm font-semibold text-amber-800">
                {t(
                  `No vehicle for ${pax} passengers on this route online. Ask us on WhatsApp and we'll arrange it.`,
                  `No hay un vehículo en línea para ${paxWord(pax)} en esta ruta. Escríbanos por WhatsApp y lo organizamos.`,
                )}
              </p>
            )}
            {ownBlocked && ownProblem && (
              <p role="alert" className="mt-3 text-sm font-semibold text-amber-800">
                {t("Change or remove your own stops above to add this ride.", "Cambie o quite sus propias paradas arriba para agregar este traslado.")}
              </p>
            )}
            {isExample ? (
              <button
                type="button"
                onClick={enterRoute}
                className="w-full mt-4 min-h-12 bg-emerald-700 hover:bg-emerald-600 text-white font-extrabold px-3 rounded-xl shadow-md text-[15px] flex items-center justify-center gap-2 transition"
              >
                <PencilLine className="w-4 h-4 shrink-0" aria-hidden />
                {enterRouteLabel}
              </button>
            ) : (
              <button
                type="button"
                onClick={continueToCheckout}
                disabled={cantAdd}
                className="w-full mt-4 min-h-12 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white font-extrabold px-3 rounded-xl shadow-md text-[15px] flex items-center justify-center gap-2 transition"
              >
                {continueLabel}
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden />
              </button>
            )}
            <a
              href={routeWhatsApp}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full mt-2 min-h-11 border border-emerald-700 text-emerald-800 hover:bg-emerald-50 font-bold px-3 rounded-xl text-sm flex items-center justify-center gap-2 transition"
            >
              <MessageCircle className="w-4 h-4 shrink-0" aria-hidden /> {t("Ask about this route on WhatsApp", "Consultar por esta ruta en WhatsApp")}
            </a>
            <button
              type="button"
              onClick={copyLink}
              className="w-full mt-1 min-h-11 text-emerald-800 hover:text-emerald-700 font-bold text-sm flex items-center justify-center gap-2"
            >
              <Link2 className="w-4 h-4" aria-hidden /> {copied ? t("Link copied", "Enlace copiado") : t("Copy a link to this ride", "Copiar el enlace de este traslado")}
            </button>
            <p className="sr-only" aria-live="polite">
              {copied ? t("Link copied", "Enlace copiado") : ""}
            </p>
            {suggestion && <div className="mt-4">{suggestion}</div>}
          </div>
        </div>
      </div>

      {/* Phones and tablets (no trip sidebar): the ride, its price and the next step stay in view.
          Continue puts the ride in the trip and opens the checkout; once this exact ride is in the
          trip, the bar shows the trip's total and Checkout. */}
      <div data-bottom-bar="xl" className="xl:hidden fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        <div key={picks} className={`max-w-3xl mx-auto flex items-center justify-between gap-3 rounded-xl ${picks ? "bar-flash" : ""}`}>
          <div className="min-w-0" aria-live="polite">
            {isExample ? (
              <>
                <p className="truncate text-xs font-bold text-amber-800">{t("Example route", "Ruta de ejemplo")}</p>
                <p className="truncate text-sm font-extrabold text-slate-900">{t("Enter yours to see your price", "Ingrese la suya para ver su precio")}</p>
              </>
            ) : rideInTrip ? (
              <>
                <p className="truncate text-xs font-semibold text-slate-600">
                  <Check className="inline h-3.5 w-3.5 -mt-0.5 text-emerald-700" strokeWidth={3} aria-hidden />{" "}
                  {t(
                    `In your trip · ${cartItems.length} item${cartItems.length === 1 ? "" : "s"}`,
                    `En su viaje · ${cartItems.length} elemento${cartItems.length === 1 ? "" : "s"}`,
                  )}
                </p>
                <p className="truncate text-[15px] font-extrabold text-slate-900">
                  {t("Total", "Total")} <span className="text-emerald-700">{formatUSD(tripTotalCents)}</span>
                </p>
              </>
            ) : (
              <>
                <p className="truncate text-xs font-semibold text-slate-600">{shortRoute}</p>
                <p className="truncate text-[15px] font-extrabold text-slate-900">
                  {vehicle.name}
                  {" · "}
                  <span className="text-emerald-700">{price(quote.totalCents)}</span>
                </p>
              </>
            )}
          </div>
          {isExample ? (
            <button
              type="button"
              onClick={enterRoute}
              className="min-h-12 shrink-0 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold whitespace-nowrap"
            >
              {enterRouteLabel}
            </button>
          ) : rideInTrip ? (
            <button
              type="button"
              onClick={onCheckout}
              className="min-h-12 shrink-0 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold whitespace-nowrap"
            >
              {t("Checkout", "Reservar")}
            </button>
          ) : (
            <button
              type="button"
              onClick={continueToCheckout}
              disabled={cantAdd}
              className="min-h-12 shrink-0 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-extrabold whitespace-nowrap inline-flex items-center gap-1.5"
            >
              {t("Continue", "Continuar")} <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

/** One bags counter (large suitcases or carry-ons), 0–20. */
function BagSelect({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <label className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 pl-3 pr-1 font-semibold">
      <span>{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="ml-auto min-h-11 min-w-16 rounded-lg border border-slate-300 bg-white px-2 text-base font-bold"
      >
        {Array.from({ length: MAX_BAGS + 1 }, (_, n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A gentle amber note (never a block): more large suitcases than the chosen vehicle lists. */
function LuggageHint({ luggage, largeBags }: { luggage: string | undefined; largeBags: number }) {
  const t = useT();
  const fits = luggageCapacity(luggage);
  if (fits == null || largeBags <= fits) return null;
  return (
    <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-900">
      {t(
        `This vehicle lists ${fits} ${fits === 1 ? "suitcase" : "suitcases"} and you have ${largeBags} large. Consider a larger vehicle or ask our team.`,
        `Este vehículo indica ${fits} ${fits === 1 ? "maleta" : "maletas"} y usted lleva ${largeBags} grandes. Considere un vehículo más grande o consulte a nuestro equipo.`,
      )}
    </p>
  );
}

/** What every ride includes (src/lib/trust.ts RIDE_PROMISES); luggage is on each vehicle card. */
function RidePromises({ airport }: { airport: boolean }) {
  const lang = usePublicLang();
  const t = useT();
  return (
    <div className="mt-4 border-t border-slate-100 pt-3">
      <p className="text-sm font-bold text-slate-700 mb-2">{t("Every ride includes", "Cada traslado incluye")}</p>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 text-sm text-slate-700">
        {ridePromises(airport, lang).map((p) => (
          <li key={p.title} className="flex items-center gap-1.5 min-h-8">
            <Check className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden />
            <span>
              <span className="font-bold text-slate-900">{p.title}</span>
              {p.href && (
                <>
                  {" "}
                  <a href={p.href} className="inline-flex min-h-11 items-center px-1 font-semibold text-emerald-700 underline">
                    {t("Policy", "Política")}
                  </a>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-sm border border-slate-200">{children}</div>
  );
}

function Row({ label, value, green }: { label: string; value: string; green?: boolean }) {
  return (
    <div className="flex justify-between text-slate-600 gap-3">
      <span className="truncate">{label}</span>
      <span className={`font-bold whitespace-nowrap ${green ? "text-emerald-700" : "text-slate-900"}`}>
        {value}
      </span>
    </div>
  );
}

function TimelineRow({ label, text, accent }: { label: string; text: string; accent?: boolean }) {
  return (
    <li className="flex items-start gap-3">
      <span
        className={`mt-0.5 w-6 h-6 shrink-0 rounded-full flex items-center justify-center ${
          accent ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"
        }`}
      >
        <MapPin className="w-3.5 h-3.5" />
      </span>
      <div>
        <p className="text-xs font-bold text-slate-600">{label}</p>
        <p className="font-semibold text-slate-800">{text}</p>
      </div>
    </li>
  );
}
