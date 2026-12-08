import { NextResponse } from "next/server";
import { addDays, todayIn, userDb, zs, zsConfigured } from "@/lib/zimmerstack";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RoomType = { id: string; name: string; base_rate: number; max_adults: number; max_children: number };

/**
 * Owner-only setup with the channel manager. Body: { restaurantId, action }
 *   status   - is the key set, which sites are connected, last sync state
 *   property - create this hotel at ZimmerStack (once) and remember its id
 *   catalog  - send our room types and a room-only price plan for each, and remember their ids
 *   connect  - a link where the owner signs in to Booking.com / Agoda and approves the connection
 */
export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { restaurantId?: string; action?: string; channel?: string };
  const rid = body.restaurantId;
  if (!rid) return NextResponse.json({ error: "Missing business" }, { status: 400 });

  const db = userDb(token);
  // Only people with Settings permission can read channel_settings; this doubles as the permission check.
  const { error: permErr } = await db.rpc("save_channel_settings", { p_restaurant: rid, p_info: {} });
  if (permErr) return NextResponse.json({ error: permErr.message }, { status: 403 });
  if (!zsConfigured()) return NextResponse.json({ ok: false, configured: false });

  const { data: ch } = await db.from("channel_settings").select("*").eq("restaurant_id", rid).single();
  let propertyId = (ch as { zs_property_id: number | null }).zs_property_id;

  try {
    if (body.action === "status") {
      if (!propertyId) return NextResponse.json({ ok: true, configured: true, sandbox: (process.env.ZS_API_KEY ?? "").startsWith("zsk_test_"), propertyId: null });
      const [channels, sync] = await Promise.all([
        zs<{ data: unknown }>("GET", "/channels", { propertyId }).catch((e) => ({ data: { error: String(e.message ?? e) } })),
        zs<{ data: unknown }>("GET", "/sync", { propertyId }).catch((e) => ({ data: { error: String(e.message ?? e) } })),
      ]);
      const sandbox = (process.env.ZS_API_KEY ?? "").startsWith("zsk_test_");
      return NextResponse.json({ ok: true, configured: true, sandbox, propertyId, channels: channels.data, sync: sync.data });
    }

    if (body.action === "property") {
      if (propertyId) return NextResponse.json({ ok: true, propertyId });
      const [{ data: r }, { data: types }, { data: rooms }, { data: me }] = await Promise.all([
        db.from("restaurants").select("name, address, phone, country, time_zone, gstin").eq("id", rid).single(),
        db.from("room_types").select("id, name, base_rate, max_adults, max_children").eq("restaurant_id", rid).order("sort"),
        db.from("rooms").select("room_type_id").eq("restaurant_id", rid),
        db.auth.getUser(),
      ]);
      const rr = r as { name: string; address: string | null; phone: string | null; country: string; time_zone: string; gstin: string | null };
      if (!rr.phone) return NextResponse.json({ error: "Add the hotel's phone number in Settings first." }, { status: 400 });
      const count = new Map<string, number>();
      for (const x of (rooms ?? []) as { room_type_id: string }[]) count.set(x.room_type_id, (count.get(x.room_type_id) ?? 0) + 1);
      const list = ((types ?? []) as RoomType[]).filter((t) => (count.get(t.id) ?? 0) > 0).slice(0, 20);
      if (list.length === 0) return NextResponse.json({ error: "Add room types and rooms first." }, { status: 400 });
      const lines = (rr.address ?? "").split(/\n|,/).map((x) => x.trim()).filter(Boolean);
      const res = await zs<{ data: { id?: number } }>("POST", "/properties", {
        idempotencyKey: `property-${rid}`,
        body: {
          name: rr.name.slice(0, 120),
          owner: { name: rr.name.slice(0, 120), email: me.user?.email, phone: rr.phone },
          address: { line1: lines[0] ?? rr.name, city: lines.at(-1) ?? lines[0] ?? rr.name, country: rr.country },
          currency: rr.country === "AE" ? "AED" : "INR",
          timezone: rr.time_zone,
          ...(rr.country === "IN" && rr.gstin ? { taxId: rr.gstin } : {}),
          roomTypes: list.map((t) => ({
            ref: t.id,
            name: t.name.slice(0, 80),
            roomCount: Math.min(50, Math.max(1, count.get(t.id) ?? 1)),
            defaultRate: Math.max(1, Number(t.base_rate) || 1),
            adults: Math.min(10, Math.max(1, Number(t.max_adults) || 2)),
          })),
        },
      });
      propertyId = res.data.id ?? null;
      if (!propertyId) throw new Error("The channel manager did not return a hotel id");
      await db.rpc("save_channel_settings", { p_restaurant: rid, p_info: { zs_property_id: propertyId } });
      return NextResponse.json({ ok: true, propertyId });
    }

    if (!propertyId) return NextResponse.json({ error: "Create the hotel at the channel manager first." }, { status: 400 });

    if (body.action === "catalog") {
      const [{ data: types }, { data: rooms }] = await Promise.all([
        db.from("room_types").select("id, name, base_rate, max_adults, max_children").eq("restaurant_id", rid).order("sort"),
        db.from("rooms").select("room_type_id").eq("restaurant_id", rid),
      ]);
      const count = new Map<string, number>();
      for (const r of (rooms ?? []) as { room_type_id: string }[]) count.set(r.room_type_id, (count.get(r.room_type_id) ?? 0) + 1);
      // A room type with no rooms yet cannot be sold, so it is not sent.
      const list = ((types ?? []) as RoomType[]).filter((t) => (count.get(t.id) ?? 0) > 0).slice(0, 50);
      if (list.length === 0) return NextResponse.json({ error: "Add rooms to your room types first." }, { status: 400 });
      const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(n) || 0)));
      const rt = await zs<{ data: { items?: { ref: string; id: number }[] } }>("PUT", "/catalog/room-types", {
        propertyId,
        body: {
          roomTypes: list.map((t) => ({
            ref: t.id,
            name: t.name.slice(0, 80),
            roomCount: clamp(count.get(t.id) ?? 1, 1, 200),
            adults: clamp(t.max_adults, 1, 12),
            children: clamp(t.max_children, 0, 8),
          })),
        },
      });
      const rp = await zs<{ data: { items?: { ref: string; id: number }[] } }>("PUT", "/catalog/rate-plans", {
        propertyId,
        body: {
          ratePlans: list.map((t) => ({
            ref: `rp-${t.id}`,
            roomTypeRef: t.id,
            name: "Room only",
            mealPlan: "EP",
            occupancy: clamp(t.max_adults, 1, 12),
            refundable: true,
            defaultRate: Math.max(1, Number(t.base_rate) || 1),
          })),
        },
      });
      const mapped = list.map((t) => ({
        id: t.id,
        zs_room_type_id: rt.data.items?.find((x) => x.ref === t.id)?.id ?? null,
        zs_rate_plan_id: rp.data.items?.find((x) => x.ref === `rp-${t.id}`)?.id ?? null,
      }));
      await db.rpc("save_channel_settings", { p_restaurant: rid, p_info: { room_types: mapped } });
      return NextResponse.json({ ok: true, mapped });
    }

    if (body.action === "connect") {
      const CHANNEL: Record<string, string> = { booking_com: "bookingcom", agoda: "agoda", expedia: "expedia", mmt: "gommt", airbnb: "airbnb" };
      const channel = CHANNEL[body.channel ?? ""];
      if (!channel) return NextResponse.json({ error: "Unknown booking site" }, { status: 400 });
      const res = await zs<{ data: { url?: string | null } }>("POST", "/connect-links", { body: { propertyId: Number(propertyId), channel, expiresInHours: 72 } });
      if (!res.data.url) return NextResponse.json({ error: "The channel manager did not return a link. Try again." }, { status: 502 });
      return NextResponse.json({ ok: true, url: res.data.url });
    }

    if (body.action === "test_booking") {
      // Sandbox only: ZimmerStack makes a pretend booking and sends it back through the webhook.
      if (!(process.env.ZS_API_KEY ?? "").startsWith("zsk_test_")) {
        return NextResponse.json({ error: "Test bookings work only with a test key." }, { status: 400 });
      }
      const { data: t } = await db
        .from("room_types")
        .select("id, max_adults, zs_room_type_id")
        .eq("restaurant_id", rid)
        .not("zs_room_type_id", "is", null)
        .order("sort")
        .limit(1)
        .maybeSingle();
      const rt = t as { id: string; max_adults: number; zs_room_type_id: number } | null;
      if (!rt) return NextResponse.json({ error: "Send your room types first." }, { status: 400 });
      const { data: rr } = await db.from("restaurants").select("time_zone").eq("id", rid).single();
      const checkIn = addDays(todayIn((rr as { time_zone: string }).time_zone), 7);
      const res = await zs<{ data: { reference?: string; guestName?: string } }>("POST", "/sandbox/bookings", {
        propertyId,
        body: { roomTypeId: rt.zs_room_type_id, checkIn, nights: 2, adults: Math.min(6, Math.max(1, rt.max_adults)), otaName: "Booking.com" },
      });
      return NextResponse.json({ ok: true, reference: res.data.reference, guest: res.data.guestName, checkIn });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Channel manager error" }, { status: 502 });
  }
}
