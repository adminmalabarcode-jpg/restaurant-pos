"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Search, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money } from "@/lib/format";
import { fmtQty } from "@/lib/business";
import { kindFeatures } from "@/lib/shopKinds";
import type { MenuItem } from "@/lib/types";
import { useNotify } from "@/components/Notify";
import { Guide } from "@/components/Guide";
import { CameraScanner, beep } from "./CameraScanner";
import { DoneOverlay, btnBright, card, input, label } from "./ui";

type Bill = { id: string; bill_no: number; customer_id: string | null; customer_name: string | null; customer_phone: string | null; subtotal: number; discount: number; total: number; settled_at: string; pay: string };
type Line = { id: string; name: string; qty: number; left: number; unit_price: number; tax_rate: number; unit: string; serial: string | null; item: MenuItem | null; act: "keep" | "back" | "swap"; back: number; reason: string; swap: string };
type Extra = { item: MenuItem; qty: number };

const REASONS = ["Size too small", "Size too big", "Colour", "Damaged", "Changed mind"];
const days = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);

/** Shops: find the bill, take items back, swap a size, or give money back. Stock comes back too. */
export function ShopReturn() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const { restaurant, settings } = useStaff();
  const { toast } = useNotify();
  const f = kindFeatures(settings.shop_kind);
  const [find, setFind] = useState("");
  const [matches, setMatches] = useState<Bill[]>([]);
  const [bill, setBill] = useState<Bill | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [extra, setExtra] = useState<Extra[]>([]);
  const [q, setQ] = useState("");
  const [method, setMethod] = useState<"cash" | "upi" | "card" | "khata">("cash");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cam, setCam] = useState(false);
  const [done, setDone] = useState<{ title: string; sub: string; print: string | null } | null>(null);
  const reasons = f.rx ? ["Expired", "Damaged", "Wrong medicine", "Not needed"] : f.serials ? ["Faulty", "Damaged", "Changed mind"] : REASONS;

  useEffect(() => {
    supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id).then(({ data }) => setItems((data ?? []) as MenuItem[]));
  }, [supabase, restaurant.id]);

  const open = useCallback(async (o: Omit<Bill, "pay">) => {
    setMatches([]);
    setError("");
    const [{ data: its }, { data: pays }] = await Promise.all([
      supabase.from("order_items").select("id, name, unit, qty, unit_price, tax_rate, serial, menu_item:menu_items(*)").eq("order_id", o.id),
      supabase.from("payments").select("method").eq("order_id", o.id),
    ]);
    const ids = ((its ?? []) as { id: string }[]).map((i) => i.id);
    const { data: prev } = ids.length ? await supabase.from("return_items").select("order_item_id, qty").in("order_item_id", ids) : { data: [] };
    const back: Record<string, number> = {};
    ((prev ?? []) as { order_item_id: string; qty: number }[]).forEach((p) => (back[p.order_item_id] = (back[p.order_item_id] ?? 0) + Number(p.qty)));
    const payNames = Array.from(new Set(((pays ?? []) as { method: string }[]).map((p) => (p.method === "upi" ? "UPI" : p.method === "credit" ? "credit" : p.method))));
    setBill({ ...o, subtotal: Number(o.subtotal), discount: Number(o.discount), total: Number(o.total), pay: payNames.join(" + ") });
    setMethod(payNames.includes("UPI") ? "upi" : "cash");
    setLines(((its ?? []) as { id: string; name: string; unit: string; qty: number; unit_price: number; tax_rate: number; serial: string | null; menu_item: MenuItem | null }[]).map((i) => ({
      id: i.id, name: i.name, unit: i.unit, qty: Number(i.qty), left: Math.max(0, Number(i.qty) - (back[i.id] ?? 0)), unit_price: Number(i.unit_price), tax_rate: Number(i.tax_rate),
      serial: i.serial, item: i.menu_item, act: "keep", back: 0, reason: "", swap: "",
    })));
    setExtra([]);
  }, [supabase]);

  async function search(v = find) {
    const t = v.trim().replace(/^#/, "");
    if (!t) return;
    setError("");
    const cols = "id, bill_no, customer_id, customer_name, customer_phone, subtotal, discount, total, settled_at";
    const digits = t.replace(/\D/g, "");
    let list: Omit<Bill, "pay">[] = [];
    if (digits.length >= 6) {
      const { data } = await supabase.from("orders").select(cols).eq("restaurant_id", restaurant.id).eq("status", "settled").ilike("customer_phone", `%${digits.slice(-10)}%`).order("settled_at", { ascending: false }).limit(10);
      list = (data ?? []) as Omit<Bill, "pay">[];
    } else if (digits) {
      const { data } = await supabase.from("orders").select(cols).eq("restaurant_id", restaurant.id).eq("bill_no", Number(digits)).eq("status", "settled").maybeSingle();
      if (data) list = [data as Omit<Bill, "pay">];
    }
    if (!list.length) return setError(digits.length >= 6 ? "No paid bills for that phone number." : `Bill #${t} not found, or not paid yet.`);
    if (list.length === 1) open(list[0]!);
    else setMatches(list.map((x) => ({ ...x, pay: "" })));
  }

  // ?bill=… from the bill list.
  useEffect(() => {
    const b = new URLSearchParams(window.location.search).get("bill");
    if (b) {
      setFind(b);
      search(b);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (id: string, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...p } : l)));
  const scale = bill && bill.subtotal > 0 ? Math.max(bill.subtotal - bill.discount, 0) / bill.subtotal : 1;
  const backLines = lines.filter((l) => l.act !== "keep" && l.back > 0);
  const returned = backLines.reduce((s, l) => {
    const a = Math.round(l.unit_price * l.back * scale * 100) / 100;
    return s + a + Math.round(a * l.tax_rate) / 100;
  }, 0);
  const swaps = lines.filter((l) => l.act === "swap" && l.swap && l.back > 0).map((l) => ({ item: items.find((i) => i.id === l.swap)!, qty: l.back })).filter((x) => x.item);
  const newItems: Extra[] = [...swaps, ...extra];
  const newTotal = newItems.reduce((a, x) => a + Number(x.item.price) * x.qty, 0);
  const diff = Math.round((newTotal - returned) * 100) / 100;
  const age = bill ? days(bill.settled_at) : 0;
  const found = q.trim() ? items.filter((i) => !i.has_variants && i.is_available && !i.serial_tracked && (i.name.toLowerCase().includes(q.trim().toLowerCase()) || i.barcode === q.trim())).slice(0, 6) : [];

  function siblings(l: Line) {
    const pid = l.item?.parent_id;
    if (!pid) return [];
    return items.filter((i) => i.parent_id === pid && i.is_available && i.id !== l.item!.id);
  }

  async function save() {
    if (!bill) return;
    if (!backLines.length) return setError("Choose what is coming back.");
    if (backLines.some((l) => !l.reason)) return setError("Pick a reason for each item coming back.");
    if (lines.some((l) => l.act === "swap" && l.back > 0 && !l.swap)) return setError("Pick what the customer takes instead.");
    setBusy(true);
    setError("");
    const back = backLines.map((l) => ({ order_item_id: l.id, qty: l.back }));
    const reason = Array.from(new Set(backLines.map((l) => l.reason))).join(", ");
    if (newItems.length) {
      const { data, error } = await supabase.rpc("exchange_items", {
        p_order: bill.id, p_back: back, p_new: newItems.map((x) => ({ menu_item_id: x.item.id, qty: x.qty })), p_reason: reason,
        p_pay: diff > 0 ? [{ method: method === "khata" ? "cash" : method }] : [], p_give_back: diff < 0 ? method : null,
      });
      setBusy(false);
      if (error) return setError(errorText(error));
      const r = data as { return_no: number; new_order_id: string; new_bill_no: number; took: number; gave_back: number };
      setDone({
        title: "Exchange done",
        sub: `Credit note CN-${r.return_no} · new bill #${r.new_bill_no}${Number(r.took) > 0 ? ` · took ${money(Number(r.took))}` : ""}${Number(r.gave_back) > 0 ? ` · gave back ${money(Number(r.gave_back))}` : ""}. Stock is updated.`,
        print: `/print/bill/${r.new_order_id}`,
      });
    } else {
      const { data, error } = await supabase.rpc("create_return", { p_order: bill.id, p_items: back, p_reason: reason, p_refund: method });
      setBusy(false);
      if (error) return setError(errorText(error));
      const r = data as { return_id: string; return_no: number; total: number };
      setDone({ title: "Return done", sub: `Credit note CN-${r.return_no} for ${money(Number(r.total))}${method === "khata" ? " kept on the customer’s account" : ` given back by ${method === "upi" ? "UPI" : method}`}. Items are back in stock.`, print: `/print/credit-note/${r.return_id}` });
    }
  }

  return (
    <div className="pb-24 md:pb-8 max-w-[1100px] mx-auto px-4 md:px-8 pt-4 md:pt-6 flex flex-col gap-4">
      <header className="mc-rise">
        <h1 className="font-display font-medium text-[32px] md:text-[40px] leading-none tracking-[-0.02em]">Returns &amp; exchange</h1>
        <p className="mt-1.5 text-sm text-ink-2">Scan the bill or type the customer’s phone. Returned items go back into stock. <a href="/returns?classic=1" className="font-bold text-brand">Past returns</a></p>
      </header>
      <Guide className="hidden md:flex" active={!bill ? 1 : backLines.length ? 3 : 2} steps={[["Find the bill", "Bill number, QR on the bill, or phone"], ["Choose items", "Return, or swap for another size"], ["Settle up", "Same price: nothing to pay. Else take or give back"]]} />

      <form onSubmit={(e) => { e.preventDefault(); search(); }} className="flex gap-2">
        <label className="flex-1 flex items-center gap-2 bg-white border border-line rounded-full px-4 h-12">
          <span aria-hidden className="text-muted font-bold">#</span><span className="sr-only">Bill number or phone</span>
          <input value={find} onChange={(e) => setFind(e.target.value)} inputMode="numeric" placeholder="Bill number or customer phone" className="flex-1 min-w-0 outline-none bg-transparent !shadow-none" />
          <button type="button" aria-label="Scan the bill with the camera" onClick={() => setCam(true)} className="size-9 -mr-2 rounded-full bg-sidebar text-[#FDBA74] grid place-items-center"><Camera size={16} /></button>
        </label>
        <button className="h-12 px-5 rounded-full bg-sidebar text-white font-bold inline-flex items-center gap-2"><Search size={16} aria-hidden />Find</button>
      </form>
      {error && !bill && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      {matches.length > 0 && (
        <ul className={`${card} p-1.5`}>
          {matches.map((m) => <li key={m.id}><button type="button" onClick={() => open(m)} className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-sand text-sm flex justify-between"><b>Bill #{m.bill_no} · {new Date(m.settled_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</b><span>{money(m.total)}</span></button></li>)}
        </ul>
      )}

      {bill && (
        <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
          <section className={`${card} p-4 flex flex-col gap-3 mc-rise`}>
            <div className="flex flex-wrap items-start gap-2 justify-between">
              <div>
                <h2 className="font-extrabold text-[17px]">Bill #{bill.bill_no} · {new Date(bill.settled_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</h2>
                <p className="text-sm text-ink-2">{[bill.customer_name, bill.customer_phone, money(bill.total), bill.pay ? `paid by ${bill.pay}` : null].filter(Boolean).join(" · ")}</p>
              </div>
              <span className={`text-xs font-extrabold px-3 h-7 rounded-full grid place-items-center ${age <= 7 ? "bg-[#DCFCE7] text-[#15803D]" : "bg-[#FEF3C7] text-[#8A5A00]"}`}>{age <= 7 ? "Within 7-day exchange" : `${age} days ago`}</span>
            </div>
            <ul className="flex flex-col gap-2.5">
              {lines.map((l) => {
                const sib = siblings(l);
                const variant = [l.item?.var_size, l.item?.var_colour].filter(Boolean).join(" · ");
                const base = l.item?.parent_id ? l.name.split(" · ")[0] : l.name;
                const target = items.find((i) => i.id === l.swap);
                return (
                  <li key={l.id} className={`rounded-2xl border p-3 flex flex-col gap-2.5 ${l.act !== "keep" ? "border-[#FDBA74] bg-[#FFFBF6]" : "border-line"}`}>
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <b className="text-[15px]">{base}</b>{variant && <span className="text-ink-2"> · {variant}</span>}
                        <span className="block text-xs text-ink-2">{money(l.unit_price)} · {fmtQty(l.qty)} {l.qty === 1 ? "piece" : "pieces"}{l.serial ? ` · IMEI ${l.serial}` : ""}{l.left < l.qty ? ` · ${fmtQty(l.qty - l.left)} already returned` : ""}</span>
                      </div>
                      {l.left <= 0 ? <span className="text-xs font-bold text-muted">Returned</span> : (
                        <div role="radiogroup" aria-label={`${l.name}: keep, return or swap`} className="flex bg-sand rounded-full p-0.5">
                          {([["keep", "Keep"], ["back", "Return"], ...(sib.length ? [["swap", "Swap"]] : [])] as [Line["act"], string][]).map(([k, t]) => (
                            <button key={k} type="button" role="radio" aria-checked={l.act === k} onClick={() => set(l.id, { act: k, back: k === "keep" ? 0 : l.back || Math.min(1, l.left) || l.left })} className={`h-8 px-3 rounded-full text-xs font-extrabold ${l.act === k ? "bg-sidebar text-white" : "text-ink-2"}`}>{t}</button>
                          ))}
                        </div>
                      )}
                    </div>
                    {l.act !== "keep" && (
                      <>
                        {l.left > 1 && (
                          <label className="flex items-center gap-2 text-sm">How many coming back
                            <input inputMode="decimal" value={l.back} onChange={(e) => set(l.id, { back: Math.min(l.left, Math.max(0, Number(e.target.value.replace(/[^\d.]/g, "")) || 0)) })} className="w-20 h-9 rounded-lg border border-line text-center font-bold" />
                            <span className="text-ink-2">of {fmtQty(l.left)}</span>
                          </label>
                        )}
                        <div>
                          <span className={label}>Reason</span>
                          <div className="flex flex-wrap gap-1.5 mt-1">
                            {reasons.map((r) => <button key={r} type="button" aria-pressed={l.reason === r} onClick={() => set(l.id, { reason: r })} className={`h-9 px-3 rounded-full text-xs font-bold border ${l.reason === r ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"}`}>{r}</button>)}
                          </div>
                        </div>
                        {l.act === "swap" && (
                          <div>
                            <span className={label}>Swap for</span>
                            <div className="flex flex-wrap gap-1.5 mt-1">
                              {sib.map((s) => {
                                const out = s.track_stock && Number(s.stock_qty) <= 0;
                                return (
                                  <button key={s.id} type="button" disabled={out} aria-pressed={l.swap === s.id} onClick={() => set(l.id, { swap: s.id })} className={`mc-tap h-10 px-3 rounded-xl text-xs font-extrabold border-2 inline-flex items-center gap-1.5 disabled:opacity-40 disabled:line-through ${l.swap === s.id ? "border-bright bg-[#FFF4E8]" : "border-line bg-white"}`}>
                                    {s.colour_hex && <span className="size-3 rounded-full border border-black/10" style={{ background: s.colour_hex }} />}
                                    {[s.var_size, s.var_colour].filter(Boolean).join(" · ")}
                                  </button>
                                );
                              })}
                            </div>
                            {target && <p className="text-xs text-ink-2 mt-1.5">{[target.var_colour, target.var_size].filter(Boolean).join(" · ")} · {target.track_stock ? `${fmtQty(Number(target.stock_qty))} in stock` : "in stock"} · {Number(target.price) === l.unit_price ? "same price" : `${money(target.price)} (${Number(target.price) > l.unit_price ? "+" : "−"}${money(Math.abs(Number(target.price) - l.unit_price))})`}</p>}
                          </div>
                        )}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="relative">
              <span className={label}>Customer takes something else (optional)</span>
              <input aria-label="Find a product to give instead" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Scan or type a product" className={`${input} mt-1`} />
              {found.length > 0 && (
                <ul className={`${card} absolute z-10 left-0 right-0 mt-1 p-1.5 shadow-lg`}>
                  {found.map((i) => <li key={i.id}><button type="button" onClick={() => { setExtra([...extra, { item: i, qty: 1 }]); setQ(""); }} className="w-full text-left px-3 py-2 rounded-xl hover:bg-sand text-sm flex justify-between"><b>{i.name}</b><span>{money(i.price)}</span></button></li>)}
                </ul>
              )}
              {extra.length > 0 && (
                <ul className="mt-2 flex flex-col gap-1">
                  {extra.map((x, i) => <li key={i} className="flex items-center gap-2 text-sm rounded-xl bg-sand px-3 h-10"><span className="flex-1 truncate">{x.item.name}</span><b>{money(x.item.price)}</b><button type="button" aria-label={`Remove ${x.item.name}`} onClick={() => setExtra(extra.filter((_, j) => j !== i))} className="size-7 grid place-items-center"><X size={14} /></button></li>)}
                </ul>
              )}
            </div>
          </section>

          <aside className={`${card} p-4 flex flex-col gap-3 lg:sticky lg:top-[calc(var(--topbar-h)+16px)] mc-rise`}>
            <dl className="flex flex-col gap-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-ink-2">Returned</dt><dd className="font-bold">{money(returned)}</dd></div>
              {newItems.length > 0 && <div className="flex justify-between"><dt className="text-ink-2">New item{newItems.length > 1 ? "s" : ""}</dt><dd className="font-bold">{money(newTotal)}</dd></div>}
              <div className="flex justify-between border-t border-line pt-2"><dt className="font-extrabold">{newItems.length ? (diff > 0 ? "Customer pays" : diff < 0 ? "Give back" : "Difference") : "Give back"}</dt><dd className="font-display text-[24px] leading-none">{money(newItems.length ? Math.abs(diff) : returned)}</dd></div>
            </dl>
            {newItems.length > 0 && diff !== 0 && <p className="text-xs text-ink-2">About: the exact amount is worked out with tax when you press the button.</p>}
            {(!newItems.length || diff !== 0) && (
              <>
                <p className="text-xs text-ink-2">{newItems.length && diff > 0 ? "How the customer pays the difference:" : "If the customer returns without a swap: give money back by cash or UPI, or a credit note they use next time."}</p>
                <div role="radiogroup" aria-label="Money" className="grid grid-cols-3 gap-1.5">
                  {((newItems.length && diff > 0 ? [["cash", "Cash"], ["upi", "UPI"], ["card", "Card"]] : [["cash", "Cash"], ["upi", "UPI"], ...(bill.customer_id ? [["khata", "Credit note"]] : [])]) as [typeof method, string][]).map(([k, t]) => (
                    <button key={k} type="button" role="radio" aria-checked={method === k} onClick={() => setMethod(k)} className={`h-11 rounded-xl text-sm font-bold border ${method === k ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"}`}>{t}</button>
                  ))}
                </div>
              </>
            )}
            {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
            <button type="button" disabled={busy || !backLines.length} onClick={save} className={`${btnBright} !h-14`}>{busy ? "Saving…" : newItems.length ? "Exchange and print slip" : "Return and print credit note"}</button>
          </aside>
        </div>
      )}

      {cam && (
        <div role="dialog" aria-modal="true" aria-label="Scan the bill" className="fixed inset-0 z-50 bg-black/60 flex items-end md:items-center justify-center">
          <div className="w-full md:max-w-[480px]">
            <CameraScanner hint="Scan the QR or barcode on the bill, or a product tag." onClose={() => setCam(false)} onCode={(c) => {
              const m = c.match(/(?:bill|#)\D*(\d{1,8})/i) ?? c.match(/^(\d{1,8})$/);
              if (m) { beep(true); setCam(false); setFind(m[1]!); search(m[1]!); }
            }} />
          </div>
        </div>
      )}
      {done && (
        <DoneOverlay title={done.title} sub={done.sub} onClose={() => router.replace("/returns")}>
          {done.print && <button type="button" onClick={() => window.open(done.print!, "_blank")} className="h-12 rounded-2xl bg-bright text-on-bright font-extrabold">Print slip</button>}
          <button type="button" onClick={() => { setDone(null); setBill(null); setLines([]); setFind(""); }} className="h-12 rounded-2xl bg-white/10 font-bold">Next return</button>
        </DoneOverlay>
      )}
    </div>
  );
}
