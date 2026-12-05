import type { Room, Stay, StaySource } from "./types";
import { supabaseBrowser } from "./supabase/client";

/** What the front desk sees for a room today, in priority order. */
export type RoomState = "in_house" | "arriving" | "leaving" | "dirty" | "out_of_order" | "ready";

export const ROOM_STATE: Record<RoomState, { label: string; card: string; dot: string }> = {
  in_house: { label: "In house", card: "bg-brand text-white border-brand", dot: "var(--color-brand)" },
  arriving: { label: "Arriving", card: "bg-[#2563eb]/10 text-ink border-[#2563eb]", dot: "#2563eb" },
  leaving: { label: "Leaving", card: "bg-warn-soft text-warn-ink border-warn", dot: "var(--color-warn)" },
  dirty: { label: "To clean", card: "bg-track text-ink-2 border-dashed border-muted/50", dot: "var(--color-muted)" },
  out_of_order: { label: "Out of order", card: "bg-ink-2 text-sand border-ink-2", dot: "var(--color-ink-2)" },
  ready: { label: "Ready", card: "bg-white text-ink border-line", dot: "var(--color-chair-edge)" },
};

export const SOURCE: Record<StaySource, { label: string; short: string; color: string }> = {
  direct: { label: "Direct", short: "D", color: "#3a3842" },
  walk_in: { label: "Walk-in", short: "W", color: "#3a3842" },
  phone: { label: "Phone", short: "P", color: "#3a3842" },
  booking_com: { label: "Booking.com", short: "B", color: "#003580" },
  agoda: { label: "Agoda", short: "A", color: "#b91c1c" },
  expedia: { label: "Expedia", short: "E", color: "#a16207" },
  airbnb: { label: "Airbnb", short: "Ab", color: "#be123c" },
  mmt: { label: "MakeMyTrip", short: "M", color: "#c2410c" },
  other: { label: "Other site", short: "O", color: "#475569" },
};

export function isOta(s: Pick<Stay, "source">) {
  return !["direct", "walk_in", "phone"].includes(s.source);
}

export function nights(s: Pick<Stay, "check_in" | "check_out">) {
  return Math.round((Date.parse(s.check_out) - Date.parse(s.check_in)) / 86400000);
}

export function dayLabel(day: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) {
  return new Date(day + "T00:00:00").toLocaleDateString("en-IN", opts);
}

export function addDay(day: string, n: number) {
  const d = new Date(Date.parse(day + "T00:00:00Z") + n * 86400000);
  return d.toISOString().slice(0, 10);
}

/** The stay that matters for a room today: someone in it, else someone due in, else someone due out. */
export function roomToday(room: Room, stays: Stay[], today: string): { state: RoomState; stay: Stay | null; next: Stay | null } {
  const mine = stays.filter((s) => s.room_id === room.id && (s.status === "booked" || s.status === "in_house"));
  const inHouse = mine.find((s) => s.status === "in_house") ?? null;
  const arriving = mine.find((s) => s.status === "booked" && s.check_in <= today && s.check_out > today) ?? null;
  const next = mine.filter((s) => s.status === "booked" && s.check_in > today).sort((a, b) => a.check_in.localeCompare(b.check_in))[0] ?? null;
  if (room.status === "out_of_order") return { state: "out_of_order", stay: null, next };
  if (inHouse) return { state: inHouse.check_out <= today ? "leaving" : "in_house", stay: inHouse, next };
  if (arriving) return { state: "arriving", stay: arriving, next };
  if (room.status === "dirty") return { state: "dirty", stay: null, next };
  return { state: "ready", stay: null, next };
}

/**
 * Ask the server to send the new free-room counts to Booking.com, Agoda and the rest.
 * Fire and forget: the daily check sends everything again anyway.
 */
export async function pushChannel(restaurantId: string, opts: { from?: string; to?: string; rates?: boolean } = {}) {
  try {
    const { data } = await supabaseBrowser().auth.getSession();
    const token = data.session?.access_token;
    if (!token) return null;
    const res = await fetch("/api/channel/push", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ restaurantId, ...opts }),
    });
    return (await res.json()) as { ok: boolean; skipped?: string; error?: string };
  } catch {
    return null;
  }
}

/** Calls an owner-only setup action on the server (create hotel, send room types, connect a site). */
export async function channelSetup<T = Record<string, unknown>>(restaurantId: string, action: string, extra: Record<string, unknown> = {}) {
  const { data } = await supabaseBrowser().auth.getSession();
  const res = await fetch("/api/channel/setup", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
    body: JSON.stringify({ restaurantId, action, ...extra }),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? "Something went wrong");
  return json;
}

/** Form C details in the order the FRRO site asks for them. */
export function formCText(s: Stay, roomNo: string, hotel: string) {
  return [
    `Hotel: ${hotel}`,
    `Name: ${s.guest_name}`,
    `Nationality: ${s.nationality ?? ""}`,
    `Passport no: ${s.passport_no ?? ""}`,
    `Visa no: ${s.visa_no ?? ""}`,
    `Arrival: ${s.check_in}`,
    `Expected departure: ${s.check_out}`,
    `Room: ${roomNo}`,
    `Phone: ${s.guest_phone ?? ""}`,
  ].join("\n");
}
