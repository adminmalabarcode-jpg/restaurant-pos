"use client";

import { money } from "@/lib/format";
import { Barcode } from "./Barcode";

export type LabelSize = "50x25" | "38x25" | "a4";
export const LABEL_SIZES: { key: LabelSize; label: string; sub: string; w: number; h: number }[] = [
  { key: "50x25", label: "50 × 25 mm", sub: "Label printer", w: 50, h: 25 },
  { key: "38x25", label: "38 × 25 mm", sub: "Small tags", w: 38, h: 25 },
  { key: "a4", label: "A4 sheet", sub: "65 labels a page", w: 38.1, h: 21.2 },
];
export type LabelShow = { shop: boolean; variant: boolean; price: boolean; mrp: boolean };
export type LabelItem = { id: string; name: string; variant: string; style: string | null; code: string; price: number; mrp: number | null };

/** One price tag, drawn in millimetres so it prints the same size everywhere. */
export function Label({ it, size, show, shop }: { it: LabelItem; size: LabelSize; show: LabelShow; shop: string }) {
  const z = LABEL_SIZES.find((x) => x.key === size)!;
  const small = z.w < 45;
  return (
    <div className="bg-white text-[#141414] overflow-hidden flex flex-col justify-between" style={{ width: `${z.w}mm`, height: `${z.h}mm`, padding: "1.2mm 1.6mm", fontFamily: "Arial, Helvetica, sans-serif", boxSizing: "border-box" }}>
      <div className="flex justify-between gap-1 leading-none" style={{ fontSize: small ? "5.5pt" : "6.5pt" }}>
        {show.shop ? <b className="truncate">{shop}</b> : <span />}
        {it.style && <span>{it.style}</span>}
      </div>
      <div className="leading-[1.05] truncate" style={{ fontSize: small ? "6.5pt" : "7.5pt", fontWeight: 700 }}>
        {it.name}{show.variant && it.variant ? <span style={{ fontWeight: 400 }}> · {it.variant}</span> : null}
      </div>
      <div className="flex justify-center" style={{ height: small ? "8.5mm" : "9.5mm" }}>
        <Barcode code={it.code} height={small ? 26 : 30} module={1} className="h-full w-auto" />
      </div>
      <div className="flex items-end justify-between leading-none">
        {show.mrp && it.mrp ? <span style={{ fontSize: "5pt" }}>MRP {money(it.mrp)} incl. of all taxes</span> : <span />}
        {show.price && <b style={{ fontSize: small ? "8pt" : "9.5pt" }}>{money(it.price)}</b>}
      </div>
    </div>
  );
}

const KEY = "mc-labels";
export type LabelJob = { size: LabelSize; show: LabelShow; rows: { id: string; qty: number }[] };
export function saveJob(job: LabelJob) {
  try {
    localStorage.setItem(KEY, JSON.stringify(job));
  } catch {
    /* storage blocked */
  }
}
export function readJob(): LabelJob | null {
  try {
    const v = localStorage.getItem(KEY);
    return v ? (JSON.parse(v) as LabelJob) : null;
  } catch {
    return null;
  }
}
