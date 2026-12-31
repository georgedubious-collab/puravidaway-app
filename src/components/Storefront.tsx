"use client";

import { Luggage } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { HubId } from "@/lib/catalog";
import type { CatalogData } from "@/lib/catalogModel";
import { localizeCatalog } from "@/lib/catalogEs";
import { t as pick, type PublicLang } from "@/lib/publicLang";
import type { Builder, BuilderTabs } from "./BuilderHero";
import { CatalogProvider } from "./CatalogContext";
import { PublicLangProvider } from "./PublicLangContext";
import {
  cartTotals,
  type CartItem,
  parsePaymentMode,
  parseStoredCart,
  type PaymentMode,
} from "@/lib/cart";
import { trackAddToCart, trackBeginCheckout } from "@/lib/analytics";
import { addDays } from "@/lib/dates";
import { formatUSD } from "@/lib/pricing";
import { saveRide } from "@/lib/rideCart";
import { parseRideLink } from "@/lib/shareLink";
import { CartDrawer } from "./CartDrawer";
import { DayToursView } from "./DayToursView";
import { SiteHeader } from "./site/SiteHeader";
import { Toast, useToast } from "./Toast";
import { TransfersView } from "./TransfersView";
import { checkTripPromo } from "@/app/trip/actions";
import { localizeServerMessage } from "@/lib/serverMessagesEs";
import { TripSummary, promoItemsKey, requestItems, type AppliedPromo, type TripContact, type TripState } from "./TripSummary";
import { TrustPanel } from "./trust/TrustPanel";
import { UpsellSuggestion, type Suggestion } from "./UpsellSuggestion";

const STORAGE_KEY = "pvw-cart-v1";
const MODE_KEY = "pvw-pay-mode";

/**
 * ?tab= values used by the site menu (src/lib/siteNav.ts). Multi-day trips were retired on
 * 2026-11-11; an old ?tab=multiday link is redirected to ?tab=tours (next.config.ts), and lands
 * on the day tours here too if it ever gets through.
 */
const TAB_PARAM: Record<string, Builder> = { transfers: "transfers", tours: "daytours", multiday: "daytours" };

/**
 * The booking app. Desktop (xl+): the trip sits in a sidebar next to the builder,
 * always visible. Smaller screens: a bottom bar opens the same trip in a drawer
 * (while the trip is empty, the ride builder pins its own "Add to trip" bar there).
 * The two builders (Transfers / Day tours) are switched from
 * the header menu on wide screens and from tabs in the hero form on phones.
 * Route pages link here with ?from=SJO&to=ManuelAntonio to pre-fill a ride; the
 * ride builder keeps the full ride in the address (src/lib/shareLink.ts) so it can be shared.
 * The same storefront serves / (English) and /es (Spanish): `lang` reaches every
 * part through PublicLangProvider, and the catalog's names are shown in that language.
 */
export function Storefront({
  today,
  catalog: rawCatalog,
  footer,
  below,
  lang = "en",
}: {
  today: string;
  catalog: CatalogData;
  /** "es" on /es. */
  lang?: PublicLang;
  /** Sections under the builder (photos, popular routes…), rendered on the server by the page. */
  below?: React.ReactNode;
  /** The site footer, rendered on the server by the page. */
  footer?: React.ReactNode;
}) {
  const t = <T,>(en: T, es: T): T => pick(lang, en, es);
  // Same prices and ids; vehicle, stop, tour… names in the page's language.
  const catalog = useMemo(() => localizeCatalog(rawCatalog, lang), [rawCatalog, lang]);
  const params = useSearchParams();
  // Read on every render: coming back to the Ride tab restores the ride from the address.
  const rideInit = parseRideLink(params, catalog, today);
  // "While you're there" suggestion after a ride is added (dismissible).
  const [upsell, setUpsell] = useState<{ destination: HubId; date: string } | null>(null);
  // The tour picked from a suggestion, highlighted in its tab.
  const [focus, setFocus] = useState<{ suggestion: Suggestion; date: string; n: number } | null>(null);

  const tabParam = params.get("tab");
  // ?tour=<id> (the "Book" buttons of the tour pages, /tours/<slug>): open the Day tours tab with
  // that tour's region chosen and the tour highlighted. An unknown id is ignored.
  const linkedTour = catalog.dayTours.find((x) => x.id === params.get("tour"));
  const [builder, setBuilder] = useState<Builder>(TAB_PARAM[tabParam ?? ""] ?? (linkedTour ? "daytours" : "transfers"));
  // The site menu links to /?tab=…: follow it when the address changes (React's
  // "adjust state while rendering" pattern, no effect needed).
  const [seenTab, setSeenTab] = useState(tabParam);
  if (tabParam !== seenTab) {
    setSeenTab(tabParam);
    if (tabParam && TAB_PARAM[tabParam]) setBuilder(TAB_PARAM[tabParam]);
  }
  const [items, setItems] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [mode, setMode] = useState<PaymentMode>("full_100");
  const [contact, setContact] = useState<TripContact>({ name: "", email: "", phone: "", phoneCode: "", notes: "", noSuggestions: false });
  const [sentRefs, setSentRefs] = useState<string[] | null>(null);
  const [sentTripToken, setSentTripToken] = useState<string | null>(null);
  const toast = useToast();

  // Per-visitor convenience only: restore the trip on reload.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      // Reading browser storage after mount is the one place a hydrating
      // setState is intentional: the server never knows this visitor's trip.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (raw) setItems(parseStoredCart(raw));
      // Old values (the retired "deposit_20") load as paying online in full.
      const storedMode = window.localStorage.getItem(MODE_KEY);
      if (storedMode) setMode(parsePaymentMode(storedMode));
    } catch {
      /* storage unavailable — start empty */
    }
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      /* ignore */
    }
  }, [items, hydrated]);
  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(MODE_KEY, mode);
    } catch {
      /* ignore */
    }
  }, [mode, hydrated]);

  function addItem(item: CartItem) {
    setItems((prev) => [...prev, item]);
    trackAddToCart(item);
    toast.show(t("Added to your trip", "Agregado a su viaje"));
    setUpsell(null);
  }
  // A ride from the ride builder ("Continue"): the same pickup, drop-off and date as a ride already
  // in the trip updates that ride instead of adding it twice (src/lib/rideCart.ts).
  function saveTransfer(item: CartItem) {
    const saved = saveRide(items, item);
    if (saved.result === "unchanged") return;
    setItems(saved.items);
    if (saved.result === "updated") {
      toast.show(t("Your trip is updated", "Su viaje se actualizó"));
      return;
    }
    trackAddToCart(item);
    toast.show(t("Added to your trip", "Agregado a su viaje"));
    if (item.spec?.kind === "transfer") {
      setUpsell({ destination: item.spec.destination, date: item.date ? addDays(item.date, 1) : addDays(today, 15) });
    }
  }
  function pickSuggestion(s: Suggestion) {
    if (!upsell) return;
    setFocus((prev) => ({ suggestion: s, date: upsell.date, n: (prev?.n ?? 0) + 1 }));
    setBuilder("daytours");
    setUpsell(null);
  }
  const removeItem = (id: string) => setItems((prev) => prev.filter((i) => i.id !== id));

  // Promo code (src/lib/promo.ts): checked on the server for the exact items in the trip. When
  // the trip changes (an item added, removed or re-priced) the code is checked again; if it no
  // longer applies it comes off with the neutral message.
  const [promo, setPromo] = useState<AppliedPromo | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const itemsKey = promoItemsKey(items);
  async function checkPromo(code: string): Promise<void> {
    const key = itemsKey;
    const res = await checkTripPromo({ code, items: requestItems(items), email: contact.email || null });
    if (res.ok) {
      setPromo({ code: res.code, discountCents: res.discountCents, perItem: res.perItem, key });
      setPromoError(null);
    } else {
      setPromo(null);
      setPromoError(localizeServerMessage(res.error, lang));
    }
  }
  const promoCode = promo?.code ?? null;
  const promoKey = promo?.key ?? null;
  useEffect(() => {
    if (!promoCode || promoKey === itemsKey) return;
    let live = true;
    void (items.length
      ? checkTripPromo({ code: promoCode, items: requestItems(items), email: contact.email || null })
      : Promise.resolve(null)
    ).then((res) => {
      if (!live) return;
      if (res?.ok) setPromo({ code: res.code, discountCents: res.discountCents, perItem: res.perItem, key: itemsKey });
      else {
        setPromo(null);
        if (res) setPromoError(localizeServerMessage(res.error, lang));
      }
    });
    return () => {
      live = false;
    };
    // Only a change of the trip triggers a new check (items is read through itemsKey).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsKey, promoCode, promoKey]);
  const total = cartTotals(items, mode, catalog.cashFeeBps, promo?.key === itemsKey ? promo.perItem : undefined).totalCents;
  const tabs: BuilderTabs = { current: builder, onChange: setBuilder };
  // Phones and tablets: opening the trip is the step where the traveller reviews it and adds their details.
  function openCart() {
    setCartOpen(true);
    trackBeginCheckout(items, total, mode);
  }
  // "Continue" in the ride builder: the review and checkout. Wide screens show the trip in the
  // sidebar, so it is brought to the top and outlined for a moment; smaller screens open the drawer.
  const sidebarRef = useRef<HTMLElement>(null);
  const [sidebarFlash, setSidebarFlash] = useState(0);
  useEffect(() => {
    if (!sidebarFlash) return;
    const timer = window.setTimeout(() => setSidebarFlash(0), 1600);
    return () => window.clearTimeout(timer);
  }, [sidebarFlash]);
  function openCheckout() {
    const aside = sidebarRef.current;
    if (aside && window.matchMedia("(min-width: 1280px)").matches) {
      aside.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      document.getElementById("trip-heading")?.focus({ preventScroll: true });
      setSidebarFlash((n) => n + 1);
      trackBeginCheckout(items, total, mode);
      return;
    }
    openCart();
  }
  const trip: TripState = {
    items,
    onRemove: removeItem,
    mode,
    onMode: setMode,
    contact,
    onContact: setContact,
    onTourPickup: (id, place) =>
      setItems((prev) =>
        prev.map((i) => (i.id === id && i.spec?.kind === "day_tour" ? { ...i, spec: { ...i.spec, pickupPlace: place.slice(0, 120) } } : i)),
      ),
    // The server re-priced some items (catalog changed since they were added).
    onReprice: (prices) =>
      setItems((prev) => prev.map((i) => (prices[i.id] !== undefined ? { ...i, totalCents: prices[i.id] } : i))),
    sentRefs,
    sentTripToken,
    onSent: (refs, tripToken) => {
      setSentRefs(refs);
      setSentTripToken(tripToken);
      setItems([]);
      setPromo(null);
    },
    onNewTrip: () => setSentRefs(null),
    promo,
    promoError,
    onApplyPromo: checkPromo,
    onRemovePromo: () => {
      setPromo(null);
      setPromoError(null);
    },
    onPromoRejected: (invalid, message) => {
      if (invalid) {
        setPromo(null);
        setPromoError(message);
      } else if (promo) {
        // A different discount: check again for the current trip (the new amount shows).
        void checkPromo(promo.code);
      }
    },
  };

  return (
    <PublicLangProvider lang={lang}>
    <CatalogProvider catalog={catalog}>
      <SiteHeader
        lang={lang}
        current={builder === "daytours" ? "tours" : builder}
        extra={
          // The trip button only shows below xl, where the trip sidebar is hidden.
          <button
            type="button"
            onClick={openCart}
            aria-label={t(
              `Open your trip, ${items.length} item${items.length === 1 ? "" : "s"}`,
              `Abrir su viaje, ${items.length} elemento${items.length === 1 ? "" : "s"}`,
            )}
            className="xl:hidden shrink-0 min-h-11 min-w-11 justify-center bg-emerald-800 hover:bg-emerald-700 text-white px-2.5 rounded-xl text-sm font-bold flex items-center gap-2 transition"
          >
            {/* Narrow phones: once the trip has a price, the price alone is the button. */}
            <Luggage className={items.length ? "w-4 h-4 hidden min-[420px]:block" : "w-4 h-4"} aria-hidden />
            <span className="hidden sm:inline">{t("Your trip", "Su viaje")}</span>
            {items.length > 0 ? (
              <span className="bg-amber-400 text-slate-950 px-2 py-0.5 rounded-full text-xs font-extrabold">
                {formatUSD(total)}
              </span>
            ) : null}
          </button>
        }
      />

      <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-4 py-3 sm:py-5 flex-1 xl:grid xl:grid-cols-[340px_minmax(0,1fr)] xl:gap-6 xl:items-start">
        <aside
          ref={sidebarRef}
          aria-labelledby="trip-heading"
          className={`hidden xl:block xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto space-y-5 pb-4 rounded-2xl transition-shadow duration-500 ${
            sidebarFlash ? "ring-4 ring-emerald-500/60 ring-offset-4 ring-offset-slate-50" : ""
          }`}
        >
          {/* Not a heading: it comes before the page's H1 in the HTML. */}
          <p id="trip-heading" tabIndex={-1} className="text-xl font-extrabold text-slate-900 focus:outline-none">
            {t("Your trip", "Su viaje")}
          </p>
          <TripSummary trip={trip} />
          <div className="border-t border-slate-200 pt-5">
            <TrustPanel cashFeeBps={catalog.cashFeeBps} />
          </div>
        </aside>

        <main className={`min-w-0 space-y-5 ${items.length ? "pb-6 xl:pb-0" : ""}`}>
          {builder === "transfers" && (
            <TransfersView
              today={today}
              onAdd={saveTransfer}
              onCheckout={openCheckout}
              tabs={tabs}
              cartItems={items}
              tripTotalCents={total}
              initial={rideInit}
              // Shown right under the summary's "Continue" button.
              suggestion={
                upsell && (
                  <UpsellSuggestion
                    destination={upsell.destination}
                    date={upsell.date}
                    onPick={pickSuggestion}
                    onDismiss={() => setUpsell(null)}
                  />
                )
              }
            />
          )}
          {builder === "daytours" && (
            <DayToursView
              key={focus?.suggestion.kind === "day_tour" ? `focus-${focus.n}` : linkedTour ? `tour-${linkedTour.id}` : "tours"}
              today={today}
              onAdd={addItem}
              tabs={tabs}
              {...(focus?.suggestion.kind === "day_tour"
                ? {
                    initialRegion: catalog.dayTours.find((t) => t.id === focus.suggestion.id)?.region,
                    initialDate: focus.date,
                    highlightId: focus.suggestion.id,
                  }
                : linkedTour
                  ? { initialRegion: linkedTour.region, highlightId: linkedTour.id }
                  : {})}
            />
          )}
        </main>
      </div>

      {below}

      <div className={items.length || builder === "transfers" ? "pb-20 xl:pb-0" : ""}>{footer}</div>

      {/* The ride builder pins its own bar (ride, price, Continue / Checkout); the day tours use this one. */}
      {items.length > 0 && builder !== "transfers" && (
        <div data-bottom-bar="xl" className="xl:hidden fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
          <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-600">
                {t(
                  `Your trip · ${items.length} item${items.length === 1 ? "" : "s"}`,
                  `Su viaje · ${items.length} elemento${items.length === 1 ? "" : "s"}`,
                )}
              </p>
              <p className="text-xl font-extrabold text-slate-900">{formatUSD(total)}</p>
            </div>
            <button
              type="button"
              onClick={openCart}
              className="min-h-12 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold"
            >
              {t("Review & book", "Revisar y reservar")}
            </button>
          </div>
        </div>
      )}

      <CartDrawer open={cartOpen} trip={trip} onClose={() => setCartOpen(false)} />
      <Toast message={toast.message} />
    </CatalogProvider>
    </PublicLangProvider>
  );
}
