"use client";

import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, Printer, Search, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { money } from "@/lib/format";
import type { MenuItem } from "@/lib/types";
import { Guide } from "@/components/Guide";
import { Label, LABEL_SIZES, saveJob, type LabelItem, type LabelShow, type LabelSize } from "@/components/shop/Label";
import { ShopHead, btnBright, btnLight, card, Empty } from "@/components/shop/ui";

type Src = "purchase" | "pick" | "new";
type Purchase = { id: string; bill_no: string | null; bill_date: string; supplier: { name: string } | null; pieces: number };

/** Barcodes & labels: choose what to tag, how many, and print. */
export default function BarcodesPage() {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const [items, setItems] = useState<MenuItem[]>([]);
  const [src, setSrc] = useState<Src>("pick");
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [purchase, setPurchase] = useState("");
  const [rows, setRows] = useState<{ id: string; qty: number }[]>([]);
  const [q, setQ] = useState("");
  const [size, setSize] = useState<LabelSize>("50x25");
  const [show, setShow] = useState<LabelShow>({ shop: true, variant: true, price: true, mrp: true });
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id).order("sort").then(({ data }) => {
      const list = (data ?? []) as MenuItem[];
      setItems(list);
      const p = new URLSearchParams(window.location.search);
      const ids = p.get("ids")?.split(",").filter(Boolean) ?? [];
      const pur = p.get("purchase");
      if (pur) {
        setSrc("purchase");
        setPurchase(pur);
      } else if (ids.length) {
        setRows(expand(list, ids));
      }
    });
    supabase
      .from("purchases")
      .select("id, bill_no, bill_date, supplier:suppliers(name), purchase_items(qty)")
      .eq("restaurant_id", restaurant.id)
      .order("created_at", { ascending: false })
      .limit(12)
      .then(({ data }) =>
        setPurchases(((data ?? []) as unknown as (Purchase & { purchase_items: { qty: number }[] })[]).map((x) => ({ ...x, pieces: x.purchase_items.reduce((a, b) => a + Number(b.qty), 0) }))),
      );
  }, [supabase, restaurant.id]);

  // Rows from a purchase bill.
  useEffect(() => {
    if (src !== "purchase" || !purchase) return;
    supabase.from("purchase_items").select("item_id, qty, free_qty").eq("purchase_id", purchase).then(({ data }) => {
      const m = new Map<string, number>();
      ((data ?? []) as { item_id: string | null; qty: number; free_qty: number | null }[]).forEach((r) => {
        if (r.item_id) m.set(r.item_id, (m.get(r.item_id) ?? 0) + Math.ceil(Number(r.qty) + Number(r.free_qty ?? 0)));
      });
      setRows([...m.entries()].map(([id, qty]) => ({ id, qty })));
    });
  }, [supabase, src, purchase]);

  function pickSource(s: Src) {
    setSrc(s);
    if (s === "new") {
      const since = Date.now() - 7 * 864e5;
      setRows(items.filter((i) => i.barcode && !i.has_variants && new Date(i.created_at ?? 0).getTime() > since).map((i) => ({ id: i.id, qty: Math.max(1, Math.ceil(Number(i.track_stock ? i.stock_qty : 1))) })));
    } else if (s === "pick") setRows([]);
    else setRows([]);
  }

  const byId = useMemo(() => Object.fromEntries(items.map((i) => [i.id, i])), [items]);
  const toLabel = (i: MenuItem): LabelItem => {
    const parent = i.parent_id ? byId[i.parent_id] : null;
    return {
      id: i.id,
      name: parent?.name ?? i.name,
      variant: [i.var_size, i.var_colour].filter(Boolean).join(" · "),
      style: (parent ?? i).style_no ?? null,
      code: i.barcode ?? "",
      price: Number(i.price),
      mrp: i.mrp ?? parent?.mrp ?? null,
    };
  };
  const list = rows.filter((r) => byId[r.id]?.barcode);
  const total = list.reduce((a, r) => a + r.qty, 0);
  const newCount = items.filter((i) => i.barcode && !i.has_variants && new Date(i.created_at ?? 0).getTime() > Date.now() - 7 * 864e5).length;
  const found = q.trim()
    ? items.filter((i) => (i.has_variants || i.barcode) && !i.parent_id && (i.name.toLowerCase().includes(q.trim().toLowerCase()) || i.barcode === q.trim())).slice(0, 8)
    : [];
  const pur = purchases.find((p) => p.id === purchase);

  function print() {
    saveJob({ size, show, rows: list });
    setPrinting(true);
    setTimeout(() => setPrinting(false), 4200);
    window.open("/print/labels", "_blank");
  }

  const sources: [Src, string, string][] = [
    ["purchase", "From a purchase", pur ? `${pur.supplier?.name ?? "Supplier"} · ${pur.pieces} pieces` : "Tags for stock that came in"],
    ["pick", "Pick products", "Search and add"],
    ["new", "New products", `Added this week · ${newCount}`],
  ];
  const preview = list[0] ? toLabel(byId[list[0].id]!) : { id: "x", name: "Linen kurta", variant: "M · Navy", style: "LK-204", code: "2000412040036", price: 1299, mrp: 1499 };

  return (
    <div className="pb-24 md:pb-8 max-w-[1240px] mx-auto px-4 md:px-8 pt-4 md:pt-6 flex flex-col gap-4">
      <ShopHead kicker="Stock" title="Barcodes & labels" sub={<>Every product gets its own barcode the moment you add it. With sizes and colours, each one gets its own, so a scan knows “Linen kurta · M · Navy”.</>}>
        <button type="button" onClick={print} disabled={!total} className={btnLight}>Download PDF</button>
        <button type="button" onClick={print} disabled={!total || printing} className={btnBright}><Printer size={17} aria-hidden />{printing ? "Printing…" : `Print ${total} label${total === 1 ? "" : "s"}`}</button>
      </ShopHead>

      <Guide className="hidden md:flex" active={!list.length ? 1 : 2} steps={[["Choose what to tag", "A purchase, products you pick, or new ones"], ["Set how many", "One tag for each piece"], ["Print", "Label printer or A4 sheet; stick on the item"]]} />

      <div className="grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-4 items-start">
        <section className="flex flex-col gap-3">
          <div role="radiogroup" aria-label="Labels for" className="grid grid-cols-3 gap-2">
            {sources.map(([k, l, sub]) => (
              <button key={k} type="button" role="radio" aria-checked={src === k} onClick={() => pickSource(k)} className={`mc-tap rounded-2xl border p-3 text-left ${src === k ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"}`}>
                <b className="block text-sm">{l}</b><span className={`block text-xs truncate ${src === k ? "text-[#CFC4B6]" : "text-ink-2"}`}>{sub}</span>
              </button>
            ))}
          </div>

          {src === "purchase" && (
            <select aria-label="Purchase bill" value={purchase} onChange={(e) => setPurchase(e.target.value)} className="h-12 rounded-2xl border border-line bg-white px-3 text-sm">
              <option value="">Choose a purchase bill…</option>
              {purchases.map((p) => <option key={p.id} value={p.id}>{p.supplier?.name ?? "Supplier"} · {p.bill_no ? `#${p.bill_no} · ` : ""}{new Date(`${p.bill_date}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · {p.pieces} pieces</option>)}
            </select>
          )}
          {src === "pick" && (
            <div className="relative">
              <label className="flex items-center gap-2 bg-white border border-line rounded-full px-4 h-12">
                <Search size={17} className="text-muted" aria-hidden /><span className="sr-only">Find a product</span>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a product to add" className="flex-1 min-w-0 outline-none bg-transparent !shadow-none" />
              </label>
              {found.length > 0 && (
                <ul className={`${card} absolute z-10 left-0 right-0 mt-1 p-1.5 shadow-lg`}>
                  {found.map((i) => (
                    <li key={i.id}><button type="button" onClick={() => { setRows((r) => merge(r, expand(items, [i.id]))); setQ(""); }} className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-sand text-sm flex justify-between"><b>{i.name}</b><span className="text-ink-2">{i.has_variants ? "all sizes" : money(i.price)}</span></button></li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className={`${card} overflow-hidden`}>
            {list.length === 0 ? (
              <Empty title="No labels yet" sub={src === "purchase" ? "Choose a purchase bill: one tag for each piece that came in." : src === "new" ? "No products were added this week." : "Search for a product above. A product with sizes adds every size."} />
            ) : (
              <ul className="divide-y divide-line">
                {list.map((r, i) => {
                  const it = byId[r.id]!;
                  const l = toLabel(it);
                  return (
                    <li key={r.id} className="flex items-center gap-3 px-4 py-2.5 mc-rise" style={{ animationDelay: `${Math.min(i, 10) * 0.03}s` }}>
                      {it.colour_hex && <span className="size-4 rounded-full border border-black/10 shrink-0" style={{ background: it.colour_hex }} />}
                      <span className="flex-1 min-w-0">
                        <b className="block text-sm truncate">{l.name}{l.variant ? ` · ${l.variant}` : ""}</b>
                        <span className="block text-xs text-ink-2 font-mono">{l.code}<span className="font-sans"> · {l.code.startsWith("200") ? "made by the app" : "company barcode"}</span></span>
                      </span>
                      <span className="flex items-center bg-track rounded-xl">
                        <button type="button" aria-label={`Fewer labels for ${l.name}`} onClick={() => setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, qty: Math.max(0, x.qty - 1) } : x)).filter((x) => x.qty > 0))} className="size-10 grid place-items-center"><Minus size={15} /></button>
                        <span className="min-w-7 text-center font-extrabold text-sm">{r.qty}</span>
                        <button type="button" aria-label={`More labels for ${l.name}`} onClick={() => setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, qty: x.qty + 1 } : x)))} className="size-10 grid place-items-center text-brand"><Plus size={15} /></button>
                      </span>
                      <button type="button" aria-label={`Remove ${l.name}`} onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))} className="size-9 grid place-items-center rounded-full hover:bg-sand text-muted"><X size={15} /></button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <p className="text-sm text-ink-2"><b className="text-ink">How the codes work.</b> Codes the app makes start with 200, a range kept for a shop’s own use, so they never clash with a company barcode. A packet that already has a company barcode keeps it: scan it once when you add the product. You can also type a code by hand.</p>
        </section>

        <aside className="flex flex-col gap-3 lg:sticky lg:top-[calc(var(--topbar-h)+16px)]">
          <div className="rounded-[22px] bg-sidebar p-5 flex flex-col items-center gap-3 relative overflow-hidden">
            <span className="self-start text-xs font-extrabold tracking-[.12em] text-[#a89e92]">LABEL PREVIEW · {LABEL_SIZES.find((z) => z.key === size)!.label.toUpperCase()}</span>
            <div className={`shadow-[0_14px_30px_-10px_rgba(0,0,0,.6)] origin-center ${printing ? "animate-[mc-drop_.5s_ease_both]" : "mc-pop"}`} style={{ transform: "scale(1.9)", margin: "26px 0" }}>
              <Label it={preview} size={size} show={show} shop={restaurant.name} />
            </div>
            {printing && <p role="status" className="text-sm font-bold text-[#FDBA74]">Printing {total} labels…</p>}
          </div>
          <div className={`${card} p-4 flex flex-col gap-3`}>
            <span className="text-xs font-extrabold tracking-[.06em] uppercase text-muted">Label size</span>
            <div role="radiogroup" aria-label="Label size" className="grid grid-cols-3 gap-2">
              {LABEL_SIZES.map((z) => (
                <button key={z.key} type="button" role="radio" aria-checked={size === z.key} onClick={() => setSize(z.key)} className={`mc-tap rounded-2xl border-2 p-2.5 text-left ${size === z.key ? "bg-[#FFF4E8] border-bright" : "bg-white border-line"}`}>
                  <b className="block text-[13px]">{z.label}</b><span className="block text-xs text-ink-2">{z.sub}</span>
                </button>
              ))}
            </div>
            <span className="text-xs font-extrabold tracking-[.06em] uppercase text-muted">Show on the label</span>
            <div className="grid grid-cols-2 gap-2">
              {([["shop", "Shop name"], ["variant", "Size and colour"], ["price", "Selling price"], ["mrp", "MRP"]] as [keyof LabelShow, string][]).map(([k, t]) => (
                <label key={k} className="flex items-center gap-2 text-sm font-bold rounded-xl bg-sand px-3 h-11">
                  <input type="checkbox" checked={show[k]} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} className="size-5 accent-[#C2410C]" />{t}
                </label>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

/** A product with sizes becomes one row per size; quantity starts at what is in stock. */
function expand(items: MenuItem[], ids: string[]) {
  const out: { id: string; qty: number }[] = [];
  for (const id of ids) {
    const it = items.find((i) => i.id === id);
    if (!it) continue;
    const list = it.has_variants ? items.filter((k) => k.parent_id === it.id && k.is_available) : [it];
    list.forEach((k) => k.barcode && out.push({ id: k.id, qty: Math.max(1, Math.ceil(Number(k.track_stock ? k.stock_qty : 1))) }));
  }
  return out;
}
function merge(a: { id: string; qty: number }[], b: { id: string; qty: number }[]) {
  const out = [...a];
  b.forEach((x) => { if (!out.some((y) => y.id === x.id)) out.push(x); });
  return out;
}
