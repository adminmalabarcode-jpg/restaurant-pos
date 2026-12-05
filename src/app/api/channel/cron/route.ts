import { NextResponse } from "next/server";
import { addDays, anonDb, pushNumbers, todayIn, zs } from "@/lib/zimmerstack";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Target = { restaurant_id: string; zs_property_id: number; time_zone: string; country: string; last_event_at: string | null };

/**
 * Daily safety check (Vercel cron). For every connected hotel:
 *  1. fetch bookings changed since the last event we saw, in case a webhook was missed;
 *  2. send the full year of free rooms and prices again, so the sites and we never drift apart.
 */
export async function GET(request: Request) {
  if (request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "not allowed" }, { status: 401 });
  }
  const token = process.env.CHANNEL_INGEST_TOKEN ?? "";
  const db = anonDb();
  const { data, error } = await db.rpc("channel_targets", { p_token: token });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const report: Record<string, string> = {};

  for (const t of (data ?? []) as Target[]) {
    try {
      // 1. Catch up on bookings (the database ignores ones it already has).
      const since = new Date(Date.parse(t.last_event_at ?? new Date(Date.now() - 7 * 86400000).toISOString()) - 3600_000).toISOString();
      let cursor: string | undefined;
      for (let page = 0; page < 20; page++) {
        const q = cursor ? `?cursor=${encodeURIComponent(cursor)}&limit=100` : `?since=${encodeURIComponent(since)}&limit=100`;
        const res = await zs<{ data: { items: Record<string, unknown>[]; more: boolean; nextCursor?: string } }>("GET", "/channel-bookings" + q, { propertyId: t.zs_property_id });
        for (const b of res.data.items) {
          const event = {
            id: `pull:${b.id}:${b.version}`,
            type: b.status === "CANCELLED" ? "channel.booking.cancelled" : "channel.booking.modified",
            property: { id: t.zs_property_id },
            data: { booking: b },
          };
          await db.rpc("channel_ingest", { p_token: token, p_event: event });
        }
        if (!res.data.more || !res.data.nextCursor) break;
        cursor = res.data.nextCursor;
      }
      // 2. Send everything again.
      const today = todayIn(t.time_zone);
      const { data: cells, error: aErr } = await db.rpc("lodge_availability", { p_restaurant: t.restaurant_id, p_from: today, p_to: addDays(today, 365), p_token: token });
      if (aErr) throw aErr;
      await pushNumbers(t.zs_property_id, cells ?? [], t.country === "AE" ? "AED" : "INR", true);
      await db.rpc("channel_mark", { p_token: token, p_restaurant: t.restaurant_id, p_error: null });
      report[t.restaurant_id] = "ok";
    } catch (e) {
      const msg = e instanceof Error ? e.message : "failed";
      await db.rpc("channel_mark", { p_token: token, p_restaurant: t.restaurant_id, p_error: msg });
      report[t.restaurant_id] = msg;
    }
  }
  return NextResponse.json({ ok: true, report });
}
