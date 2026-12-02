"use client";

import { useState } from "react";
import type { MenuItem } from "@/lib/types";
import { money } from "@/lib/format";
import { fmtQty } from "@/lib/business";

const TINTS = ["#FBE3CF", "#F6E7C1", "#F9D9B8", "#EFE3D0", "#E1EDDF", "#F3DCD4"];

export function VegMark({ veg }: { veg: boolean }) {
  return (
    <span
      aria-label={veg ? "Veg" : "Non-veg"}
      title={veg ? "Veg" : "Non-veg"}
      className={`inline-grid place-items-center size-3.5 border-[1.5px] rounded-[3px] shrink-0 ${veg ? "border-veg" : "border-nonveg"}`}
    >
      <span className={`size-1.5 rounded-full ${veg ? "bg-veg" : "bg-nonveg"}`} />
    </span>
  );
}

export function MenuCard({
  item,
  qty,
  showImage,
  categoryName,
  showVeg = true,
  onAdd,
}: {
  item: MenuItem;
  qty: number;
  showImage: boolean;
  categoryName: string;
  showVeg?: boolean;
  onAdd: () => void;
}) {
  const tint = TINTS[item.name.length % TINTS.length];
  const [broken, setBroken] = useState(false);
  return (
    <button
      type="button"
      onClick={onAdd}
      className="text-left bg-white border border-line rounded-2xl p-2.5 flex flex-col gap-2 min-h-28 hover:border-brand focus-visible:outline-2 focus-visible:outline-brand"
    >
      {showImage && (
        <span className="block h-20 sm:h-24 w-full rounded-xl overflow-hidden" style={{ background: tint }}>
          {item.image_url && !broken ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.image_url} alt="" loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-cover" />
          ) : (
            <span className="h-full w-full grid place-items-center font-display text-2xl font-bold text-[#6B4A33]">
              {item.name.slice(0, 2).toUpperCase()}
            </span>
          )}
        </span>
      )}
      <span className="flex items-center gap-1.5 text-xs text-muted">
        {showVeg && <VegMark veg={item.is_veg} />}
        {categoryName}
      </span>
      <span className="text-[15px] font-semibold leading-tight">{item.name}</span>
      <span className="mt-auto flex items-center justify-between w-full">
        <span className="font-display font-semibold">
          {money(item.price)}
          {item.unit && !["nos", "plate", "service"].includes(item.unit) && <span className="text-xs font-sans font-normal text-muted"> /{item.unit}</span>}
        </span>
        {qty > 0 && <span className="bg-brand text-white rounded-full text-xs font-bold px-2.5 py-0.5">×{fmtQty(qty)}</span>}
      </span>
      {item.track_stock && (
        <span className={`text-[11px] font-bold ${Number(item.stock_qty) <= 0 ? "text-nonveg" : item.reorder_level !== null && Number(item.stock_qty) <= Number(item.reorder_level) ? "text-[#9A5B00]" : "text-muted"}`}>
          {Number(item.stock_qty) <= 0 ? "Out of stock" : `${fmtQty(Number(item.stock_qty))} ${item.unit} left`}
        </span>
      )}
    </button>
  );
}
