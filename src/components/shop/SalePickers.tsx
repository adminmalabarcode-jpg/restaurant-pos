"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Minus, Plus, Search } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { money } from "@/lib/format";
import { fmtQty, priceAt } from "@/lib/business";
import type { MenuItem } from "@/lib/types";
import { Sheet } from "@/components/Sheet";

export type PickedLine = { item: MenuItem; qty: number; serial?: string | null; batchId?: string | null; detail?: string };

type Batch = { id: string; batch_no: string; expiry: string; qty: number; mrp: number | null };
type Serial = { id: string; serial: string; received_at: string };

const mmyy = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-IN", { month: "short", year: "2-digit" });

/** What a product needs before it goes on the bill. */
export function needsPicker(item: MenuItem) {
  if (item.has_variants) return "variant";
  if (item.serial_tracked) return "serial";
  if (item.batch_tracked) return "batch";
  if (item.allow_decimal) return "weight";
  return null;
}

/**
 * One sheet for every kind of shop: pick size and colour, an IMEI, a batch, or type the weight.
 * Calls onAdd with the lines to put on the bill.
 */
export function ShopPicker({ item, all, level, onAdd, onClose, presetSerial }: {
  item: MenuItem; all: MenuItem[]; level: string; presetSerial?: string | null;
  onAdd: (lines: PickedLine[]) => void; onClose: () => void;
}) {
  const kind = needsPicker(item);
  return (
    <Sheet title={item.name} onClose={onClose}>
      {kind === "variant" && <VariantPick item={item} all={all} level={level} onAdd={onAdd} />}
      {kind === "serial" && <SerialPick item={item} level={level} onAdd={onAdd} preset={presetSerial} />}
      {kind === "batch" && <BatchPick item={item} level={level} onAdd={onAdd} />}
      {kind === "weight" && <WeightPick item={item} level={level} onAdd={onAdd} />}
    </Sheet>
  );
}

function AddBar({ n, total, onAdd, disabled, what = "item" }: { n: number; total: number; onAdd: () => void; disabled?: boolean; what?: string }) {
  return (
    <button type="button" disabled={disabled || n <= 0} onClick={onAdd} className="mc-tap mc-cta sticky bottom-0 min-h-14 rounded-2xl bg-bright text-on-bright font-extrabold text-[15px] flex items-center justify-between px-5 disabled:opacity-50 disabled:animate-none">
      <span>{n > 0 ? `Add ${fmtQty(n)} ${what}${n === 1 ? "" : "s"} to the bill` : `Pick ${what === "item" ? "something" : `a ${what}`}`}</span>
      <span>{money(total)}</span>
    </button>
  );
}

function VariantPick({ item, all, level, onAdd }: { item: MenuItem; all: MenuItem[]; level: string; onAdd: (l: PickedLine[]) => void }) {
  const kids = useMemo(() => all.filter((c) => c.parent_id === item.id && c.is_available), [all, item.id]);
  const sizes = useMemo(() => Array.from(new Set(kids.map((k) => k.var_size ?? ""))), [kids]);
  const colours = useMemo(() => Array.from(new Set(kids.map((k) => k.var_colour ?? ""))), [kids]);
  const [pick, setPick] = useState<Record<string, number>>({});
  const cell = (s: string, c: string) => kids.find((k) => (k.var_size ?? "") === s && (k.var_colour ?? "") === c);
  const n = Object.values(pick).reduce((a, b) => a + b, 0);
  const total = Object.entries(pick).reduce((a, [id, q]) => a + q * priceAt(kids.find((k) => k.id === id)!, level), 0);
  if (kids.length === 0) return <p className="text-sm text-ink-2">No sizes or colours are on sale for this product. Add them in Products.</p>;
  return (
    <>
      <p className="text-sm text-ink-2">Tap a box to add one. The number is what is in stock.</p>
      <div className="overflow-x-auto -mx-1 px-1">
        <table className="border-separate border-spacing-1.5 text-sm">
          <thead>
            <tr>
              <th className="sr-only">Colour</th>
              {sizes.map((s) => <th key={s} scope="col" className="text-xs font-extrabold text-muted px-1">{s || "—"}</th>)}
            </tr>
          </thead>
          <tbody>
            {colours.map((c) => (
              <tr key={c}>
                <th scope="row" className="text-left pr-2 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5 text-[13px] font-bold">
                    <span className="size-3.5 rounded-full border border-black/10" style={{ background: kids.find((k) => k.var_colour === c)?.colour_hex ?? "#ddd" }} />{c || "—"}
                  </span>
                </th>
                {sizes.map((s) => {
                  const k = cell(s, c);
                  if (!k) return <td key={s} className="size-14 rounded-xl bg-track/50" />;
                  const stock = Number(k.stock_qty ?? 0);
                  const out = k.track_stock && stock <= 0;
                  const q = pick[k.id] ?? 0;
                  const low = k.track_stock && stock > 0 && stock <= 2;
                  return (
                    <td key={s} className="p-0">
                      <button
                        type="button"
                        disabled={out || (k.track_stock && q >= stock)}
                        aria-label={`${s} ${c}, ${k.track_stock ? `${stock} in stock` : "in stock"}${q ? `, ${q} picked` : ""}`}
                        onClick={() => setPick({ ...pick, [k.id]: q + 1 })}
                        className={`mc-tap relative size-14 rounded-xl border-2 flex flex-col items-center justify-center text-xs font-extrabold transition-colors ${q ? "bg-sidebar text-white border-sidebar" : out ? "bg-track text-muted border-transparent line-through" : low ? "bg-[#FFF4E8] border-[#FED7AA] text-[#C2410C]" : "bg-white border-line"}`}
                      >
                        {k.track_stock ? stock : "✓"}
                        {q > 0 && <span className="absolute -top-2 -right-2 size-6 rounded-full bg-bright text-on-bright grid place-items-center text-[11px] mc-pop">{q}</span>}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {n > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {Object.entries(pick).filter(([, q]) => q > 0).map(([id, q]) => {
            const k = kids.find((x) => x.id === id)!;
            return (
              <li key={id} className="flex items-center gap-1 bg-sand rounded-full pl-3 pr-1 h-9 text-xs font-bold">
                {[k.var_size, k.var_colour].filter(Boolean).join(" · ")} × {q}
                <button type="button" aria-label={`One less ${k.var_size} ${k.var_colour}`} onClick={() => setPick({ ...pick, [id]: q - 1 })} className="size-7 rounded-full bg-white grid place-items-center"><Minus size={13} /></button>
              </li>
            );
          })}
        </ul>
      )}
      <AddBar n={n} total={total} onAdd={() => onAdd(Object.entries(pick).filter(([, q]) => q > 0).map(([id, q]) => {
        const k = kids.find((x) => x.id === id)!;
        return { item: k, qty: q, detail: [k.var_size, k.var_colour].filter(Boolean).join(" · ") };
      }))} />
    </>
  );
}

function SerialPick({ item, level, onAdd, preset }: { item: MenuItem; level: string; onAdd: (l: PickedLine[]) => void; preset?: string | null }) {
  const supabase = supabaseBrowser();
  const [list, setList] = useState<Serial[] | null>(null);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string[]>(preset ? [preset] : []);
  useEffect(() => {
    supabase.from("item_serials").select("id, serial, received_at").eq("item_id", item.id).eq("status", "in_stock").order("received_at").then(({ data }) => setList((data ?? []) as Serial[]));
  }, [supabase, item.id]);
  const shown = (list ?? []).filter((s) => !q || s.serial.toLowerCase().includes(q.trim().toLowerCase()));
  const price = priceAt(item, level);
  const warranty = item.warranty_months ? ` · ${item.warranty_months}-month warranty` : "";
  return (
    <>
      <p className="text-sm text-ink-2">Pick the {item.name.length > 0 ? "IMEI / serial number" : "number"} on the box you are giving. Scan it or type the last digits.</p>
      <label className="flex items-center gap-2 border border-line rounded-2xl px-3 h-12">
        <Search size={16} className="text-muted" aria-hidden />
        <span className="sr-only">Find IMEI or serial</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} inputMode="numeric" placeholder="Last 4 digits" className="flex-1 outline-none !shadow-none bg-transparent" />
      </label>
      {list === null ? <p className="text-sm text-muted">Loading…</p> : list.length === 0 ? (
        <p className="text-sm text-[#B91C1C] font-semibold">No numbers in stock. Enter the IMEIs in a purchase first.</p>
      ) : (
        <ul className="flex flex-col gap-1.5 max-h-[300px] overflow-auto">
          {shown.map((s) => {
            const on = sel.includes(s.serial);
            const days = Math.floor((Date.now() - new Date(s.received_at).getTime()) / 864e5);
            return (
              <li key={s.id}>
                <button type="button" aria-pressed={on} onClick={() => setSel(on ? sel.filter((x) => x !== s.serial) : [...sel, s.serial])}
                  className={`mc-tap w-full flex items-center gap-3 rounded-2xl border-2 px-3 py-2.5 text-left ${on ? "border-bright bg-[#FFF4E8]" : "border-line bg-white"}`}>
                  <span className={`size-6 rounded-full grid place-items-center ${on ? "bg-bright text-on-bright" : "bg-track"}`}>{on && <Check size={14} />}</span>
                  <span className="flex-1 font-mono text-[15px] font-bold tracking-wide">{s.serial}</span>
                  <span className={`text-xs ${days > 60 ? "text-[#C2410C] font-bold" : "text-muted"}`}>{days > 60 ? `${days} days old` : `in ${days}d`}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <AddBar n={sel.length} total={sel.length * price} what="piece" onAdd={() => onAdd(sel.map((s) => ({ item, qty: 1, serial: s, detail: `IMEI ${s}${warranty}` })))} />
    </>
  );
}

function BatchPick({ item, level, onAdd }: { item: MenuItem; level: string; onAdd: (l: PickedLine[]) => void }) {
  const supabase = supabaseBrowser();
  const [list, setList] = useState<Batch[] | null>(null);
  const [batch, setBatch] = useState<string>("");
  const [qty, setQty] = useState("1");
  const today = new Date().toISOString().slice(0, 10);
  useEffect(() => {
    supabase.from("med_batches").select("id, batch_no, expiry, qty, mrp").eq("item_id", item.id).gt("qty", 0).order("expiry").then(({ data }) => {
      const l = (data ?? []) as Batch[];
      setList(l);
      setBatch(l.find((b) => b.expiry >= today)?.id ?? "");
    });
  }, [supabase, item.id, today]);
  const b = list?.find((x) => x.id === batch);
  const n = Number(qty) || 0;
  const price = priceAt(item, level);
  return (
    <>
      <p className="text-sm text-ink-2">The batch that expires first is picked for you. Change it if you are giving another strip.</p>
      {list === null ? <p className="text-sm text-muted">Loading…</p> : list.length === 0 ? (
        <p className="text-sm text-[#B91C1C] font-semibold">No batch in stock. Enter batch and expiry in a purchase first.</p>
      ) : (
        <ul className="flex flex-col gap-1.5" role="radiogroup" aria-label="Batch">
          {list.map((x, i) => {
            const expired = x.expiry < today;
            const soon = !expired && x.expiry <= new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
            const on = batch === x.id;
            return (
              <li key={x.id}>
                <button type="button" role="radio" aria-checked={on} disabled={expired} onClick={() => setBatch(x.id)}
                  className={`mc-tap w-full flex items-center gap-3 rounded-2xl border-2 px-3 py-2.5 text-left disabled:opacity-50 ${on ? "border-bright bg-[#FFF4E8]" : "border-line bg-white"}`}>
                  <span className={`size-6 rounded-full grid place-items-center ${on ? "bg-bright text-on-bright" : "bg-track"}`}>{on && <Check size={14} />}</span>
                  <span className="flex-1"><b className="block text-sm">Batch {x.batch_no}</b><span className="text-xs text-ink-2">{fmtQty(Number(x.qty))} {item.unit} left{x.mrp ? ` · MRP ${money(x.mrp)}` : ""}</span></span>
                  <span className={`text-xs font-extrabold px-2.5 h-7 rounded-full grid place-items-center ${expired ? "bg-[#FDECEC] text-[#B91C1C]" : soon ? "bg-[#FEF3C7] text-[#8A5A00]" : "bg-[#DCFCE7] text-[#15803D]"}`}>
                    {expired ? "Expired" : `Exp ${mmyy(x.expiry)}`}{i === 0 && !expired ? " · first" : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <QtyRow unit={item.unit} decimal={item.allow_decimal} value={qty} onChange={setQty} max={b ? Number(b.qty) : undefined} />
      {b && n > Number(b.qty) && <p role="alert" className="text-sm font-semibold text-[#B91C1C]">Only {fmtQty(Number(b.qty))} left in this batch.</p>}
      <AddBar n={n} total={n * price} what={item.unit && item.unit !== "nos" ? item.unit : "item"} disabled={!b || n > Number(b.qty)}
        onAdd={() => b && onAdd([{ item, qty: n, batchId: b.id, detail: `Batch ${b.batch_no} · exp ${mmyy(b.expiry)}` }])} />
    </>
  );
}

function QtyRow({ unit, decimal, value, onChange, max }: { unit: string; decimal: boolean; value: string; onChange: (v: string) => void; max?: number }) {
  const n = Number(value) || 0;
  const step = (d: number) => onChange(String(Math.max(0, Math.round((n + d) * 1000) / 1000)));
  return (
    <div className="flex items-center gap-2">
      <span className="text-sm font-bold flex-1">How many {unit && unit !== "nos" ? `(${unit})` : ""}</span>
      <button type="button" aria-label="One less" onClick={() => step(-1)} className="size-11 rounded-xl bg-track grid place-items-center"><Minus size={16} /></button>
      <input aria-label="Quantity" inputMode={decimal ? "decimal" : "numeric"} value={value} onChange={(e) => onChange(e.target.value.replace(decimal ? /[^\d.]/g : /\D/g, ""))} className="w-20 h-11 text-center rounded-xl border border-line font-extrabold" />
      <button type="button" aria-label="One more" disabled={max !== undefined && n + 1 > max} onClick={() => step(1)} className="size-11 rounded-xl bg-track grid place-items-center disabled:opacity-40"><Plus size={16} /></button>
    </div>
  );
}

function WeightPick({ item, level, onAdd }: { item: MenuItem; level: string; onAdd: (l: PickedLine[]) => void }) {
  const price = priceAt(item, level);
  const [w, setW] = useState("");
  const [amt, setAmt] = useState("");
  const n = Number(w) || 0;
  const unit = item.unit || "kg";
  const chips = unit === "kg" || unit === "litre" ? ["0.25", "0.5", "0.75", "1", "2", "5"] : unit === "g" ? ["100", "250", "500"] : ["1", "2", "5", "10"];
  return (
    <>
      <p className="text-sm text-ink-2">{money(price)} a {unit}. Type what the scale shows, or how much money the customer wants.</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-extrabold uppercase tracking-[.06em] text-muted">Weight ({unit})</span>
          <input autoFocus inputMode="decimal" value={w} onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ""); setW(v); setAmt(v ? String(Math.round(Number(v) * price * 100) / 100) : ""); }}
            placeholder="0.750" className="h-14 rounded-2xl border-2 border-bright px-4 text-2xl font-extrabold font-mono outline-none" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-extrabold uppercase tracking-[.06em] text-muted">Or amount (₹)</span>
          <input inputMode="decimal" value={amt} onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ""); setAmt(v); setW(v && price ? String(Math.round((Number(v) / price) * 1000) / 1000) : ""); }}
            placeholder="30" className="h-14 rounded-2xl border border-line px-4 text-2xl font-extrabold font-mono outline-none focus:border-bright" />
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {chips.map((c) => (
          <button key={c} type="button" onClick={() => { setW(c); setAmt(String(Math.round(Number(c) * price * 100) / 100)); }} className={`mc-tap h-10 px-4 rounded-full text-sm font-bold border ${w === c ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"}`}>{c} {unit}</button>
        ))}
      </div>
      <div className="rounded-2xl bg-sand px-4 py-3 flex justify-between text-sm"><span>{n ? `${fmtQty(n)} ${unit} × ${money(price)}` : "—"}</span><b>{money(n * price)}</b></div>
      <AddBar n={n ? 1 : 0} total={n * price} onAdd={() => onAdd([{ item, qty: n, detail: `${fmtQty(n)} ${unit} @ ${money(price)}/${unit}` }])} />
    </>
  );
}
