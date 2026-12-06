"use client";

import { useMemo, useState } from "react";
import { Download, FileUp } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useNotify } from "@/components/Notify";
import { errorText } from "@/lib/format";
import { loc } from "@/lib/locale";
import { Sheet } from "@/components/Sheet";
import { csvLine, downloadText, parseTable } from "@/lib/csv";
import type { Category, MenuItem } from "@/lib/types";

type Field = "name" | "category" | "price" | "unit" | "tax_rate" | "hsn" | "barcode" | "cost_price" | "stock" | "reorder_level";

const FIELDS: { key: Field; label: string; words: string[] }[] = [
  { key: "name", label: "Name", words: ["name", "product", "item", "product name", "item name", "description"] },
  { key: "category", label: "Category", words: ["category", "group", "type", "department"] },
  { key: "price", label: "Price", words: ["price", "selling price", "sale price", "mrp", "rate", "sp"] },
  { key: "unit", label: "Unit", words: ["unit", "uom", "per"] },
  { key: "tax_rate", label: "Tax %", words: ["gst", "gst %", "tax", "tax %", "vat", "vat %", "gst rate", "tax rate"] },
  { key: "hsn", label: "HSN / code", words: ["hsn", "hsn code", "sac", "code", "item code"] },
  { key: "barcode", label: "Barcode", words: ["barcode", "ean", "upc", "sku"] },
  { key: "cost_price", label: "Cost price", words: ["cost", "cost price", "purchase price", "buying price", "cp"] },
  { key: "stock", label: "Stock now", words: ["stock", "qty", "quantity", "opening stock", "in stock", "balance"] },
  { key: "reorder_level", label: "Reorder at", words: ["reorder", "reorder level", "min stock", "minimum"] },
];

/** Add or update many products at once from a CSV file or rows pasted from Excel. */
export function ImportSheet({ restaurantId, items, categories, onDone, onClose }: { restaurantId: string; items: MenuItem[]; categories: Category[]; onDone: () => void; onClose: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [map, setMap] = useState<Partial<Record<Field, number>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ added: number; updated: number; errors: { row: number; name: string; error: string }[] } | null>(null);

  const table = useMemo(() => (text ? parseTable(text) : []), [text]);
  const header = table[0] ?? [];
  const body = table.slice(1);

  function guess(h: string[]) {
    const m: Partial<Record<Field, number>> = {};
    h.forEach((cell, i) => {
      const c = cell.toLowerCase().replace(/[()₹*]/g, "").trim();
      const f = FIELDS.find((f) => f.words.includes(c) && m[f.key] === undefined);
      if (f) m[f.key] = i;
    });
    return m;
  }

  function load(t: string) {
    setText(t);
    setResult(null);
    const rows = parseTable(t);
    setMap(rows.length ? guess(rows[0]) : null);
  }

  async function pickFile(f: File | undefined) {
    if (!f) return;
    if (/\.xlsx?$/i.test(f.name)) {
      toast("Open it in Excel and choose File › Save as › CSV, or copy the rows and paste them below.", "error");
      return;
    }
    if (f.size > 3_000_000) return toast("File is too big. Keep it under 3 MB.", "error");
    setFileName(f.name);
    load(await f.text());
  }

  function template() {
    const tax = loc().code === "AE" ? "VAT %" : "GST %";
    downloadText(
      "products-template.csv",
      [
        csvLine(["Name", "Category", "Price", "Unit", tax, "HSN", "Barcode", "Cost price", "Stock", "Reorder at"]),
        csvLine(["Basmati rice 5 kg", "Rice and grains", 620, "pkt", 5, "1006", "8901234567890", 540, 20, 5]),
        csvLine(["Sugar", "Groceries", 46, "kg", 5, "1701", "", 41, 50, 10]),
      ].join("\n"),
    );
  }

  function exportAll() {
    downloadText(
      "products.csv",
      [
        csvLine(["Name", "Category", "Price", "Unit", "Tax %", "HSN", "Barcode", "Cost price", "Stock", "Reorder at"]),
        ...items.map((i) => csvLine([i.name, categories.find((c) => c.id === i.category_id)?.name ?? "", i.price, i.unit, i.tax_rate, i.hsn, i.barcode, i.cost_price, i.track_stock ? i.stock_qty : "", i.reorder_level])),
      ].join("\n"),
    );
  }

  const ready = map && map.name !== undefined && map.price !== undefined && body.length > 0;

  async function submit() {
    if (!map || !ready) return;
    const rows = body.map((r) => {
      const o: Record<string, string> = {};
      for (const f of FIELDS) {
        const i = map[f.key];
        if (i !== undefined) o[f.key] = (r[i] ?? "").replace(/[₹,](?=\d)|^\s*AED\s*/g, "").trim();
      }
      o.name = r[map.name!] ?? "";
      return o;
    });
    setBusy(true);
    const { data, error } = await supabase.rpc("import_products", { p_restaurant: restaurantId, p_rows: rows });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    const d = data as NonNullable<typeof result>;
    setResult(d);
    if (d.added || d.updated) onDone();
  }

  return (
    <Sheet title="Import products" onClose={onClose}>
      {result ? (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-[20px] bg-sand p-3"><div className="text-2xl font-bold">{result.added}</div><div className="text-xs text-muted">Added</div></div>
            <div className="rounded-[20px] bg-sand p-3"><div className="text-2xl font-bold">{result.updated}</div><div className="text-xs text-muted">Updated</div></div>
            <div className={`rounded-[20px] p-3 ${result.errors.length ? "bg-[#FDECEC] text-nonveg" : "bg-sand"}`}><div className="text-2xl font-bold">{result.errors.length}</div><div className="text-xs">Skipped</div></div>
          </div>
          {result.errors.length > 0 && (
            <ul className="text-sm flex flex-col divide-y divide-sand max-h-56 overflow-auto">
              {result.errors.map((e) => (
                <li key={e.row} className="py-2"><strong>Row {e.row + 1}</strong>{e.name ? ` · ${e.name}` : ""}: {e.error}</li>
              ))}
            </ul>
          )}
          <button onClick={onClose} className="min-h-12 rounded-full bg-ink text-white font-bold">Done</button>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted">
            One product per row. A product with the same barcode or name is updated, not added twice. New categories and units are created for you.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={template} className="min-h-11 rounded-full bg-sand font-bold text-sm flex items-center justify-center gap-1.5"><Download size={16} aria-hidden /> Template</button>
            <button onClick={exportAll} disabled={!items.length} className="min-h-11 rounded-full bg-sand font-bold text-sm flex items-center justify-center gap-1.5 disabled:opacity-40"><Download size={16} aria-hidden /> Current list</button>
          </div>
          <label className="flex items-center gap-3 min-h-14 rounded-[20px] border border-dashed border-line px-4 text-sm cursor-pointer">
            <FileUp size={20} className="text-muted" aria-hidden />
            <span className="flex-1 truncate">{fileName || "Choose a CSV file"}</span>
            <input type="file" accept=".csv,.txt,text/csv,.xlsx,.xls" className="sr-only" onChange={(e) => pickFile(e.target.files?.[0])} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Or paste rows from Excel / Google Sheets (with the heading row)
            <textarea rows={4} value={fileName ? "" : text} onChange={(e) => { setFileName(""); load(e.target.value); }} placeholder={"Name\tPrice\tUnit\nSugar\t46\tkg"} className="rounded-2xl border border-line p-3 font-normal font-mono text-xs" />
          </label>

          {map && header.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="font-bold">Match the columns · {body.length} rows</h3>
              <div className="grid grid-cols-2 gap-2">
                {FIELDS.map((f) => (
                  <label key={f.key} className="flex flex-col gap-1 text-xs font-semibold text-muted">
                    {f.label}{f.key === "name" || f.key === "price" ? " *" : ""}
                    <select
                      value={map[f.key] ?? ""}
                      onChange={(e) => setMap({ ...map, [f.key]: e.target.value === "" ? undefined : Number(e.target.value) })}
                      className="min-h-10 rounded-xl border border-line px-2 bg-white text-sm text-ink font-normal"
                    >
                      <option value="">Not in file</option>
                      {header.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              {ready && (
                <div className="rounded-[20px] bg-sand p-3 text-sm overflow-x-auto">
                  <div className="text-xs font-bold text-muted mb-1">First rows</div>
                  {body.slice(0, 3).map((r, i) => (
                    <div key={i} className="truncate">
                      <strong>{r[map.name!]}</strong> · {loc().currency} {r[map.price!]}
                      {map.unit !== undefined && r[map.unit] ? ` / ${r[map.unit]}` : ""}
                      {map.category !== undefined && r[map.category] ? ` · ${r[map.category]}` : ""}
                    </div>
                  ))}
                </div>
              )}
              {!ready && <p className="text-sm text-nonveg">Pick which columns hold the name and the price.</p>}
            </section>
          )}

          <button disabled={!ready || busy} onClick={submit} className="min-h-12 rounded-full bg-brand text-white font-bold disabled:opacity-50">
            {busy ? "Importing…" : ready ? `Import ${body.length} products` : "Import"}
          </button>
        </>
      )}
    </Sheet>
  );
}
