/**
 * Busy-day pricing (Jorge, 2026-12-30; docs/PRICING.md §4.6, migration 0074).
 *
 * Instead of calendar seasons, a date costs more when many rides are already booked on it.
 * The team sets how many rides a day it can handle (the daily capacity) and two steps:
 *   from step 1 (70% full by default)  → +10%
 *   from step 2 (90% full by default)  → +20%   (never more than +30%)
 * and, optionally, a quiet-day discount: below X% full → −Y% (never more than −15%; 0 = off).
 * Switched off by default: every date then costs the same.
 *
 * "How full" = rides booked for that Costa Rica calendar day ÷ daily capacity. The count comes
 * from the database (busy_day_counts(), migration 0074) and stays on the server: the catalog
 * the browser and the apps receive carries only the resulting multipliers per date
 * (DemandCalendar). The factor is used exactly where the season multiplier is
 * (priceSeasonForYmd() in catalogModel.ts), on formula and pinned prices alike; the night
 * premium is charged on top; ferries and other pass-through costs are not marked up.
 *
 * Everything here is plain arithmetic in whole numbers (basis points, 10000 = 1.00×) and can
 * run in the browser. No ride counts are ever put in a DemandCalendar.
 */

export interface DemandSettings {
  enabled: boolean;
  /** Rides per day the team can handle. 0 = no busy-day pricing. */
  dailyCapacity: number;
  /** Step 1: from this percentage full… */
  step1FillPct: number;
  /** …the date costs this much more, in basis points (1000 = +10%). */
  step1Bps: number;
  step2FillPct: number;
  step2Bps: number;
  /** Quiet-day discount: below this percentage full… (0 = off) */
  quietFillPct: number;
  /** …the date costs this much less, in basis points (1000 = −10%; 0 = off). */
  quietBps: number;
}

export const DEMAND_SETTINGS_DEFAULT: DemandSettings = {
  enabled: false,
  dailyCapacity: 10,
  step1FillPct: 70,
  step1Bps: 1000,
  step2FillPct: 90,
  step2Bps: 2000,
  quietFillPct: 0,
  quietBps: 0,
};

/** No date ever costs more than +30% or less than −15% because of demand, whatever is stored. */
export const DEMAND_MAX_SURCHARGE_BPS = 3000;
export const DEMAND_MAX_DISCOUNT_BPS = 1500;
/** Largest daily capacity and fill percentage the admin form and the database accept. */
export const DEMAND_MAX_CAPACITY = 1000;
export const DEMAND_MAX_FILL_PCT = 200;
/** How far ahead dates are priced by demand. */
export const DEMAND_WINDOW_DAYS = 365;

/** One day's booked rides, as busy_day_counts() returns them. Server and admin only. */
export interface DayCount {
  day: string;
  rides: number;
}

/**
 * What the catalog carries: the multiplier of each date from `from` to `to` (inclusive,
 * YYYY-MM-DD). `days` lists only the dates whose multiplier differs from `baseBps`, the
 * multiplier of a date with no rides (10000 unless the quiet-day discount is on). Dates outside
 * the window cost the base price.
 */
export interface DemandCalendar {
  from: string;
  to: string;
  baseBps: number;
  days: Record<string, number>;
}

const clampSurcharge = (bps: number) => (Number.isFinite(bps) && bps > 0 ? Math.min(Math.round(bps), DEMAND_MAX_SURCHARGE_BPS) : 0);
const clampDiscount = (bps: number) => (Number.isFinite(bps) && bps > 0 ? Math.min(Math.round(bps), DEMAND_MAX_DISCOUNT_BPS) : 0);
/** A stored or received multiplier kept inside −15% … +30%; anything unreadable is 1.00×. */
function safeMultiplier(bps: unknown): number {
  const n = typeof bps === "number" ? bps : NaN;
  if (!Number.isFinite(n)) return 10000;
  return Math.min(10000 + DEMAND_MAX_SURCHARGE_BPS, Math.max(10000 - DEMAND_MAX_DISCOUNT_BPS, Math.round(n)));
}

/**
 * The multiplier for a day with `rides` booked rides, in basis points (11000 = +10%).
 * Whole-number comparison (rides × 100 against percentage × capacity), so 7 of 10 is exactly 70%.
 */
export function demandFactorBps(rides: number, s: DemandSettings): number {
  if (!s.enabled || !Number.isFinite(s.dailyCapacity) || s.dailyCapacity <= 0) return 10000;
  const n = Number.isFinite(rides) && rides > 0 ? rides : 0;
  const reaches = (pct: number) => Number.isFinite(pct) && pct > 0 && n * 100 >= pct * s.dailyCapacity;
  let up = 0;
  if (reaches(s.step1FillPct)) up = Math.max(up, clampSurcharge(s.step1Bps));
  if (reaches(s.step2FillPct)) up = Math.max(up, clampSurcharge(s.step2Bps));
  if (up > 0) return 10000 + up;
  const quiet = clampDiscount(s.quietBps);
  if (quiet > 0 && Number.isFinite(s.quietFillPct) && s.quietFillPct > 0 && n * 100 < s.quietFillPct * s.dailyCapacity && !reaches(s.step1FillPct) && !reaches(s.step2FillPct)) {
    return 10000 - quiet;
  }
  return 10000;
}

/**
 * The calendar for the catalog, from the day counts. Null when busy-day pricing is off or no
 * date in the window differs from the plain price, so the catalog then carries nothing at all.
 */
export function buildDemandCalendar(counts: readonly DayCount[], s: DemandSettings, from: string, to: string): DemandCalendar | null {
  if (!s.enabled || !(s.dailyCapacity > 0)) return null;
  const baseBps = demandFactorBps(0, s);
  const days: Record<string, number> = {};
  for (const c of counts) {
    if (typeof c.day !== "string" || c.day < from || c.day > to) continue;
    const bps = demandFactorBps(Number(c.rides), s);
    if (bps !== baseBps) days[c.day] = bps;
  }
  if (baseBps === 10000 && Object.keys(days).length === 0) return null;
  return { from, to, baseBps, days };
}

/**
 * The demand multiplier for a travel date, in basis points (10000 = no change). The ONE function
 * the website (in the browser), the app's quote API and the server's re-pricing all use, with
 * the catalog each of them holds.
 */
export function demandMultiplierBps(ymd: string, catalog: { demand?: DemandCalendar | null }): number {
  const cal = catalog.demand;
  if (!cal || typeof ymd !== "string" || ymd < cal.from || ymd > cal.to) return 10000;
  const own = cal.days?.[ymd];
  return safeMultiplier(own === undefined ? cal.baseBps : own);
}

/** Two multipliers in basis points as one (season × demand), rounded to a whole basis point. */
export function combineBps(a: number, b: number): number {
  return Math.round((a * b) / 10000);
}

/** Settings from the pricing_settings row. A missing column (before migration 0074) or a value out of range falls back to the default: off. */
export function readDemandSettings(row: Record<string, unknown> | null | undefined): DemandSettings {
  const d = DEMAND_SETTINGS_DEFAULT;
  const int = (v: unknown, min: number, max: number, fallback: number) => {
    const n = v == null || v === "" ? NaN : Number(v);
    return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
  };
  return {
    enabled: row?.demand_enabled === true,
    dailyCapacity: int(row?.demand_daily_capacity, 0, DEMAND_MAX_CAPACITY, d.dailyCapacity),
    step1FillPct: int(row?.demand_step1_fill_pct, 1, DEMAND_MAX_FILL_PCT, d.step1FillPct),
    step1Bps: int(row?.demand_step1_bps, 0, DEMAND_MAX_SURCHARGE_BPS, d.step1Bps),
    step2FillPct: int(row?.demand_step2_fill_pct, 1, DEMAND_MAX_FILL_PCT, d.step2FillPct),
    step2Bps: int(row?.demand_step2_bps, 0, DEMAND_MAX_SURCHARGE_BPS, d.step2Bps),
    quietFillPct: int(row?.demand_quiet_fill_pct, 0, 100, d.quietFillPct),
    quietBps: int(row?.demand_quiet_bps, 0, DEMAND_MAX_DISCOUNT_BPS, d.quietBps),
  };
}

export interface BusyDayRow {
  day: string;
  rides: number;
  /** Rides as a percentage of the daily capacity, rounded down; null when the capacity is 0. */
  fillPct: number | null;
  bps: number;
}

/** The team's table at /admin/pricing: every date in the window that has rides, in date order. */
export function busyDayRows(counts: readonly DayCount[], s: DemandSettings, from: string, to: string): BusyDayRow[] {
  return counts
    .filter((c) => c.day >= from && c.day <= to && Number(c.rides) > 0)
    .map((c) => ({
      day: c.day,
      rides: Number(c.rides),
      fillPct: s.dailyCapacity > 0 ? Math.floor((Number(c.rides) * 100) / s.dailyCapacity) : null,
      bps: demandFactorBps(Number(c.rides), s),
    }))
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}
