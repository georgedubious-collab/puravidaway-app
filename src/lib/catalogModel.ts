/**
 * The catalog as one object, so prices can come from the database (edited in
 * /admin/pricing) or, when Supabase isn't connected, from the built-in lists
 * in catalog.ts. Everything here is plain data that can be sent to the browser.
 */
import {
  AREA_FACTOR_BPS_DEFAULT,
  CASH_FEE_BPS_DEFAULT,
  CRC_PER_USD_DEFAULT,
  FERRY_FARES_DEFAULT,
  RIDE_FORMULA_DEFAULT,
  WAIT_PER_HOUR_CENTS_DEFAULT,
  DAY_TOURS,
  EN_ROUTE_UPGRADE_CENTS,
  SEASONS,
  SIGHTSEEING_STOPS,
  VEHICLE_CLASSES,
  type AreaId,
  type DayTour,
  type FerryFares,
  type RideFormula,
  type Season,
  type SightseeingStop,
  type VehicleClass,
} from "./catalog";
import { CUSTOM_STOP_LIMITS_DEFAULT, type CustomStopLimits } from "./customStops";
import { combineBps, demandMultiplierBps, type DemandCalendar } from "./demandPricing";
import { NIGHT_PREMIUM_DEFAULT, type NightPremium } from "./nightPremium";
import { DRIVER_COMMISSION_BPS_DEFAULT } from "./payout";
import { PINNED_PRICES_DEFAULT, type PinnedPrice } from "./pinnedPrices";
import { easterSunday } from "./pricing";

export interface SeasonRange {
  seasonId: string;
  /** YYYY-MM-DD, inclusive */
  startsOn: string;
  endsOn: string;
}

export interface CatalogData {
  source: "database" | "built-in";
  vehicles: VehicleClass[];
  stops: SightseeingStop[];
  dayTours: DayTour[];
  seasons: (Season & { priority: number; isDefault: boolean })[];
  seasonRanges: SeasonRange[];
  /** Cash booking fee in basis points of the ride / day-tour price (1000 = 10%). */
  cashFeeBps: number;
  /** Ride price formula for the Standard class (docs/PRICING.md §4). */
  rideFormula: RideFormula;
  /** Area factor per pickup town, in basis points (10000 = 1.00×). */
  areaFactorBps: Record<AreaId, number>;
  /** Gulf of Nicoya car ferry, per crossing, in colones. */
  ferryFares: FerryFares;
  /** Colones per US dollar (ferry fares), checked weekly in the admin. */
  crcPerUsd: number;
  /** Platform share of a ride / day tour, basis points (2000 = 20%). */
  driverCommissionBps: number;
  /** USD cents per hour of waiting at a stop. */
  waitPerHourCents: number;
  /** Night-pickup premium and its hours (pricing_settings, migration 0041). */
  nightPremium: NightPremium;
  /** Fixed ride prices per town pair and vehicle class that replace the formula (pinned_route_prices, migration 0058). */
  pinnedPrices: PinnedPrice[];
  /** Limits for "add your own stop" (pricing_settings, migration 0057; src/lib/customStops.ts). */
  customStopLimits: CustomStopLimits;
  /**
   * Busy-day pricing (src/lib/demandPricing.ts, migration 0074): the multiplier of each travel
   * date that differs from the plain price, or null when it is off. Multipliers only: how many
   * rides a day has is never part of the catalog.
   */
  demand: DemandCalendar | null;
}

/**
 * Does any season cost more or less than the default one? When none does (every multiplier the
 * same, as since 2026-12-30), public pages show one price and say nothing about seasons.
 */
export function seasonsVary(catalog: Pick<CatalogData, "seasons">): boolean {
  const base = (catalog.seasons.find((s) => s.isDefault) ?? catalog.seasons[0])?.multiplierBps;
  return catalog.seasons.some((s) => s.multiplierBps !== base);
}

/** Season for a travel date: highest-priority range that contains it, else the default season. */
export function seasonForYmd(ymd: string, catalog: CatalogData): Season {
  let best: (CatalogData["seasons"][number]) | undefined;
  for (const r of catalog.seasonRanges) {
    if (ymd < r.startsOn || ymd > r.endsOn) continue;
    const s = catalog.seasons.find((x) => x.id === r.seasonId);
    if (s && (!best || s.priority > best.priority)) best = s;
  }
  return best ?? catalog.seasons.find((s) => s.isDefault) ?? catalog.seasons[0];
}

/**
 * The season to PRICE a travel date with: the date's season with its multiplier × the date's
 * busy-day multiplier (demandMultiplierBps). Every price for a date uses this one; the plain
 * seasonForYmd() is only for showing the season's own name and percentage, so busy-day pricing
 * never appears as a label.
 */
export function priceSeasonForYmd(ymd: string, catalog: CatalogData): Season {
  const season = seasonForYmd(ymd, catalog);
  const demandBps = demandMultiplierBps(ymd, catalog);
  return demandBps === 10000 ? season : { ...season, multiplierBps: combineBps(season.multiplierBps, demandBps) };
}

/** Built-in season dates: high Dec–Apr, peak Dec 20–Jan 5 and Palm Sunday → Easter Sunday. */
export function builtInSeasonRanges(fromYear: number, toYear: number): SeasonRange[] {
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const out: SeasonRange[] = [];
  for (let y = fromYear; y <= toYear; y++) {
    out.push({ seasonId: "high", startsOn: `${y}-01-01`, endsOn: `${y}-04-30` });
    out.push({ seasonId: "high", startsOn: `${y}-12-01`, endsOn: `${y}-12-31` });
    out.push({ seasonId: "peak", startsOn: `${y}-01-01`, endsOn: `${y}-01-05` });
    out.push({ seasonId: "peak", startsOn: `${y}-12-20`, endsOn: `${y}-12-31` });
    const easter = easterSunday(y);
    out.push({
      seasonId: "peak",
      startsOn: ymd(new Date(easter.getTime() - 7 * 86400000)),
      endsOn: ymd(easter),
    });
  }
  return out;
}

const PRIORITY: Record<string, number> = { green: 0, high: 1, peak: 2 };

export const BUILT_IN_CATALOG: CatalogData = {
  source: "built-in",
  vehicles: VEHICLE_CLASSES,
  stops: SIGHTSEEING_STOPS,
  dayTours: DAY_TOURS.map((t) => ({ ...t, enRouteUpgradeCents: t.enRouteUpgradeCents ?? EN_ROUTE_UPGRADE_CENTS })),
  seasons: SEASONS.map((s) => ({ ...s, priority: PRIORITY[s.id] ?? 0, isDefault: s.id === "green" })),
  seasonRanges: builtInSeasonRanges(2025, 2040),
  cashFeeBps: CASH_FEE_BPS_DEFAULT,
  rideFormula: RIDE_FORMULA_DEFAULT,
  areaFactorBps: AREA_FACTOR_BPS_DEFAULT,
  ferryFares: FERRY_FARES_DEFAULT,
  crcPerUsd: CRC_PER_USD_DEFAULT,
  driverCommissionBps: DRIVER_COMMISSION_BPS_DEFAULT,
  waitPerHourCents: WAIT_PER_HOUR_CENTS_DEFAULT,
  nightPremium: NIGHT_PREMIUM_DEFAULT,
  pinnedPrices: PINNED_PRICES_DEFAULT,
  customStopLimits: CUSTOM_STOP_LIMITS_DEFAULT,
  demand: null,
};
