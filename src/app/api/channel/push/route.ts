import { NextResponse } from "next/server";
import { addDays, anonDb, pushNumbers, todayIn, userDb, zsConfigured } from "@/lib/zimmerstack";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Called by the app after a booking, check-out, room status or price change, so every site
 * shows the new free-room count at once. The caller's own session decides what may be read:
 * nothing is sent for a business they do not work at. Body: { restaurantId, from?, to?, rates? }.
 */
export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { restaurantId?: string; from?: string; to?: string; rates?: boolean };
  if (!body.restaurantId) return NextResponse.json({ error: "Missing business" }, { status: 400 });
  if (!zsConfigured()) return NextResponse.json({ ok: false, skipped: "not set up" });

  const db = userDb(token);
  const { data: ch, error: chErr } = await db.rpc("channel_property", { p_restaurant: body.restaurantId });
  if (chErr) return NextResponse.json({ error: chErr.message }, { status: 403 });
  const info = ch as { zs_property_id: number | null; time_zone: string; country: string } | null;
  if (!info?.zs_property_id) return NextResponse.json({ ok: false, skipped: "channel off" });

  const today = todayIn(info.time_zone);
  const from = body.from && body.from > today ? body.from : today;
  const to = body.to && body.to < addDays(today, 500) ? body.to : addDays(today, 365);
  const { data: cells, error } = await db.rpc("lodge_availability", { p_restaurant: body.restaurantId, p_from: from, p_to: to });
  if (error) return NextResponse.json({ error: error.message }, { status: 403 });

  const ingest = process.env.CHANNEL_INGEST_TOKEN ?? "";
  try {
    const sent = await pushNumbers(info.zs_property_id, cells ?? [], info.country === "AE" ? "AED" : "INR", Boolean(body.rates));
    await anonDb().rpc("channel_mark", { p_token: ingest, p_restaurant: body.restaurantId, p_error: null });
    return NextResponse.json({ ok: true, ...sent });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Could not send";
    await anonDb().rpc("channel_mark", { p_token: ingest, p_restaurant: body.restaurantId, p_error: msg });
    return NextResponse.json({ ok: false, error: msg }, { status: 502 });
  }
}
