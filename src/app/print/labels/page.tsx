"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { MenuItem } from "@/lib/types";
import { Label, LABEL_SIZES, readJob, type LabelItem, type LabelJob } from "@/components/shop/Label";

/** Price tags: one per page on a label printer, or 65 to an A4 sheet (5 across, 13 down). */
export default function LabelsPrint() {
  const supabase = supabaseBrowser();
  const [job, setJob] = useState<LabelJob | null | undefined>(undefined);
  const [shop, setShop] = useState("");
  const [labels, setLabels] = useState<LabelItem[]>([]);

  useEffect(() => {
    const j = readJob();
    setJob(j);
    if (!j?.rows.length) return;
    (async () => {
      const ids = j.rows.map((r) => r.id);
      const { data } = await supabase.from("menu_items").select("*").in("id", ids);
      const list = (data ?? []) as MenuItem[];
      const parentIds = Array.from(new Set(list.map((i) => i.parent_id).filter(Boolean))) as string[];
      const { data: pd } = parentIds.length ? await supabase.from("menu_items").select("*").in("id", parentIds) : { data: [] };
      const parents = (pd ?? []) as MenuItem[];
      const rid = list[0]?.restaurant_id;
      if (rid) {
        const { data: r } = await supabase.from("restaurants").select("name").eq("id", rid).single();
        setShop((r as { name: string } | null)?.name ?? "");
      }
      const out: LabelItem[] = [];
      for (const row of j.rows) {
        const i = list.find((x) => x.id === row.id);
        if (!i?.barcode) continue;
        const p = parents.find((x) => x.id === i.parent_id);
        const l: LabelItem = { id: i.id, name: p?.name ?? i.name, variant: [i.var_size, i.var_colour].filter(Boolean).join(" · "), style: (p ?? i).style_no ?? null, code: i.barcode, price: Number(i.price), mrp: i.mrp ?? p?.mrp ?? null };
        for (let n = 0; n < Math.min(row.qty, 2000); n++) out.push(l);
      }
      setLabels(out);
    })();
  }, [supabase]);

  useEffect(() => {
    if (labels.length) {
      const t = setTimeout(() => window.print(), 600);
      return () => clearTimeout(t);
    }
  }, [labels.length]);

  if (job === undefined) return <p className="p-6 text-muted">Loading…</p>;
  if (!job?.rows.length) return <p className="p-6">No labels to print. Choose them in Barcodes &amp; labels.</p>;
  const z = LABEL_SIZES.find((x) => x.key === job.size)!;
  const a4 = job.size === "a4";
  const pageCss = a4
    ? "@page { size: A4; margin: 10.7mm 4.7mm; }"
    : `@page { size: ${z.w}mm ${z.h}mm; margin: 0; }`;

  return (
    <div className="bg-[#eeeef2] min-h-screen py-6 print:bg-white print:py-0">
      <style>{`${pageCss} body { background: #fff !important; } .lbl-page { break-after: page; page-break-after: always; } .lbl-page:last-child { break-after: auto; page-break-after: auto; }`}</style>
      <div className="no-print max-w-[820px] mx-auto px-4 mb-4 flex items-center gap-3">
        <p className="flex-1 text-sm text-muted">{labels.length} labels · {z.label}. In the print window pick your label printer (or A4 paper) and set margins to none.</p>
        <button disabled={!labels.length} onClick={() => window.print()} className="min-h-11 px-5 rounded-xl bg-ink text-white font-semibold disabled:opacity-50">Print or save PDF</button>
      </div>
      {a4 ? (
        <div className="flex flex-col items-center gap-4 print:gap-0">
          {Array.from({ length: Math.ceil(labels.length / 65) }, (_, p) => (
            <div key={p} className="lbl-page bg-white grid shadow print:shadow-none" style={{ width: "200.6mm", gridTemplateColumns: "repeat(5, 38.1mm)", gridAutoRows: "21.2mm", columnGap: "2.5mm" }}>
              {labels.slice(p * 65, p * 65 + 65).map((l, i) => <Label key={i} it={l} size="a4" show={job.show} shop={shop} />)}
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap justify-center gap-2 print:block">
          {labels.map((l, i) => (
            <div key={i} className="lbl-page shadow print:shadow-none" style={{ width: `${z.w}mm`, height: `${z.h}mm` }}>
              <Label it={l} size={job.size} show={job.show} shop={shop} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
