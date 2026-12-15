"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Keyboard, Plus } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { money } from "@/lib/format";
import { fmtQty } from "@/lib/business";
import { parseScaleCode } from "@/lib/ean";
import type { MenuItem } from "@/lib/types";
import { CameraScanner, beep } from "@/components/shop/CameraScanner";

type Mode = 0 | 1 | 2;
type Hit = { code: string; item: MenuItem; qty: number; serial?: string };
const MODES = ["Sell", "Check stock", "Receive"];
const HINTS = ["Each scan adds to the bill · beeps when found", "Scan to see stock, price and sales", "Scan what came in; stock goes up when you save"];
const initials = (t: string) => t.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

/** Phone camera as a scanner: sell, check stock, or receive goods. */
export default function ScanPage() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const { restaurant } = useStaff();
  const [items, setItems] = useState<MenuItem[]>([]);
  const [mode, setMode] = useState<Mode>(0);
  const [hits, setHits] = useState<Hit[]>([]);
  const [unknown, setUnknown] = useState<string | null>(null);
  const [flash, setFlash] = useState(0);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const [warn, setWarn] = useState("");
  const [sold, setSold] = useState<Record<string, number>>({});
  const itemsRef = useRef<MenuItem[]>([]);

  useEffect(() => {
    supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id).then(({ data }) => {
      itemsRef.current = (data ?? []) as MenuItem[];
      setItems(itemsRef.current);
    });
  }, [supabase, restaurant.id]);

  async function weekSold(id: string) {
    if (sold[id] !== undefined) return;
    const since = new Date(Date.now() - 7 * 864e5).toISOString();
    const { data } = await supabase.from("order_items").select("qty, orders!inner(status, settled_at)").eq("menu_item_id", id).eq("orders.status", "settled").gte("orders.settled_at", since);
    setSold((s) => ({ ...s, [id]: ((data ?? []) as { qty: number }[]).reduce((a, x) => a + Number(x.qty), 0) }));
  }

  async function onCode(raw: string) {
    const code = raw.trim();
    const list = itemsRef.current;
    let item = list.find((i) => i.barcode === code && i.is_available) ?? null;
    let qty = 1;
    let serial: string | undefined;
    if (!item) {
      const sc = parseScaleCode(code);
      const it = sc ? list.find((i) => i.short_code === sc.plu) : null;
      if (it && sc) {
        item = it;
        qty = it.allow_decimal ? sc.value / 1000 : 1;
      }
    }
    if (!item && /^[A-Za-z0-9/-]{4,40}$/.test(code)) {
      const { data } = await supabase.from("item_serials").select("item_id, serial, status").eq("restaurant_id", restaurant.id).eq("serial", code.toUpperCase()).maybeSingle();
      const row = data as { item_id: string; serial: string; status: string } | null;
      if (row) {
        item = list.find((i) => i.id === row.item_id) ?? null;
        serial = row.serial;
        if (mode === 0 && row.status !== "in_stock") {
          beep(false);
          setUnknown(null);
          setWarn(`IMEI ${row.serial} is already sold.`);
          return;
        }
      }
    }
    if (!item) {
      beep(false);
      setUnknown(code);
      return;
    }
    beep(true);
    setFlash(Date.now());
    setUnknown(null);
    setWarn("");
    if (mode === 1) weekSold(item.id);
    setHits((h) => {
      const same = !serial && h.find((x) => x.item.id === item!.id && !x.serial);
      if (same) return h.map((x) => (x === same ? { ...x, qty: Math.round((x.qty + qty) * 1000) / 1000 } : x));
      if (serial && h.some((x) => x.serial === serial)) return h;
      return [...h, { code, item: item!, qty, serial }];
    });
  }

  const parentOf = (i: MenuItem) => (i.parent_id ? items.find((p) => p.id === i.parent_id) : null);
  const nameOf = (i: MenuItem) => parentOf(i)?.name ?? i.name;
  const detailOf = (h: Hit) => [h.item.var_size, h.item.var_colour, h.serial ? `IMEI ${h.serial}` : h.code].filter(Boolean).join(" · ");
  const total = hits.reduce((a, h) => a + Number(h.item.price) * h.qty, 0);
  const count = hits.reduce((a, h) => a + (h.item.allow_decimal ? 1 : h.qty), 0);
  const shown = useMemo(() => [...hits].reverse(), [hits]);

  function finish() {
    if (!hits.length) return;
    const codes = hits.flatMap((h) => (h.item.allow_decimal ? [h.code] : Array.from({ length: Math.round(h.qty) }, () => h.serial ?? h.code)));
    if (mode === 0) router.push(`/pos?scan=${encodeURIComponent(codes.join(","))}`);
    else if (mode === 2) router.push(`/purchases/new?scan=${encodeURIComponent(codes.join(","))}`);
    else setHits([]);
  }

  return (
    <div className="-mt-[env(safe-area-inset-top)] md:mt-0 min-h-[calc(100dvh-90px)] bg-sand flex flex-col md:max-w-[560px] md:mx-auto md:pt-6">
      <CameraScanner hint={HINTS[mode]!} flashOk={flash} onCode={onCode} onType={() => setTyping(true)} />
      <div role="tablist" aria-label="What scanning does" className="mx-4 -mt-9 relative z-10 grid grid-cols-3 gap-1 p-1 rounded-full bg-sidebar">
        {MODES.map((m, i) => (
          <button key={m} role="tab" aria-selected={mode === i} onClick={() => { setMode(i as Mode); setHits([]); setUnknown(null); }} className={`h-10 rounded-full text-sm font-extrabold ${mode === i ? "bg-bright text-[#1A0D04]" : "text-[#F3ECE3]"}`}>{m}</button>
        ))}
      </div>

      <div className="flex-1 px-4 pt-4 pb-52 flex flex-col gap-2">
        {typing && (
          <form onSubmit={(e) => { e.preventDefault(); if (typed.trim()) onCode(typed); setTyped(""); setTyping(false); }} className="flex gap-2 mc-rise">
            <input autoFocus aria-label="Type the code" value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="numeric" placeholder="Type the barcode or IMEI" className="flex-1 h-12 rounded-2xl border border-line px-4 font-mono" />
            <button className="h-12 px-4 rounded-2xl bg-sidebar text-white font-bold"><Keyboard size={16} aria-hidden /></button>
          </form>
        )}
        {warn && <p role="alert" className="rounded-2xl bg-[#FDECEC] text-[#B91C1C] text-sm font-bold p-3">{warn}</p>}
        {unknown && (
          <div role="alert" className="rounded-2xl bg-[#FFF4E8] border border-[#FED7AA] p-3.5 flex items-center gap-3 mc-rise">
            <span className="flex-1 min-w-0"><b className="block text-sm font-mono">{unknown} isn’t in your list</b><span className="text-xs text-ink-2">{unknown.startsWith("200") ? "A code from another shop, or a deleted product." : "A company barcode. Add it as a product once; next time it’s found."}</span></span>
            <button type="button" onClick={() => router.push(`/menu?new=${encodeURIComponent(unknown)}`)} className="h-10 px-4 rounded-full bg-bright text-on-bright font-extrabold text-sm inline-flex items-center gap-1"><Plus size={15} aria-hidden />Add</button>
          </div>
        )}
        {shown.length === 0 && !unknown && <p className="text-sm text-ink-2 text-center py-6">Try it: scan the next tag.</p>}
        <ul className="flex flex-col gap-2">
          {shown.map((h) => {
            const st = Number(h.item.stock_qty);
            const right = mode === 0 ? money(Number(h.item.price) * h.qty) : mode === 1 ? (h.item.track_stock ? `${fmtQty(st)} in stock` : "Not counted") : `+${fmtQty(h.qty)}`;
            const sub = mode === 0 ? (h.qty > 1 && !h.item.allow_decimal ? `Scanned ${h.qty} times` : "Added") : mode === 1 ? (sold[h.item.id] === undefined ? "…" : `Sold ${fmtQty(sold[h.item.id]!)} this week · ${money(h.item.price)}`) : "Received";
            return (
              <li key={h.code + (h.serial ?? "")} className="bg-white rounded-2xl border border-line p-3 flex items-center gap-3 mc-rise">
                <span className="size-11 rounded-xl bg-sand grid place-items-center text-xs font-extrabold text-ink-2">{initials(nameOf(h.item))}</span>
                <span className="flex-1 min-w-0"><b className="block text-sm truncate">{nameOf(h.item)}{h.qty > 1 && !h.item.allow_decimal ? ` ×${h.qty}` : h.item.allow_decimal ? ` · ${fmtQty(h.qty)} ${h.item.unit}` : ""}</b><span className="block text-xs text-ink-2 truncate">{detailOf(h)}</span></span>
                <span className="text-right"><b className="block text-sm">{right}</b><span className={`block text-xs ${mode === 1 ? "text-muted" : "text-[#15803D] font-bold"}`}>{sub}</span></span>
              </li>
            );
          })}
        </ul>
      </div>

      {hits.length > 0 && (
        <button type="button" onClick={finish} className={`fixed left-3 right-3 md:left-1/2 md:-translate-x-1/2 md:w-[520px] bottom-[calc(132px+env(safe-area-inset-bottom))] md:bottom-6 z-30 h-[60px] rounded-2xl px-5 flex items-center justify-between font-extrabold text-white mc-rise ${mode === 0 ? "bg-[#C2410C]" : "bg-sidebar"}`}>
          <span>{mode === 0 ? `${count} item${count === 1 ? "" : "s"}` : mode === 1 ? `Checked ${hits.length}` : `Received ${fmtQty(count)}`}</span>
          <span>{mode === 0 ? `Pay ${money(total)}` : mode === 1 ? "Done" : "Next: purchase"}</span>
        </button>
      )}
    </div>
  );
}
