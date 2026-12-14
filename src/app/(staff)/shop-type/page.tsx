"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText } from "@/lib/format";
import { SHOP_KINDS } from "@/lib/shopKinds";
import { useNotify } from "@/components/Notify";
import { btnBright, card } from "@/components/shop/ui";

/** What do you sell? Picking a kind turns on the fields, units and checks that shop needs. */
export default function ShopTypePage() {
  const supabase = supabaseBrowser();
  const { restaurant, settings, can, reloadRestaurant, updateSettings } = useStaff();
  const { toast } = useNotify();
  const [pick, setPick] = useState(settings.shop_kind ?? "fashion");
  const [busy, setBusy] = useState(false);
  const cur = SHOP_KINDS.find((k) => k.key === pick) ?? SHOP_KINDS[0]!;
  const current = settings.shop_kind === pick;

  async function apply() {
    setBusy(true);
    const { data, error } = await supabase.rpc("apply_shop_kind", { p_restaurant: restaurant.id, p_kind: pick });
    if (error) {
      setBusy(false);
      return toast(errorText(error), "error");
    }
    await updateSettings({ shop_kind: pick }).catch(() => undefined);
    await reloadRestaurant();
    setBusy(false);
    const d = data as { categories?: number };
    toast(d?.categories ? `${cur.label} setup on · ${d.categories} categories added` : `${cur.label} setup on`);
  }

  return (
    <div className="pb-24 md:pb-8 max-w-[1240px] mx-auto px-4 md:px-8 pt-4 md:pt-6 flex flex-col gap-4">
      <header className="mc-rise">
        <div className="text-xs font-extrabold tracking-[.12em] uppercase text-muted">Shop type and setup</div>
        <h1 className="mt-1 font-display font-medium text-[32px] md:text-[40px] leading-none tracking-[-0.02em]">What do you sell?</h1>
        <p className="mt-2 text-sm md:text-[15px] text-ink-2 max-w-[720px]">Pick your kind of shop. The app turns on the fields, units and checks that shop needs. You can mix: a clothing shop can still sell a few items by weight.</p>
      </header>
      <div className="grid lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-4 items-start">
        <div role="radiogroup" aria-label="Kind of shop" className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {SHOP_KINDS.map((k, i) => {
            const on = pick === k.key;
            return (
              <button key={k.key} type="button" role="radio" aria-checked={on} onClick={() => setPick(k.key)}
                className={`mc-tap mc-rise flex items-center gap-3 rounded-[20px] border-2 p-3.5 text-left ${on ? "border-bright bg-[#FFF4E8]" : "border-line bg-white hover:border-[#D6CCC0]"}`} style={{ animationDelay: `${i * 0.03}s` }}>
                <span className={`size-11 rounded-xl grid place-items-center shrink-0 ${on ? "bg-bright text-on-bright" : "bg-sand text-ink-2"}`}>
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={k.icon} /></svg>
                </span>
                <span className="flex-1 min-w-0"><b className="block text-[15px]">{k.label}</b><span className="block text-xs text-ink-2">{k.hint}</span></span>
                {settings.shop_kind === k.key && <span className="text-[11px] font-extrabold text-[#15803D] flex items-center gap-1"><Check size={13} aria-hidden />Now</span>}
              </button>
            );
          })}
        </div>
        <aside key={cur.key} className="rounded-[24px] bg-sidebar text-[#F3ECE3] p-5 md:p-6 flex flex-col gap-4 lg:sticky lg:top-[calc(var(--topbar-h)+16px)] mc-rise">
          <span className="text-xs font-extrabold tracking-[.12em] text-[#a89e92]">FOR A {cur.label.toUpperCase()}</span>
          <h2 className="font-display text-[28px] leading-tight">{cur.headline}</h2>
          <div className="grid grid-cols-2 gap-3">
            {cur.groups.map(([title, list], gi) => (
              <div key={title} className="mc-rise" style={{ animationDelay: `${0.08 + gi * 0.06}s` }}>
                <span className="text-[11px] font-extrabold tracking-[.1em] text-[#FDBA74]">{title}</span>
                <ul className="mt-1.5 flex flex-wrap gap-1">
                  {list.map((t) => <li key={t} className="text-xs font-bold rounded-full bg-white/[.08] px-2.5 py-1">{t}</li>)}
                </ul>
              </div>
            ))}
          </div>
          <p className="text-sm text-[#CFC4B6] rounded-2xl bg-white/[.06] p-3.5">{cur.example}</p>
          {can("menu") && <button type="button" disabled={busy || current} onClick={apply} className={`${btnBright} !h-14`}>{busy ? "Setting up…" : current ? `${cur.label} setup is on` : `Use ${cur.label} setup`}</button>}
          <p className="text-xs text-[#a89e92]">Adds the usual categories and units. Nothing you already made is removed.</p>
        </aside>
      </div>
      <div className={`${card} p-4 text-sm text-ink-2 md:hidden`}>Changing the kind later is safe: products, stock and bills stay as they are.</div>
    </div>
  );
}
