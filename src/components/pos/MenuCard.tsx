"use client";

import { useState } from "react";
import type { MenuItem } from "@/lib/types";
import { money } from "@/lib/format";
import { fmtQty } from "@/lib/business";
import { Plus } from "lucide-react";
import type { Tone } from "@/lib/palette";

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
  tone,
  onAdd,
}: {
  item: MenuItem;
  qty: number;
  showImage: boolean;
  categoryName: string;
  showVeg?: boolean;
  tone: Tone;
  onAdd: () => void;
}) {
  const [broken, setBroken] = useState(false);
  const out = item.track_stock && Number(item.stock_qty) <= 0;
  const low = item.track_stock && !out && item.reorder_level !== null && Number(item.stock_qty) <= Number(item.reorder_level);
  return (
    <button
      type="button"
      onClick={onAdd}
      aria-label={`Add ${item.name}, ${money(item.price)}${qty > 0 ? `, ${fmtQty(qty)} in bill` : ""}${out ? ", out of stock" : ""}`}
      className={`group mc-lift mc-tap relative text-left bg-white rounded-[20px] p-3.5 flex flex-col gap-2.5 min-h-[118px] border transition-colors ${qty > 0 ? "border-bright ring-1 ring-bright" : "border-line"}`}
    >
      {!showImage && (
        <span className="size-[38px] rounded-xl grid place-items-center font-extrabold text-[13px]" style={{ background: tone.soft, color: tone.fg }} aria-hidden>
          {item.name.slice(0, 2).toUpperCase()}
        </span>
      )}
      {showImage && (
        <span className="relative block h-24 sm:h-28 -mx-1 -mt-1 rounded-xl overflow-hidden" style={{ background: tone.soft }}>
          {item.image_url && !broken ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.image_url} alt="" loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-cover" />
          ) : (
            <span className="h-full w-full grid place-items-center text-3xl font-extrabold" style={{ color: tone.fg }}>
              {item.name.slice(0, 2).toUpperCase()}
            </span>
          )}
        </span>
      )}
      <span className="flex items-start gap-2">
        <span className="flex-1 min-w-0 flex flex-col gap-1">
          <span className="text-[15px] font-bold leading-snug line-clamp-2">{item.name}</span>
          {(showVeg || categoryName) && (
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-muted">
              {showVeg && <VegMark veg={item.is_veg} />}
              <span className="truncate">{categoryName}</span>
            </span>
          )}
          {item.track_stock && (
            <span className={`text-[11px] font-bold ${out ? "text-nonveg" : low ? "text-[#B45309]" : "text-muted"}`}>
              {out ? "Out of stock" : `${fmtQty(Number(item.stock_qty))} ${item.unit} left`}
            </span>
          )}
        </span>
        {qty > 0 && (
          <span key={qty} className="mc-pop absolute top-2.5 right-2.5 min-w-6 h-6 px-1.5 rounded-full bg-bright text-on-bright text-xs font-extrabold grid place-items-center shrink-0">
            {fmtQty(qty)}
          </span>
        )}
      </span>
      <span className="mt-auto flex items-center justify-between w-full">
        <span className="flex flex-col">
          {item.duration_min ? <span className="text-xs text-muted font-semibold">{item.duration_min} min</span> : null}
          <span className="font-extrabold text-[15px]">
          {money(item.price)}
          {item.unit && !["nos", "plate", "service"].includes(item.unit) && <span className="text-xs font-medium text-muted"> /{item.unit}</span>}
          </span>
        </span>
        <span className="size-9 rounded-xl bg-sand text-brand grid place-items-center group-hover:bg-brand group-hover:text-white transition-colors" aria-hidden>
          <Plus size={17} strokeWidth={2.8} />
        </span>
      </span>
    </button>
  );
}
