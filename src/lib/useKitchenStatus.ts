"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "./supabase/client";

export type KitchenState = "queued" | "cooking" | "ready";

export const KITCHEN_BADGE: Record<KitchenState, { label: string; className: string }> = {
  queued: { label: "In queue", className: "bg-orange-100 text-orange-900" },
  cooking: { label: "Cooking", className: "bg-amber-100 text-amber-900" },
  ready: { label: "Ready to serve", className: "bg-green-100 text-green-900" },
};

/**
 * Live kitchen state of every open bill: the most advanced active KOT wins
 * (any ticket ready → "ready", else any cooking → "cooking", else "queued").
 */
export function useKitchenStatus(restaurantId: string): Record<string, KitchenState> {
  const supabase = supabaseBrowser();
  const [map, setMap] = useState<Record<string, KitchenState>>({});

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("kot_tickets")
      .select("order_id, status")
      .eq("restaurant_id", restaurantId)
      .eq("kind", "add")
      .in("status", ["new", "preparing", "ready"]);
    const rank: Record<string, number> = { new: 1, preparing: 2, ready: 3 };
    const best: Record<string, number> = {};
    (data ?? []).forEach((t: { order_id: string; status: string }) => {
      best[t.order_id] = Math.max(best[t.order_id] ?? 0, rank[t.status] ?? 0);
    });
    const next: Record<string, KitchenState> = {};
    Object.entries(best).forEach(([id, r]) => {
      next[id] = r === 3 ? "ready" : r === 2 ? "cooking" : "queued";
    });
    setMap(next);
  }, [supabase, restaurantId]);

  useEffect(() => {
    load();
    const channel = supabase
      .channel(`kitchen-status-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "kot_tickets", filter: `restaurant_id=eq.${restaurantId}` }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, restaurantId, load]);

  return map;
}
