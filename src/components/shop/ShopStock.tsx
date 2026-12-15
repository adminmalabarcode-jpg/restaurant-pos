"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ClipboardCheck, MessageCircle, Minus, Plus, Truck, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money } from "@/lib/format";
import { fmtQty } from "@/lib/business";
import { kindFeatures } from "@/lib/shopKinds";
import type { MenuItem } from "@/lib/types";
import { useNotify } from "@/components/Notify";
import { Guide } from "@/components/Guide";
import { ItemSheet } from "@/components/stock/ItemSheet";
import { sendOrder } from "./order";
import { Empty, btnLight, card } from "./ui";

type Row = { id: string; name: string; unit: string; stock_qty: number; week_q: number; supplier_id: string | null; sup: string | null; batch_id?: string; batch_no?: string; expiry?: string; worth?: number };
type Ov = { worth: number; pieces: number; low: Row[]; none: Row[]; idle: Row[]; fresh: Row[]; expiring: Row[]; orders: { id: string; supplier_id: string; sup: string; items: { item_id: string; name: string; qty: number; unit: string }[]; created_at: string }[] };
type Tab = "low" | "none" | "idle" | "fresh" | "expiring" | "expired" | "order";

const initials = (t: string) => t.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
const mmyy = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-IN", { month: "2-digit", year: "2-digit" });

/** Shops: what is low, sold out, not selling, new or expiring, and an order list for each supplier. */
export function ShopStock() {
  const supabase = supabaseBrowser();
  const { restaurant, settings, can } = useStaff();
  const { toast } = useNotify();
  const f = kindFeatures(settings.shop_kind);
  const [ov, setOv] = useState<Ov | null>(null);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [sups, setSups] = useState<{ id: string; name: string; phone: string | null }[]>([]);
  const [tab, setTab] = useState<Tab>("low");
  const [list, setList] = useState<Record<string, number>>({});
  const [open, setOpen] = useState<MenuItem | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const load = useCallback(async () => {
    const [o, m, s] = await Promise.all([
      supabase.rpc("shop_overview", { p_restaurant: restaurant.id }),
      supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id),
      supabase.from("suppliers").select("id, name, phone").eq("restaurant_id", restaurant.id).order("name"),
    ]);
    if (o.error) return toast(errorText(o.error), "error");
    setOv(o.data as Ov);
    setItems((m.data ?? []) as MenuItem[]);
    setSups((s.data ?? []) as typeof sups);
  }, [supabase, restaurant.id, toast]);
  useEffect(() => {
    load();
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t) setTab(t as Tab);
  }, [load]);

  // ?item=… opens that product's stock history.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("item");
    const it = id ? items.find((i) => i.id === id) : null;
    if (it && !it.has_variants) setOpen(it);
  }, [items]);

  const expiring = useMemo(() => (ov?.expiring ?? []).filter((r) => (r.expiry ?? "") >= today), [ov, today]);
  const expired = useMemo(() => (ov?.expiring ?? []).filter((r) => (r.expiry ?? "") < today), [ov, today]);
  const tabs: { k: Tab; label: string; n: number; note: string }[] = [
    { k: "low", label: "Running low", n: ov?.low.length ?? 0, note: f.variants ? "2 or fewer of a size" : "Below your warning level" },
    ...(f.batches ? [{ k: "expiring" as Tab, label: "Expiring soon", n: expiring.length, note: `Within 30 days · ${money(expiring.reduce((a, r) => a + Number(r.worth ?? 0), 0))}` }] : []),
    ...(f.batches ? [{ k: "expired" as Tab, label: "Expired", n: expired.length, note: f.rx ? "Return to supplier" : "Take off the shelf" }] : []),
    { k: "none", label: "None left", n: ov?.none.length ?? 0, note: f.variants ? "Sizes sold out" : "Nothing left to sell" },
    { k: "idle", label: "Not selling", n: ov?.idle.length ?? 0, note: "No sale in 90 days" },
    ...(!f.batches ? [{ k: "fresh" as Tab, label: "New this week", n: ov?.fresh.length ?? 0, note: "From purchases" }] : []),
  ];
  const rows: Row[] = !ov ? [] : tab === "low" ? ov.low : tab === "none" ? ov.none : tab === "idle" ? ov.idle : tab === "fresh" ? ov.fresh : tab === "expiring" ? expiring : tab === "expired" ? expired : [];
  const byId = useMemo(() => Object.fromEntries(items.map((i) => [i.id, i])), [items]);
  const suggest = (r: Row) => Math.max(1, Math.ceil(Number(r.week_q || 0) * 2 - Math.max(0, Number(r.stock_qty))) || (f.variants ? 3 : 10));

  // The order list, grouped by the supplier each product last came from.
  const groups = useMemo(() => {
    const g = new Map<string, { sup: string; supId: string | null; lines: { id: string; name: string; qty: number; unit: string }[] }>();
    Object.entries(list).forEach(([id, qty]) => {
      const r = [...(ov?.low ?? []), ...(ov?.none ?? []), ...(ov?.expiring ?? []), ...(ov?.idle ?? []), ...(ov?.fresh ?? [])].find((x) => x.id === id);
      const it = byId[id];
      if (!it || qty <= 0) return;
      const k = r?.supplier_id ?? "none";
      const e = g.get(k) ?? { sup: r?.sup ?? "No supplier yet", supId: r?.supplier_id ?? null, lines: [] };
      e.lines.push({ id, name: it.name, qty, unit: it.unit });
      g.set(k, e);
    });
    return [...g.values()];
  }, [list, ov, byId]);
  const orderN = Object.values(list).filter((q) => q > 0).length;

  async function send(g: (typeof groups)[number]) {
    const sup = sups.find((s) => s.id === g.supId);
    if (!sup) return toast("Pick a supplier for these items first: buy them once in a purchase.", "info");
    try {
      await sendOrder(supabase, restaurant.id, restaurant.name, sup, g.lines.map((l) => ({ item_id: l.id, name: l.name, qty: l.qty, unit: l.unit })));
      setList((cur) => Object.fromEntries(Object.entries(cur).filter(([id]) => !g.lines.some((l) => l.id === id))));
      toast(`Order to ${sup.name} kept. When it comes: New purchase → From an order sent.`);
      load();
    } catch (e) {
      toast(errorText(e), "error");
    }
  }
  async function cancelOrder(id: string) {
    const { error } = await supabase.rpc("cancel_purchase_order", { p_id: id });
    if (error) return toast(errorText(error), "error");
    load();
  }

  const actionFor = (r: Row) => (tab === "expired" || (tab === "expiring" && f.rx) ? { t: "Return", href: `/purchases/new?supplier=${r.supplier_id ?? ""}` } : tab === "expiring" ? { t: "Discount", href: `/menu?item=${r.id}` } : tab === "idle" ? { t: "Discount", href: `/menu?item=${r.id}` } : null);

  return (
    <div className="pb-24 md:pb-8 max-w-[1240px] mx-auto px-4 md:px-8 pt-4 md:pt-6 flex flex-col gap-4">
      <header className="mc-rise flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display font-medium text-[32px] md:text-[40px] leading-none tracking-[-0.02em]">Stock</h1>
          <p className="mt-1.5 text-sm text-ink-2">{ov ? `${fmtQty(Number(ov.pieces))} pieces · ${money(ov.worth)} at cost` : "Loading…"}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/stock?classic=1" className={btnLight}><ClipboardCheck size={17} aria-hidden />Count stock (stock-take)</Link>
          {can("stock") && <Link href="/purchases/new" className={btnLight}><Truck size={17} aria-hidden />Add purchase</Link>}
        </div>
      </header>

      <Guide className="hidden md:flex" active={orderN ? 3 : tab === "order" ? 3 : 1} steps={[["See what needs you", "Low, sold out, expiring, not selling"], ["Add to the order list", "Tap + on what to buy again"], ["Send to suppliers", "One WhatsApp per supplier; turn it into a purchase when it comes"]]} />

      <div role="tablist" aria-label="Stock lists" className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        {tabs.slice(0, 4).map((t, i) => (
          <button key={t.k} role="tab" aria-selected={tab === t.k} onClick={() => setTab(t.k)} className={`mc-tap mc-rise text-left rounded-[20px] border p-3.5 ${tab === t.k ? "bg-sidebar text-[#F3ECE3] border-sidebar" : "bg-white border-line"}`} style={{ animationDelay: `${i * 0.04}s` }}>
            <span className={`block text-xs font-bold ${tab === t.k ? "text-[#CFC4B6]" : "text-muted"}`}>{t.label}</span>
            <b className="font-display text-[30px] leading-none">{t.n}</b>
            <span className={`block text-xs mt-1 ${tab === t.k ? "text-[#a89e92]" : "text-ink-2"}`}>{t.note}</span>
          </button>
        ))}
      </div>
      {tabs.length > 4 && (
        <div className="flex gap-2">
          {tabs.slice(4).map((t) => <button key={t.k} role="tab" aria-selected={tab === t.k} onClick={() => setTab(t.k)} className={`h-10 px-4 rounded-full text-sm font-bold border ${tab === t.k ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"}`}>{t.label} · {t.n}</button>)}
        </div>
      )}

      <div className="grid lg:grid-cols-[minmax(0,1fr)_380px] gap-4 items-start">
        <section aria-label={tabs.find((t) => t.k === tab)?.label} className={`${card} overflow-hidden`}>
          {!ov ? <p className="p-5 text-sm text-muted">Loading…</p> : rows.length === 0 ? <Empty title="Nothing here" sub="This list is empty. Good." /> : (
            <ul className="divide-y divide-line">
              {rows.map((r, i) => {
                const it = byId[r.id];
                const on = (list[r.id] ?? 0) > 0;
                const act = actionFor(r);
                const state = tab === "expiring" || tab === "expired" ? (tab === "expired" ? "Expired" : `Exp ${mmyy(r.expiry!)}`) : Number(r.stock_qty) <= 0 ? "None left" : `${fmtQty(Number(r.stock_qty))} ${it?.unit && it.unit !== "nos" ? it.unit : ""} left`;
                const sub = tab === "expiring" || tab === "expired"
                  ? `Batch ${r.batch_no} · ${fmtQty(Number(r.stock_qty))} ${r.unit}${r.worth ? ` · ${money(Number(r.worth))} at cost` : ""}`
                  : [r.sup, r.week_q ? `sells ${fmtQty(Number(r.week_q))} a week` : null].filter(Boolean).join(" · ") || "No sale this week";
                return (
                  <li key={(r.batch_id ?? "") + r.id} className="flex items-center gap-3 px-4 py-3 mc-rise" style={{ animationDelay: `${Math.min(i, 12) * 0.03}s` }}>
                    <button type="button" onClick={() => it && !it.has_variants && setOpen(it)} className="size-11 rounded-xl bg-sand grid place-items-center text-xs font-extrabold text-ink-2 shrink-0">{initials(r.name)}</button>
                    <span className="flex-1 min-w-0"><b className="block text-sm truncate">{r.name}</b><span className="block text-xs text-ink-2 truncate">{sub}</span></span>
                    <span className={`text-xs font-extrabold px-2.5 h-7 rounded-full grid place-items-center whitespace-nowrap ${tab === "expired" || Number(r.stock_qty) <= 0 ? "bg-[#FDECEC] text-[#B91C1C]" : tab === "expiring" || tab === "low" ? "bg-[#FEF3C7] text-[#8A5A00]" : "bg-track text-ink-2"}`}>{state}</span>
                    {act ? (
                      <Link href={act.href} className="h-9 px-3.5 rounded-full border border-line text-xs font-extrabold grid place-items-center">{act.t}</Link>
                    ) : (
                      <button type="button" aria-pressed={on} onClick={() => setList({ ...list, [r.id]: on ? 0 : suggest(r) })} className={`mc-tap h-9 px-3.5 rounded-full text-xs font-extrabold inline-flex items-center gap-1 ${on ? "bg-sidebar text-white" : "bg-bright text-on-bright"}`}>
                        {on ? <><X size={13} aria-hidden />In list</> : <><Plus size={13} aria-hidden />Order</>}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside aria-label="Order list" className="flex flex-col gap-3 lg:sticky lg:top-[calc(var(--topbar-h)+16px)]">
          <div className="rounded-[22px] bg-sidebar text-[#F3ECE3] p-5 flex flex-col gap-3">
            <span className="text-xs font-extrabold tracking-[.12em] text-[#a89e92]">ORDER LIST · {orderN} ITEMS</span>
            <p className="text-sm text-[#CFC4B6]">Grouped by supplier. Each opens WhatsApp with the list ready; you press send. When the goods come, turn the order into a purchase in one tap.</p>
            {groups.length === 0 && <p className="text-sm text-[#a89e92]">Tap Order on a product to add it here.</p>}
            {groups.map((g) => (
              <div key={g.sup} className="rounded-2xl bg-white/[.07] p-3.5 flex flex-col gap-2 mc-rise">
                <div className="flex justify-between text-sm"><b>{g.sup}</b><span className="text-[#a89e92]">{g.lines.length} item{g.lines.length === 1 ? "" : "s"}</span></div>
                <ul className="flex flex-col gap-1">
                  {g.lines.map((l) => (
                    <li key={l.id} className="flex items-center gap-2 text-sm">
                      <span className="flex-1 truncate">{l.name}</span>
                      <button type="button" aria-label={`One less ${l.name}`} onClick={() => setList({ ...list, [l.id]: Math.max(0, l.qty - 1) })} className="size-7 rounded-full bg-white/10 grid place-items-center"><Minus size={12} /></button>
                      <b className="w-8 text-center">{fmtQty(l.qty)}</b>
                      <button type="button" aria-label={`One more ${l.name}`} onClick={() => setList({ ...list, [l.id]: l.qty + 1 })} className="size-7 rounded-full bg-white/10 grid place-items-center"><Plus size={12} /></button>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => send(g)} disabled={!g.supId} className="mc-tap h-11 rounded-xl bg-[#25D366] text-[#0B3B1E] font-extrabold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50">
                  <MessageCircle size={16} aria-hidden />{g.supId ? `Send to ${g.sup.split(" ")[0]} on WhatsApp` : "Buy once to set a supplier"}
                </button>
              </div>
            ))}
          </div>
          {(ov?.orders.length ?? 0) > 0 && (
            <div className={`${card} p-4 flex flex-col gap-2`}>
              <b className="text-sm">Orders sent, waiting for goods</b>
              {ov!.orders.map((o) => (
                <div key={o.id} className="flex items-center gap-2 text-sm">
                  <span className="flex-1 min-w-0 truncate"><b>{o.sup}</b> · {o.items.length} items · {new Date(o.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
                  <Link href={`/purchases/new?order=${o.id}`} className="h-8 px-3 rounded-full bg-bright text-on-bright text-xs font-extrabold grid place-items-center">Goods came</Link>
                  <button type="button" aria-label={`Cancel order to ${o.sup}`} onClick={() => cancelOrder(o.id)} className="size-8 rounded-full hover:bg-sand grid place-items-center"><X size={14} /></button>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>

      {open && <ItemSheet item={open} editable={can("stock")} onClose={() => setOpen(null)} onChanged={async () => { await load(); }} />}
    </div>
  );
}
