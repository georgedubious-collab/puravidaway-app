import { acceptChatRules, blockChat, reportChat, type ChatResult, type ChatViewer } from "@/app/chat/actions";
import { TRIP_TOKEN } from "@/lib/bookings";
import { localizeServerMessage } from "@/lib/serverMessagesEs";
import { getTeamLang } from "@/lib/teamLangServer";
import { json, signedIn } from "../../../shared";

/**
 * POST { action: "accept_rules" | "report" | "block", trip?, lang?, reason?, note? } → the chat
 * as it stands after the action (same answer as GET /api/v1/chat/<booking>).
 *
 * - accept_rules: the chat rules, once before the first message (drivers per account,
 *   travellers per trip).
 * - report: reason (harassment | threats | inappropriate | off_platform | other) and an optional
 *   note (≤ 500 characters). Our team is alerted; reports show on /admin/flagged.
 * - block: neither the traveller nor the driver can write until our team lifts it.
 *
 * The chat checks who is asking exactly as for messages: the driver's sign-in (currently assigned,
 * approved) or the traveller's private trip code. Ids and roles from the app are never trusted.
 */
export async function POST(req: Request, { params }: { params: Promise<{ bookingId: string }> }) {
  const me = await signedIn();
  if (me instanceof Response) return me;
  const body = ((await req.json().catch(() => ({}))) ?? {}) as { action?: unknown; trip?: unknown; lang?: unknown; reason?: unknown; note?: unknown };
  const lang = typeof body.lang === "string" ? body.lang : undefined;
  const viewer: ChatViewer = typeof body.trip === "string" && TRIP_TOKEN.test(body.trip) ? { kind: "traveller", token: body.trip } : { kind: "staff" };
  const id = (await params).bookingId;
  let res: ChatResult;
  if (body.action === "accept_rules") res = await acceptChatRules(id, viewer, lang);
  else if (body.action === "report") res = await reportChat(id, viewer, body.reason, body.note, lang);
  else if (body.action === "block") res = await blockChat(id, viewer, lang);
  else res = { ok: false, error: "Something went wrong. Please try again." };
  if (res.ok) return json(res);
  const l = lang === "es" || lang === "en" ? lang : await getTeamLang();
  return json({ ...res, error: localizeServerMessage(res.error, l) }, 400);
}
