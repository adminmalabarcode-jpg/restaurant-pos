"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { useNotify } from "@/components/Notify";
import { Stepper } from "@/components/lodge/BookingSheet";
import type { RoomExtra, Stay, StayExtra } from "@/lib/types";

/** Extra bed, extra fan, pickup… added to a booking or a stay. Room bill follows on its own. */
export function StayExtras({ stay, nights, editable, onChanged }: { stay: Stay; nights: number; editable: boolean; onChanged: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [all, setAll] = useState<RoomExtra[]>([]);
  const [mine, setMine] = useState<StayExtra[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [a, m] = await Promise.all([
      supabase.from("room_extras").select("*").eq("restaurant_id", stay.restaurant_id).eq("active", true).order("sort"),
      supabase.from("stay_extras").select("*").eq("stay_id", stay.id).order("created_at"),
    ]);
    setAll((a.data ?? []) as RoomExtra[]);
    setMine((m.data ?? []) as StayExtra[]);
  }, [supabase, stay.restaurant_id, stay.id]);

  useEffect(() => {
    load();
  }, [load, stay.check_out]);

  async function set(extraId: string, qty: number) {
    setBusy(true);
    const { error } = await supabase.rpc("set_stay_extra", { p_stay: stay.id, p_extra: extraId, p_qty: qty });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    await load();
    onChanged();
  }

  if (all.length === 0 && mine.length === 0) return null;
  const notAdded = all.filter((e) => !mine.some((m) => m.extra_id === e.id));
  const sum = mine.reduce((a, m) => a + Number(m.price) * m.qty * (m.per_night ? nights : 1), 0);

  return (
    <section aria-label="Extras" className="bg-white rounded-2xl p-4 flex flex-col gap-3 shadow-[var(--shadow-card)]">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-bold">Extras</h2>
        {sum > 0 && <span className="text-sm text-muted">{money(sum)} before tax</span>}
      </div>
      {mine.map((m) => (
        <div key={m.id} className="flex items-center gap-3">
          <span className="flex-1 min-w-0">
            <span className="font-semibold block truncate">{m.name}</span>
            <span className="text-xs text-muted">{money(m.price)} {m.per_night ? `a night × ${nights}` : "once"}</span>
          </span>
          {editable ? <Stepper value={m.qty} min={0} max={20} onChange={(q) => !busy && set(m.extra_id, q)} label={m.name} /> : <span className="font-bold">× {m.qty}</span>}
        </div>
      ))}
      {editable && notAdded.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {notAdded.map((e) => (
            <button key={e.id} disabled={busy} onClick={() => set(e.id, 1)} className="min-h-10 px-3 rounded-full border border-dashed border-line text-sm font-bold disabled:opacity-50">
              + {e.name} <span className="text-muted font-semibold">{money(e.price)}{e.per_night ? "/night" : ""}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
