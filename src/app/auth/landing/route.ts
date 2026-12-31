import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth";
import { landingPath } from "@/lib/safeNext";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Where to go after signing in when no page was asked for (landingPath in src/lib/safeNext.ts):
 * the team to /admin, drivers and driver applicants to /driver, travellers to their trips at
 * /account, never to the driver application.
 */
export async function GET(req: Request) {
  const me = await getCurrentProfile();
  let hasDriverRecord = false;
  if (me && me.role === "client") {
    // Someone who started a driver application keeps the "client" role until approved.
    const supabase = await createSupabaseServerClient();
    const { data } = supabase ? await supabase.from("drivers").select("id").eq("id", me.id).maybeSingle() : { data: null };
    hasDriverRecord = Boolean(data);
  }
  return NextResponse.redirect(new URL(landingPath(me, hasDriverRecord), req.url));
}
