"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "./supabase/client";
import { errorText, todayLocal } from "./format";
import type { Room, RoomType, Stay } from "./types";

/**
 * Room types, rooms and the live stays (booked or in house) of a hotel, kept fresh as
 * the front desk, housekeeping and the booking sites change them.
 */
export function useLodge(restaurantId: string, range?: { from: string; to: string }) {
  const supabase = supabaseBrowser();
  const [types, setTypes] = useState<RoomType[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [stays, setStays] = useState<Stay[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const today = todayLocal();
  const from = range?.from;
  const to = range?.to;

  const load = useCallback(async () => {
    let q = supabase.from("stays").select("*").eq("restaurant_id", restaurantId);
    q = from && to
      ? q.in("status", ["booked", "in_house", "checked_out"]).lt("check_in", to).gt("check_out", from)
      : q.in("status", ["booked", "in_house"]);
    const [t, r, s] = await Promise.all([
      supabase.from("room_types").select("*").eq("restaurant_id", restaurantId).order("sort").order("name"),
      supabase.from("rooms").select("*").eq("restaurant_id", restaurantId).order("sort").order("number"),
      q.order("check_in"),
    ]);
    const err = t.error || r.error || s.error;
    if (err) setError(errorText(err));
    setTypes((t.data ?? []) as RoomType[]);
    setRooms((r.data ?? []) as Room[]);
    setStays((s.data ?? []) as Stay[]);
    setLoading(false);
  }, [supabase, restaurantId, from, to]);

  useEffect(() => {
    load();
    const ch = supabase
      .channel(`lodge-${restaurantId}-${from ?? ""}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "stays", filter: `restaurant_id=eq.${restaurantId}` }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "rooms", filter: `restaurant_id=eq.${restaurantId}` }, load)
      .subscribe();
    const timer = setInterval(load, 60_000);
    return () => {
      supabase.removeChannel(ch);
      clearInterval(timer);
    };
  }, [load, supabase, restaurantId, from]);

  return { types, rooms, stays, loading, error, reload: load, today };
}
