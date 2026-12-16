import { expect, type APIRequestContext } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { db } from "./support";

/**
 * Helpers for the launch sweep (e2e/full/sweep-*.spec.ts): people with a real sign-in session,
 * calling the same /api/v1 routes and the same database (row-level security) as the two phone apps.
 * Like support.ts, they only ever reach the throwaway local database (support.ts refuses anything else).
 */
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const PASSWORD = "local-test-only-Pw1!";

export type Person = {
  id: string;
  email: string;
  name: string;
  /** The session token, sent as "Authorization: Bearer …" like the apps do. */
  token: string;
  /** Supabase as this person (what the apps read directly; row-level security applies). */
  as: SupabaseClient;
};

/** A signed-in person. `role` "client" is a traveller account (what booking creates). */
export async function person(
  email: string,
  name: string,
  role: "client" | "driver" | "admin",
): Promise<Person> {
  const made = await db.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: name } });
  if (made.error) throw new Error(`create ${email}: ${made.error.message}`);
  const id = made.data.user.id;
  const upd = await db.from("profiles").update({ role, full_name: name, app_lang: "en" }).eq("id", id);
  if (upd.error) throw new Error(`role for ${email}: ${upd.error.message}`);
  const as = createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const s = await as.auth.signInWithPassword({ email, password: PASSWORD });
  if (s.error || !s.data.session) throw new Error(`sign in ${email}: ${s.error?.message}`);
  return { id, email, name, token: s.data.session.access_token, as };
}

/** An approved driver with one approved vehicle of this class and size (documents on file, nothing expired). */
export async function approvedDriver(
  email: string,
  name: string,
  vehicle: { vehicle_class?: string; passenger_capacity?: number; plate?: string; home_hub?: string } = {},
): Promise<Person & { vehicleId: string }> {
  const p = await person(email, name, "driver");
  const d = await db.from("drivers").insert({
    id: p.id,
    kyc_status: "approved",
    license_expiry: "2099-01-01",
    home_hub: vehicle.home_hub ?? "SJO",
    documents: { license: `${p.id}/license-0.pdf` },
  });
  if (d.error) throw new Error(`driver ${email}: ${d.error.message}`);
  const v = await db
    .from("driver_vehicles")
    .insert({
      driver_id: p.id,
      status: "approved",
      vehicle_class: vehicle.vehicle_class ?? "sedan",
      make_model: "Toyota Corolla",
      plate: vehicle.plate ?? `T${Math.floor(Math.random() * 1e5)}`,
      year: 2023,
      color: "White",
      passenger_capacity: vehicle.passenger_capacity ?? 4,
      ins_insurance_expiry: "2099-01-01",
      dekra_inspection_expiry: "2099-01-01",
      marchamo_year: 2099,
      documents: {
        insurance: `${p.id}/vehicles/1/insurance-0.pdf`,
        dekra: `${p.id}/vehicles/1/dekra-0.pdf`,
        marchamo: `${p.id}/vehicles/1/marchamo-0.pdf`,
      },
      photos: [`${p.id}/vehicles/1/photo-0.jpg`, `${p.id}/vehicles/1/photo-1.jpg`],
    })
    .select("id")
    .single();
  if (v.error) throw new Error(`vehicle ${email}: ${v.error.message}`);
  return { ...p, vehicleId: v.data.id };
}

export type Reply = { status: number; body: Record<string, unknown> };

/** Calls one of the site's routes, as `who` (or signed out), the way the apps do. */
export async function call(
  request: APIRequestContext,
  method: "GET" | "POST",
  path: string,
  who?: Person | null,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Reply> {
  const res = await request.fetch(path, {
    method,
    headers: { ...(who ? { Authorization: `Bearer ${who.token}` } : {}), ...headers },
    ...(body === undefined ? {} : { data: body }),
  });
  let parsed: Record<string, unknown> = {};
  try {
    parsed = (await res.json()) as Record<string, unknown>;
  } catch {
    parsed = { raw: await res.text().catch(() => "") };
  }
  return { status: res.status(), body: parsed };
}

/** Expect a refusal: not ok, and (when given) an error message matching `msg`. */
export function refused(r: Reply, msg?: RegExp) {
  expect(r.body.ok, JSON.stringify(r.body)).not.toBe(true);
  expect(r.status, JSON.stringify(r.body)).toBeGreaterThanOrEqual(400);
  if (msg) expect(String(r.body.error ?? ""), JSON.stringify(r.body)).toMatch(msg);
}

/** Expect success. */
export function accepted(r: Reply) {
  expect(r.body.ok, JSON.stringify(r.body)).toBe(true);
  expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
}

/** YYYY-MM-DD, `days` from today (Costa Rica has no daylight saving: UTC-6). */
export function dayFromNow(days: number): string {
  return new Date(Date.now() - 6 * 3600_000 + days * 86_400_000).toISOString().slice(0, 10);
}

/** Every trip (with its private access token) booked with this email, newest first. */
export async function tripsOf(email: string) {
  const { data, error } = await db.from("trips").select("*").eq("guest_email", email).order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Every booking row of the trips booked with this email, newest first. */
export async function bookingsOf(email: string) {
  const ids = (await tripsOf(email)).map((t) => t.id as string);
  if (!ids.length) return [];
  const { data, error } = await db.from("bookings").select("*").in("trip_id", ids).order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}
