"use client";

import { useCallback, useEffect, useState } from "react";
import { loc } from "@/lib/locale";
import { Gift, Pencil, Plus, ShieldCheck, Star } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { errorText, money } from "@/lib/format";
import type { LoyaltySettings, MenuItem, Offer } from "@/lib/types";

interface Draft {
  id?: string;
  kind: "pack" | "membership";
  name: string;
  price: string;
  valid_days: string;
  menu_item_id: string;
  sessions: string;
  discount_pct: string;
  applies_to: "services" | "all";
  active: boolean;
}
const NEW_PACK: Draft = { kind: "pack", name: "", price: "", valid_days: "180", menu_item_id: "", sessions: "5", discount_pct: "", applies_to: "services", active: true };
const NEW_MEMBER: Draft = { kind: "membership", name: "", price: "", valid_days: "365", menu_item_id: "", sessions: "", discount_pct: "10", applies_to: "services", active: true };

export default function OffersPage() {
  const supabase = supabaseBrowser();
  const { restaurant, settings, updateSettings, can } = useStaff();
  const { toast } = useNotify();
  const editable = can("menu");
  const [offers, setOffers] = useState<Offer[]>([]);
  const [sold, setSold] = useState<Record<string, number>>({});
  const [services, setServices] = useState<MenuItem[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loy, setLoy] = useState<LoyaltySettings>(settings.loyalty);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [o, c, m] = await Promise.all([
      supabase.from("offers").select("*").eq("restaurant_id", restaurant.id).order("created_at"),
      supabase.from("client_offers").select("offer_id, status").eq("restaurant_id", restaurant.id),
      supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id).order("sort"),
    ]);
    if (o.error) toast(errorText(o.error), "error");
    setOffers(((o.data ?? []) as Offer[]).map((x) => ({ ...x, price: Number(x.price) })));
    const counts: Record<string, number> = {};
    ((c.data ?? []) as { offer_id: string | null; status: string }[]).forEach((r) => r.offer_id && (counts[r.offer_id] = (counts[r.offer_id] ?? 0) + 1));
    setSold(counts);
    const sellIds = new Set(((o.data ?? []) as Offer[]).map((x) => x.sell_item_id));
    setServices(((m.data ?? []) as MenuItem[]).filter((i) => !sellIds.has(i.id)));
  }, [supabase, restaurant.id, toast]);
  useEffect(() => {
    load();
  }, [load]);

  async function saveOffer() {
    if (!draft) return;
    setBusy(true);
    const { error } = await supabase.rpc("save_offer", {
      p_restaurant: restaurant.id,
      p_id: draft.id ?? null,
      p_offer: {
        kind: draft.kind,
        name: draft.name,
        price: draft.price === "" ? null : Number(draft.price),
        valid_days: Number(draft.valid_days) || 365,
        menu_item_id: draft.menu_item_id || null,
        sessions: draft.sessions === "" ? null : Number(draft.sessions),
        discount_pct: draft.discount_pct === "" ? null : Number(draft.discount_pct),
        applies_to: draft.applies_to,
        active: draft.active,
      },
    });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(draft.id ? "Offer saved" : "Offer added. Sell it from the bill screen.");
    setDraft(null);
    load();
  }

  async function saveLoyalty() {
    if (loy.point_value <= 0 || loy.earn_per_100 < 0 || loy.max_pct <= 0 || loy.max_pct > 100) return toast("Check the point numbers.", "error");
    try {
      await updateSettings({ loyalty: loy });
      toast("Loyalty points saved");
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  const num = (v: string) => Number(v.replace(/[^0-9.]/g, "")) || 0;
  const field = "min-h-11 rounded-xl border border-line px-3 font-normal bg-white disabled:bg-sand";
  const example = Math.floor((1000 / 100) * loy.earn_per_100);

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-5 max-w-3xl w-full mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Offers and loyalty</h1>
          <p className="text-sm text-muted">Packages, memberships and points that bring clients back</p>
        </div>
        {editable && (
          <div className="flex gap-2">
            <button onClick={() => setDraft({ ...NEW_PACK })} className="flex items-center gap-2 min-h-11 px-4 rounded-2xl bg-white border border-line font-bold">
              <Plus size={18} aria-hidden /> Package
            </button>
            <button onClick={() => setDraft({ ...NEW_MEMBER })} className="flex items-center gap-2 min-h-11 px-4 rounded-2xl bg-brand text-white font-bold">
              <Plus size={18} aria-hidden /> Membership
            </button>
          </div>
        )}
      </div>

      {offers.length === 0 ? (
        <div className="bg-white rounded-[24px] p-6 text-center text-muted flex flex-col items-center gap-2">
          <Gift size={28} aria-hidden />
          <p>No offers yet. Try a pack like <strong>5 haircuts for {loc().symbol}1,800</strong>, or a <strong>Gold membership</strong> with 10% off for a year.</p>
        </div>
      ) : (
        <ul className="bg-white rounded-[24px] divide-y divide-sand overflow-hidden">
          {offers.map((o) => (
            <li key={o.id} className={`flex items-center gap-3 px-4 py-3 ${o.active ? "" : "opacity-50"}`}>
              <span className={`size-11 rounded-xl grid place-items-center shrink-0 ${o.kind === "pack" ? "bg-brand-soft text-brand" : "bg-[#FFF4DC] text-[#8A5A00]"}`}>
                {o.kind === "pack" ? <Gift size={20} aria-hidden /> : <ShieldCheck size={20} aria-hidden />}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block font-bold truncate">{o.name}</span>
                <span className="block text-sm text-muted truncate">
                  {o.kind === "pack"
                    ? `${o.sessions} × ${services.find((s) => s.id === o.menu_item_id)?.name ?? "service"}`
                    : `${Number(o.discount_pct)}% off ${o.applies_to === "all" ? "everything" : "services"}`}
                  {` · ${money(o.price)} · ${o.valid_days} days`}
                </span>
              </span>
              <span className="text-xs font-bold rounded-full px-2.5 py-1 bg-track whitespace-nowrap">{sold[o.id] ?? 0} sold</span>
              {editable && (
                <button
                  aria-label={`Edit ${o.name}`}
                  onClick={() =>
                    setDraft({
                      id: o.id,
                      kind: o.kind,
                      name: o.name,
                      price: String(o.price),
                      valid_days: String(o.valid_days),
                      menu_item_id: o.menu_item_id ?? "",
                      sessions: o.sessions ? String(o.sessions) : "",
                      discount_pct: o.discount_pct ? String(Number(o.discount_pct)) : "",
                      applies_to: o.applies_to,
                      active: o.active,
                    })
                  }
                  className="size-10 grid place-items-center rounded-xl bg-track"
                >
                  <Pencil size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted -mt-2 px-1">
        To sell one, add it to a bill like any item (under <strong>Packages and memberships</strong>) with the client&apos;s phone number. When the bill is paid, it is added to the client.
      </p>

      <section className="rounded-[24px] bg-sidebar text-white p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-bold text-lg">
            <Star size={18} className="text-sidebar-accent" aria-hidden /> Loyalty points
          </h2>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" disabled={!can("settings")} checked={loy.on} onChange={(e) => setLoy({ ...loy, on: e.target.checked })} className="size-5 accent-brand" />
            On
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <label className="flex flex-col gap-1 font-semibold">
            Points for every {loc().symbol}100
            <input inputMode="decimal" disabled={!can("settings")} value={loy.earn_per_100} onChange={(e) => setLoy({ ...loy, earn_per_100: num(e.target.value) })} className={`${field} text-ink`} />
          </label>
          <label className="flex flex-col gap-1 font-semibold">
            1 point is worth ({loc().currency})
            <input inputMode="decimal" disabled={!can("settings")} value={loy.point_value} onChange={(e) => setLoy({ ...loy, point_value: num(e.target.value) })} className={`${field} text-ink`} />
          </label>
          <label className="flex flex-col gap-1 font-semibold">
            Use from (points)
            <input inputMode="numeric" disabled={!can("settings")} value={loy.min_redeem} onChange={(e) => setLoy({ ...loy, min_redeem: Math.round(num(e.target.value)) })} className={`${field} text-ink`} />
          </label>
          <label className="flex flex-col gap-1 font-semibold">
            Max part of a bill (%)
            <input inputMode="numeric" disabled={!can("settings")} value={loy.max_pct} onChange={(e) => setLoy({ ...loy, max_pct: Math.min(100, num(e.target.value)) })} className={`${field} text-ink`} />
          </label>
        </div>
        <p className="text-sm opacity-80">
          Example: a {loc().symbol}1,000 bill earns {example} points, worth {money(example * loy.point_value)} on a later visit. Points are given only when the client&apos;s phone is on the bill.
        </p>
        {can("settings") && (
          <button onClick={saveLoyalty} className="min-h-11 rounded-xl bg-white text-ink font-bold">
            Save points
          </button>
        )}
      </section>

      {draft && (
        <Sheet title={draft.id ? "Edit offer" : draft.kind === "pack" ? "New package" : "New membership"} onClose={() => setDraft(null)}>
          {!draft.id && (
            <div className="flex gap-1 p-1 rounded-2xl bg-track">
              {(["pack", "membership"] as const).map((k) => (
                <button key={k} onClick={() => setDraft({ ...(k === "pack" ? NEW_PACK : NEW_MEMBER), name: draft.name, price: draft.price })} className={`flex-1 min-h-10 rounded-xl text-sm font-bold ${draft.kind === k ? "bg-white shadow-sm" : "text-muted"}`}>
                  {k === "pack" ? "Package" : "Membership"}
                </button>
              ))}
            </div>
          )}
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Name
            <input value={draft.name} placeholder={draft.kind === "pack" ? "Haircut pack" : "Gold membership"} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={field} />
          </label>
          {draft.kind === "pack" ? (
            <div className="grid grid-cols-3 gap-3">
              <label className="col-span-2 flex flex-col gap-1 text-sm font-semibold">
                Service
                <select value={draft.menu_item_id} onChange={(e) => setDraft({ ...draft, menu_item_id: e.target.value })} className={field}>
                  <option value="">Choose…</option>
                  {services.map((s) => <option key={s.id} value={s.id}>{s.name} ({money(Number(s.price))})</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Times
                <input inputMode="numeric" value={draft.sessions} onChange={(e) => setDraft({ ...draft, sessions: e.target.value.replace(/\D/g, "").slice(0, 3) })} className={field} />
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Discount (%)
                <input inputMode="decimal" value={draft.discount_pct} onChange={(e) => setDraft({ ...draft, discount_pct: e.target.value.replace(/[^0-9.]/g, "") })} className={field} />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                On
                <select value={draft.applies_to} onChange={(e) => setDraft({ ...draft, applies_to: e.target.value as "services" | "all" })} className={field}>
                  <option value="services">Services only</option>
                  <option value="all">Services and products</option>
                </select>
              </label>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Price ({loc().currency})
              <input inputMode="decimal" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value.replace(/[^0-9.]/g, "") })} className={field} />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Valid for (days)
              <input inputMode="numeric" value={draft.valid_days} onChange={(e) => setDraft({ ...draft, valid_days: e.target.value.replace(/\D/g, "").slice(0, 4) })} className={field} />
            </label>
          </div>
          {draft.kind === "pack" && draft.menu_item_id && Number(draft.sessions) > 0 && Number(draft.price) > 0 && (
            <p className="text-sm text-muted">
              Normal price {money(Number(services.find((s) => s.id === draft.menu_item_id)?.price ?? 0) * Number(draft.sessions))} · client saves{" "}
              {money(Math.max(0, Number(services.find((s) => s.id === draft.menu_item_id)?.price ?? 0) * Number(draft.sessions) - Number(draft.price)))}
            </p>
          )}
          {draft.id && (
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} className="size-5 accent-brand" />
              On sale (clients who bought it keep it either way)
            </label>
          )}
          <button disabled={busy} onClick={saveOffer} className="min-h-12 rounded-2xl bg-brand text-white font-bold disabled:opacity-50">
            {busy ? "Saving…" : "Save"}
          </button>
        </Sheet>
      )}
    </div>
  );
}
