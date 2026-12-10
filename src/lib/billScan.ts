import type { MenuItem } from "./types";

export interface ScannedItem {
  name: string;
  qty: number;
  unit: string | null;
  unit_cost: number;
  tax_rate: number | null;
  barcode: string | null;
  hsn: string | null;
  batch?: string | null;
  expiry?: string | null;
  mrp?: number | null;
}
export interface BillScan {
  supplier_name: string | null;
  supplier_gstin: string | null;
  bill_no: string | null;
  bill_date: string | null;
  items: ScannedItem[];
  subtotal: number | null;
  tax_total: number | null;
  grand_total: number | null;
}

const STOP = new Set(["the", "and", "of", "pcs", "pc", "nos", "no", "x"]);
function words(s: string) {
  return s
    .toLowerCase()
    .replace(/(\d)\s+(ml|g|gm|kg|l|ltr|litre)\b/g, "$1$2")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !STOP.has(w));
}

/** 0..1: how alike two item names are (shared words, with partial credit for word starts). */
export function nameScore(a: string, b: string) {
  const A = words(a);
  const B = words(b);
  if (!A.length || !B.length) return 0;
  if (A.join(" ") === B.join(" ")) return 1;
  let hit = 0;
  for (const w of A) {
    if (B.includes(w)) hit += 1;
    else if (w.length >= 4 && B.some((x) => x.length >= 4 && (x.startsWith(w) || w.startsWith(x)))) hit += 0.7;
  }
  return hit / Math.max(A.length, B.length);
}

/** Best existing item for a line on the bill, or null when nothing is close enough. */
export function matchItem(line: ScannedItem, items: MenuItem[]): MenuItem | null {
  if (line.barcode) {
    const b = items.find((i) => i.barcode && i.barcode === line.barcode);
    if (b) return b;
  }
  let best: MenuItem | null = null;
  let score = 0;
  for (const i of items) {
    const s = nameScore(line.name, i.name);
    if (s > score) {
      score = s;
      best = i;
    }
  }
  return score >= 0.6 ? best : null;
}

export function matchSupplier<T extends { name: string }>(name: string | null, sups: T[]): T | null {
  if (!name) return null;
  let best: T | null = null;
  let score = 0;
  for (const s of sups) {
    const v = nameScore(name, s.name);
    if (v > score) {
      score = v;
      best = s;
    }
  }
  return score >= 0.5 ? best : null;
}
