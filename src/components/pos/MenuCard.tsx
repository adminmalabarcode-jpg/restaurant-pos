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
      aria-label={`Add ${item.name}, ${money(item.price)}${qty > 0 ? `, ${fmtQty(qty)} in bill` : ""}`}
      className="group relative text-left bg-white rounded-[20px] p-2 flex flex-col gap-2 min-h-32 shadow-[var(--shadow-card)] hover:-translate-y-0.5 hover:shadow-[0_14px_30px_-10px_rgba(23,22,28,0.22)] transition-all"
      style={qty > 0 ? { boxShadow: `0 0 0 2px ${tone.dot}, var(--shadow-card)` } : undefined}
    >
      {showImage ? (
        <span className="relative block h-24 sm:h-28 w-full rounded-2xl overflow-hidden" style={{ background: tone.soft }}>
          {item.image_url && !broken ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.image_url} alt="" loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-cover" />
          ) : (
            <span className="h-full w-full grid place-items-center font-display text-3xl font-extrabold" style={{ color: tone.fg }}>
              {item.name.slice(0, 2).toUpperCase()}
            </span>
          )}
          {qty > 0 && (
            <span className="absolute top-1.5 right-1.5 min-w-7 h-7 px-2 rounded-full bg-ink text-white text-xs font-extrabold grid place-items-center shadow">
              ×{fmtQty(qty)}
            </span>
          )}
        </span>
      ) : (
        <span className="h-1.5 w-10 rounded-full mt-1 ml-1" style={{ background: tone.dot }} aria-hidden />
      )}
      <span className="px-1 flex flex-col gap-1 flex-1">
        <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide" style={{ color: tone.fg }}>
          {showVeg && <VegMark veg={item.is_veg} />}
          <span className="truncate">{categoryName}</span>
        </span>
        <span className="text-[15px] font-bold leading-snug line-clamp-2">{item.name}</span>
        {item.track_stock && (
          <span className={`text-[11px] font-bold ${out ? "text-nonveg" : low ? "text-[#8A5A00]" : "text-muted"}`}>
            {out ? "Out of stock" : `${fmtQty(Number(item.stock_qty))} ${item.unit} left`}
          </span>
        )}
      </span>
      <span className="px-1 pb-0.5 flex items-center justify-between w-full">
        <span className="font-display font-extrabold">
          {money(item.price)}
          {item.unit && !["nos", "plate", "service"].includes(item.unit) && <span className="text-xs font-sans font-medium text-muted"> /{item.unit}</span>}
        </span>
        <span className="size-8 rounded-full grid place-items-center text-white shadow-sm group-hover:scale-110 transition-transform" style={{ background: tone.dot }} aria-hidden>
          {!showImage && qty > 0 ? <span className="text-xs font-extrabold">{fmtQty(qty)}</span> : <Plus size={17} strokeWidth={3} />}
        </span>
      </span>
    </button>
  );
}
