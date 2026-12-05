import { NextResponse } from "next/server";
import { userDb, zs, zsConfigured } from "@/lib/zimmerstack";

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
      if (!propertyId) return NextResponse.json({ ok: true, configured: true, propertyId: null });
      const [channels, sync] = await Promise.all([
        zs<{ data: unknown }>("GET", "/channels", { propertyId }).catch((e) => ({ data: { error: String(e.message ?? e) } })),
        zs<{ data: unknown }>("GET", "/sync", { propertyId }).catch((e) => ({ data: { error: String(e.message ?? e) } })),
      ]);
      return NextResponse.json({ ok: true, configured: true, propertyId, channels: channels.data, sync: sync.data });
    }

    if (body.action === "property") {
      if (propertyId) return NextResponse.json({ ok: true, propertyId });
      const { data: r } = await db.from("restaurants").select("name, address, phone, country, time_zone").eq("id", rid).single();
      const { data: types } = await db.from("room_types").select("id, name, base_rate, max_adults, max_children").eq("restaurant_id", rid).order("sort");
      const { data: me } = await db.auth.getUser();
      const rr = r as { name: string; address: string | null; country: string; time_zone: string };
      const res = await zs<{ data: { id?: number; property?: { id: number } } }>("POST", "/properties", {
        idempotencyKey: `property-${rid}`,
        body: {
          name: rr.name,
          ownerEmail: me.user?.email,
          currency: rr.country === "AE" ? "AED" : "INR",
          timezone: rr.time_zone,
          address: { line1: rr.address ?? rr.name, city: "", state: "", postalCode: "", country: rr.country },
          roomTypes: ((types ?? []) as RoomType[]).slice(0, 20).map((t) => ({ ref: t.id, name: t.name, defaultRate: Number(t.base_rate), maxAdults: t.max_adults, maxChildren: t.max_children })),
        },
      });
      propertyId = res.data.id ?? res.data.property?.id ?? null;
      if (!propertyId) throw new Error("The channel manager did not return a hotel id");
      await db.rpc("save_channel_settings", { p_restaurant: rid, p_info: { zs_property_id: propertyId } });
      return NextResponse.json({ ok: true, propertyId });
    }

    if (!propertyId) return NextResponse.json({ error: "Create the hotel at the channel manager first." }, { status: 400 });

    if (body.action === "catalog") {
      const { data: types } = await db.from("room_types").select("id, name, base_rate, max_adults, max_children").eq("restaurant_id", rid).order("sort");
      const list = (types ?? []) as RoomType[];
      await zs("PUT", "/catalog/room-types", { propertyId, body: { roomTypes: list.map((t) => ({ ref: t.id, name: t.name, maxAdults: t.max_adults, maxChildren: t.max_children })) } });
      await zs("PUT", "/catalog/rate-plans", {
        propertyId,
        body: { ratePlans: list.map((t) => ({ ref: `rp-${t.id}`, roomTypeRef: t.id, name: "Room only", mealPlan: "EP", occupancy: t.max_adults, refundable: true, defaultRate: Number(t.base_rate) })) },
      });
      const cat = await zs<{ data: { roomTypes?: { id: number; ref?: string }[]; ratePlans?: { id: number; ref?: string; roomTypeRef?: string }[] } }>("GET", "/catalog", { propertyId });
      const mapped = list.map((t) => ({
        id: t.id,
        zs_room_type_id: cat.data.roomTypes?.find((x) => x.ref === t.id)?.id ?? null,
        zs_rate_plan_id: cat.data.ratePlans?.find((x) => x.ref === `rp-${t.id}`)?.id ?? null,
      }));
      await db.rpc("save_channel_settings", { p_restaurant: rid, p_info: { room_types: mapped } });
      return NextResponse.json({ ok: true, mapped });
    }

    if (body.action === "connect") {
      const res = await zs<{ data: { url?: string; connectUrl?: string } }>("POST", "/connect-links", { body: { propertyId, expiresInHours: 72, channel: body.channel } });
      return NextResponse.json({ ok: true, url: res.data.url ?? res.data.connectUrl });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Channel manager error" }, { status: 502 });
  }
}
