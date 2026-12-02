import type { MenuItem } from "./types";

export type StockLevel = "ok" | "low" | "out" | "untracked";

/** In stock, low (at or under the reorder level), out (zero or less) or not tracked. */
export function stockLevel(i: Pick<MenuItem, "track_stock" | "stock_qty" | "reorder_level">): StockLevel {
  if (!i.track_stock) return "untracked";
  if (Number(i.stock_qty) <= 0) return "out";
  if (i.reorder_level !== null && i.reorder_level !== undefined && Number(i.stock_qty) <= Number(i.reorder_level)) return "low";
  return "ok";
}
