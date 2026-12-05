import { after, NextResponse } from "next/server";
import { addDays, anonDb, pushNumbers, todayIn, verifyWebhook } from "@/lib/zimmerstack";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Bookings, changes and cancellations from Booking.com, Agoda and the rest, sent by ZimmerStack.
 * 1. Check the signature on the exact body (refuse anything not signed by ZimmerStack).
 * 2. Save it through channel_ingest (safe if the same event comes twice or out of order).
 * 3. Answer within 10 seconds, then send the new free-room counts to every site.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  const secret = process.env.ZS_WEBHOOK_SECRET ?? "";
  if (!verifyWebhook(raw, request.headers, secret)) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }
  let event: { id?: string; type?: string; mode?: string; property?: { id?: number } };
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }
  if (!event.id || !event.type) return NextResponse.json({ ok: true });
  if (event.type === "zimmerstack.ping") return NextResponse.json({ ok: true });

  const token = process.env.CHANNEL_INGEST_TOKEN ?? "";
  const db = anonDb();
  const { data, error } = await db.rpc("channel_ingest", { p_token: token, p_event: event });
  if (error) {
    // 5xx makes ZimmerStack try again later (30 s, 2 min, 10 min … up to a day).
    console.error("channel_ingest failed", error.message);
    return NextResponse.json({ error: "could not save" }, { status: 503 });
  }
  const result = data as { result: string; restaurant_id?: string; from?: string; to?: string; resync?: boolean };

  if (result.restaurant_id && (result.result === "ok" || result.resync) && event.property?.id) {
    const rid = result.restaurant_id;
    const propertyId = event.property.id;
    after(async () => {
      try {
        const { data: targets } = await db.rpc("channel_targets", { p_token: token });
        const t = ((targets ?? []) as { restaurant_id: string; time_zone: string; country: string }[]).find((x) => x.restaurant_id === rid);
        if (!t) return;
        const today = todayIn(t.time_zone);
        const from = result.resync || !result.from ? today : result.from < today ? today : result.from;
        const to = result.resync || !result.to ? addDays(today, 365) : result.to;
        const { data: cells, error: aErr } = await db.rpc("lodge_availability", { p_restaurant: rid, p_from: from, p_to: to, p_token: token });
        if (aErr) throw aErr;
        await pushNumbers(propertyId, cells ?? [], t.country === "AE" ? "AED" : "INR", Boolean(result.resync));
        await db.rpc("channel_mark", { p_token: token, p_restaurant: rid, p_error: null });
      } catch (e) {
        await db.rpc("channel_mark", { p_token: token, p_restaurant: rid, p_error: e instanceof Error ? e.message : "Could not send rooms" });
      }
    });
  }
  return NextResponse.json({ ok: true, result: result.result });
}
