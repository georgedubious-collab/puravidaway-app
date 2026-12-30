import "server-only";
import type { createSupabaseAdminClient } from "./supabase/admin";

type Db = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

export interface ArrivalMarks {
  arrived_at: string | null;
  pickup_nudge_at: string | null;
}

/**
 * bookings.arrived_at / pickup_nudge_at (migration 0075) for some bookings, read on their own so
 * the callers keep working in the minutes between a deploy and the migration (the website goes
 * live first): without the columns this returns nothing and every trip counts as "not arrived",
 * which is how things were before.
 */
export async function arrivalMarks(db: Db, bookingIds: string[]): Promise<Map<string, ArrivalMarks>> {
  const out = new Map<string, ArrivalMarks>();
  const ids = [...new Set(bookingIds.filter(Boolean))];
  if (!ids.length) return out;
  const { data, error } = await db.from("bookings").select("id, arrived_at, pickup_nudge_at").in("id", ids);
  if (error) return out;
  for (const r of (data ?? []) as ({ id: string } & ArrivalMarks)[]) out.set(r.id, { arrived_at: r.arrived_at, pickup_nudge_at: r.pickup_nudge_at });
  return out;
}
