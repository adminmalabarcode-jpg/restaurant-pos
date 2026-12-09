"use client";

import { createContext, createElement, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { money, todayLocal } from "@/lib/format";

export type Alert = {
  key: string;
  title: string;
  sub: string;
  href: string;
  /** ok = good news, warn = needs doing soon, bad = money or guests at risk, info = for your day */
  tone: "info" | "warn" | "bad" | "ok";
  count: number;
  /** Something new that happened (a booking came in). It goes away once opened or marked read. */
  event?: boolean;
};

const seenKey = (rid: string, uid: string) => `pos.seen.${rid}.${uid}`;
function readSeen(rid: string, uid: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(seenKey(rid, uid)) ?? "[]") as string[];
  } catch {
    return [];
  }
}
function writeSeen(rid: string, uid: string, keys: string[]) {
  try {
    localStorage.setItem(seenKey(rid, uid), JSON.stringify(keys.slice(-300)));
  } catch {
    /* storage can be off; the alert simply stays */
  }
}

/** The few things that need a person today. Each check runs only where that feature is on and this person may act on it. */
function useAlertsLoader() {
  const supabase = supabaseBrowser();
  const { restaurant, settings, can, userId } = useStaff();
  const pathname = usePathname();
  const mods = settings.modules;
  const allowed = (k: string) => (restaurant.allowed_modules as unknown as Record<string, boolean> | undefined)?.[k] !== false;
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const today = todayLocal();
    const out: Alert[] = [];
    const jobs: Promise<void>[] = [];

    if (can("billing") || can("settle")) {
      jobs.push((async () => {
        const { data } = await supabase.from("orders").select("total").eq("restaurant_id", restaurant.id).in("status", ["open", "held"]).is("stay_id", null);
        const rows = (data ?? []) as { total: number }[];
        if (rows.length) out.push({ key: "open", title: `${rows.length} open bill${rows.length > 1 ? "s" : ""}`, sub: `${money(rows.reduce((a, r) => a + Number(r.total), 0))} not paid yet`, href: "/held", tone: "warn", count: rows.length });
      })());
    }
    if (mods.stock && allowed("stock") && (can("stock") || can("menu"))) {
      jobs.push((async () => {
        const { data } = await supabase.from("menu_items").select("name, stock_qty, reorder_level").eq("restaurant_id", restaurant.id).eq("track_stock", true);
        const low = ((data ?? []) as { name: string; stock_qty: number; reorder_level: number | null }[]).filter((i) => Number(i.stock_qty) <= Number(i.reorder_level ?? 0));
        if (low.length) out.push({ key: "stock", title: `${low.length} item${low.length > 1 ? "s" : ""} low in stock`, sub: low.slice(0, 4).map((i) => i.name).join(", ") + (low.length > 4 ? "…" : ""), href: "/stock", tone: "warn", count: low.length });
      })());
    }
    if (mods.khata && allowed("khata") && (can("settle") || can("customers"))) {
      jobs.push((async () => {
        const { data } = await supabase.rpc("khata_list", { p_restaurant: restaurant.id });
        const due = ((data ?? []) as { balance: number; overdue_days: number | null }[]).filter((r) => Number(r.overdue_days ?? 0) > 0 && Number(r.balance) > 0);
        if (due.length) out.push({ key: "khata", title: `${money(due.reduce((a, r) => a + Number(r.balance), 0))} khata overdue`, sub: `${due.length} customer${due.length > 1 ? "s" : ""} · send reminders`, href: "/khata", tone: "bad", count: due.length });
      })());
    }
    if (can("shift")) {
      jobs.push((async () => {
        const { data } = await supabase.from("shifts").select("id, opened_at").eq("restaurant_id", restaurant.id).eq("status", "open").maybeSingle();
        const s = data as { id: string; opened_at: string } | null;
        if (!s) out.push({ key: "shift", title: "Cash shift not open", sub: "Open it to count cash in the drawer", href: "/shift", tone: "info", count: 1 });
        else if (new Date(s.opened_at).toLocaleDateString("en-CA") < today) out.push({ key: "shift", title: "Close yesterday's cash shift", sub: "It is still open from an earlier day", href: "/shift", tone: "warn", count: 1 });
      })());
    }
    if (mods.rooms && allowed("rooms") && (can("billing") || can("settle"))) {
      jobs.push((async () => {
        const { data } = await supabase.from("stays").select("status, check_in, check_out, conflict").eq("restaurant_id", restaurant.id).in("status", ["booked", "in_house"]).lte("check_in", today);
        const rows = (data ?? []) as { status: string; check_in: string; check_out: string; conflict: string | null }[];
        const conflicts = rows.filter((r) => r.conflict).length;
        const arriving = rows.filter((r) => r.status === "booked" && r.check_in <= today).length;
        const leaving = rows.filter((r) => r.status === "in_house" && r.check_out <= today).length;
        if (conflicts) out.push({ key: "conflict", title: `${conflicts} booking${conflicts > 1 ? "s" : ""} need a room`, sub: "Overbooked or not matched from a booking site", href: "/rooms", tone: "bad", count: conflicts });
        if (arriving) out.push({ key: "arrive", title: `${arriving} guest${arriving > 1 ? "s" : ""} arriving`, sub: "Check them in from the front desk", href: "/rooms", tone: "info", count: arriving });
        if (leaving) out.push({ key: "leave", title: `${leaving} guest${leaving > 1 ? "s" : ""} leaving today`, sub: "Take payment and check out", href: "/rooms", tone: "warn", count: leaving });
      })());
    }
    if (mods.tables && can("billing")) {
      jobs.push((async () => {
        const { count } = await supabase.from("table_reservations").select("id", { count: "exact", head: true }).eq("restaurant_id", restaurant.id).eq("status", "booked")
          .gte("at", new Date(Date.now() - 30 * 60_000).toISOString()).lt("at", new Date(Date.now() + 3 * 3600_000).toISOString());
        if (count) out.push({ key: "booking", title: `${count} table booking${count > 1 ? "s" : ""} in the next 3 hours`, sub: "See them on the Tables screen", href: "/tables", tone: "info", count });
      })());
    }
    if (mods.appointments && allowed("appointments") && can("billing")) {
      jobs.push((async () => {
        const { count } = await supabase.from("appointments").select("id", { count: "exact", head: true }).eq("restaurant_id", restaurant.id).eq("status", "booked").gte("starts_at", new Date().toISOString()).lt("starts_at", endOfDay());
        if (count) out.push({ key: "appt", title: `${count} appointment${count > 1 ? "s" : ""} still to come today`, sub: "See the calendar", href: "/calendar", tone: "info", count });
      })());
    }
    // New things that came in from someone else (online, booking sites, another counter) in the last 3 days.
    const since = new Date(Date.now() - 3 * 86400_000).toISOString();
    const seen = new Set(readSeen(restaurant.id, userId));
    const fresh = <T extends { created_by: string | null }>(rows: T[]) => rows.filter((r) => r.created_by !== userId);
    if (mods.rooms && allowed("rooms") && (can("billing") || can("settle"))) {
      jobs.push((async () => {
        const { data } = await supabase.from("stays").select("id, guest_name, check_in, source, created_by").eq("restaurant_id", restaurant.id).gte("created_at", since).order("created_at", { ascending: false }).limit(20);
        for (const r of fresh((data ?? []) as { id: string; guest_name: string; check_in: string; source: string; created_by: string | null }[])) {
          const key = `new:stay:${r.id}`;
          if (!seen.has(key)) out.push({ key, title: `New booking · ${r.guest_name}`, sub: `Arrives ${new Date(r.check_in + "T00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · ${r.source.replace(/_/g, " ")}`, href: `/rooms/stay/${r.id}`, tone: "ok", count: 1, event: true });
        }
      })());
    }
    if (mods.appointments && allowed("appointments") && can("billing")) {
      jobs.push((async () => {
        const { data } = await supabase.from("appointments").select("id, customer_name, starts_at, created_by").eq("restaurant_id", restaurant.id).gte("created_at", since).order("created_at", { ascending: false }).limit(20);
        for (const r of fresh((data ?? []) as { id: string; customer_name: string | null; starts_at: string; created_by: string | null }[])) {
          const key = `new:appt:${r.id}`;
          if (!seen.has(key)) out.push({ key, title: `New appointment · ${r.customer_name ?? "Guest"}`, sub: new Date(r.starts_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }), href: "/calendar", tone: "ok", count: 1, event: true });
        }
      })());
    }
    if (mods.tables && can("billing")) {
      jobs.push((async () => {
        const { data } = await supabase.from("table_reservations").select("id, guest_name, at, created_by").eq("restaurant_id", restaurant.id).gte("created_at", since).order("created_at", { ascending: false }).limit(20);
        for (const r of fresh((data ?? []) as { id: string; guest_name: string | null; at: string; created_by: string | null }[])) {
          const key = `new:table:${r.id}`;
          if (!seen.has(key)) out.push({ key, title: `New table booking · ${r.guest_name ?? "Guest"}`, sub: new Date(r.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }), href: "/tables", tone: "ok", count: 1, event: true });
        }
      })());
    }
    await Promise.allSettled(jobs);
    const rank = { bad: 0, warn: 1, info: 2, ok: 3 };
    setAlerts(out.sort((a, b) => (a.event === b.event ? rank[a.tone] - rank[b.tone] : a.event ? -1 : 1)));
    setLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, restaurant.id, userId, mods.stock, mods.khata, mods.rooms, mods.appointments, mods.tables]);

  // Check again: every 2 minutes, when coming back to the app, after moving to another page,
  // and straight away when a bill, shift, booking or appointment changes anywhere.
  const timer = useRef<number | undefined>(undefined);
  const soon = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(load, 700);
  }, [load]);
  useEffect(() => {
    load();
    const t = window.setInterval(load, 120_000);
    const onShow = () => document.visibilityState === "visible" && soon();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", soon);
    const f = `restaurant_id=eq.${restaurant.id}`;
    const ch = supabase.channel(`alerts-${restaurant.id}`);
    for (const table of ["orders", "shifts", "stays", "appointments", "table_reservations"]) {
      ch.on("postgres_changes", { event: "*", schema: "public", table, filter: f }, soon);
    }
    ch.subscribe();
    return () => {
      window.clearInterval(t);
      window.clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", soon);
      supabase.removeChannel(ch);
    };
  }, [load, soon, supabase, restaurant.id]);
  useEffect(() => {
    soon();
  }, [pathname, soon]);

  const markSeen = useCallback(
    (keys: string[]) => {
      if (!keys.length) return;
      writeSeen(restaurant.id, userId, [...readSeen(restaurant.id, userId), ...keys]);
      setAlerts((a) => a.filter((x) => !keys.includes(x.key)));
    },
    [restaurant.id, userId],
  );

  return { alerts, loaded, reload: load, markSeen };
}

export const ALERT_DOT: Record<Alert["tone"], string> = { bad: "#ef4444", warn: "var(--color-bright)", info: "#3b82f6", ok: "#22c55e" };

function endOfDay() {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d.toISOString();
}

type AlertsValue = { alerts: Alert[]; loaded: boolean; reload: () => Promise<void>; markSeen: (keys: string[]) => void };
const AlertsContext = createContext<AlertsValue>({ alerts: [], loaded: false, reload: async () => {}, markSeen: () => {} });

/** Loads the alerts once for the whole app (top bar, phone header and Home share them). */
export function AlertsProvider({ children }: { children: ReactNode }) {
  const value = useAlertsLoader();
  return createElement(AlertsContext.Provider, { value }, children);
}

export function useAlerts() {
  return useContext(AlertsContext);
}
