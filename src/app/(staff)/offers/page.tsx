"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { loc } from "@/lib/locale";
import { Gift, Pencil, Plus, ShieldCheck, Sparkles, Star } from "lucide-react";
import { PromoBuilder, draftOf, promoRule, type Promo } from "@/components/offers/PromoBuilder";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { errorText, money } from "@/lib/format";
import type { Category, LoyaltySettings, MenuItem, Offer } from "@/lib/types";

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

type Tab = "combo" | "custom" | "packs" | "mem" | "points";

export default function OffersPage() {
  const supabase = supabaseBrowser();
  const { restaurant, settings, updateSettings, can, role } = useStaff();
  const { toast } = useNotify();
  const editable = can("menu");
  const [offers, setOffers] = useState<Offer[]>([]);
  const [sold, setSold] = useState<Record<string, number>>({});
  const [services, setServices] = useState<MenuItem[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loy, setLoy] = useState<LoyaltySettings>(settings.loyalty);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("combo");
  const [promos, setPromos] = useState<Promo[]>([]);
  const [promoUses, setPromoUses] = useState<Record<string, number>>({});
  const [cats, setCats] = useState<Category[]>([]);
  const [builder, setBuilder] = useState<ReturnType<typeof draftOf> | null>(null);
  const manager = role === "owner" || role === "manager";

  const load = useCallback(async () => {
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
    const [o, c, m, pr, ct, us] = await Promise.all([
      supabase.from("offers").select("*").eq("restaurant_id", restaurant.id).order("created_at"),
      supabase.from("client_offers").select("offer_id, status").eq("restaurant_id", restaurant.id),
      supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id).order("sort"),
      supabase.from("promos").select("*").eq("restaurant_id", restaurant.id).order("created_at", { ascending: false }),
      supabase.from("categories").select("*").eq("restaurant_id", restaurant.id).order("sort"),
      supabase.from("orders").select("promo_id").eq("restaurant_id", restaurant.id).eq("status", "settled").not("promo_id", "is", null).gte("settled_at", monthStart),
    ]);
    setPromos(((pr.data ?? []) as Promo[]).map((x) => ({ ...x, combo_price: x.combo_price === null ? null : Number(x.combo_price), value: x.value === null ? null : Number(x.value) })));
    setCats((ct.data ?? []) as Category[]);
    const u: Record<string, number> = {};
    ((us.data ?? []) as { promo_id: string }[]).forEach((r) => (u[r.promo_id] = (u[r.promo_id] ?? 0) + 1));
    setPromoUses(u);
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

  if (builder)
    return (
      <div className="px-4 md:px-9 pt-4 md:pt-8 pb-28 md:pb-12 w-full">
        <PromoBuilder
          start={builder}
          services={services}
          categories={cats}
          onClose={() => setBuilder(null)}
          onSaved={() => {
            setBuilder(null);
            load();
          }}
        />
      </div>
    );

  const combos = promos.filter((p) => p.kind === "combo");
  const customs = promos.filter((p) => p.kind === "custom");
  const packs = offers.filter((o) => o.kind === "pack");
  const mems = offers.filter((o) => o.kind === "membership");
  const priceOf = (id: string | null) => Number(services.find((s) => s.id === id)?.price ?? 0);
  const nameOf = (id: string | null) => services.find((s) => s.id === id)?.name ?? "service";
  const TABS: { id: Tab; label: string; n?: number }[] = [
    { id: "combo", label: "Combos", n: combos.length },
    { id: "custom", label: "Offers", n: customs.length },
    { id: "packs", label: "Packages", n: packs.length },
    { id: "mem", label: "Members", n: mems.length },
    { id: "points", label: "Points" },
  ];
  const addLabel = tab === "combo" ? "Make a combo" : tab === "custom" ? "New offer" : tab === "packs" ? "New package" : tab === "mem" ? "New membership" : "";
  function add() {
    if (tab === "combo" || tab === "custom") setBuilder(draftOf(null, tab));
    else if (tab === "packs") setDraft({ ...NEW_PACK });
    else if (tab === "mem") setDraft({ ...NEW_MEMBER });
  }
  const canAdd = tab === "combo" || tab === "custom" ? manager : tab === "points" ? false : editable;
  const editPack = (o: Offer) =>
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
    });
  const GRADS = ["linear-gradient(135deg,#C2410C,#7C2D12)", "linear-gradient(135deg,#9D174D,#4C0519)", "linear-gradient(135deg,#3730A3,#1E1B4B)", "linear-gradient(135deg,#0F766E,#134E4A)"];
  const TINTS = [
    ["#FFF4E8", "#C2410C"],
    ["#FCE7F3", "#BE185D"],
    ["#E0E7FF", "#3730A3"],
    ["#DCFCE7", "#15803D"],
  ];

  return (
    <div className="px-4 md:px-9 pt-4 md:pt-8 pb-28 md:pb-12 flex flex-col gap-5 w-full">
      <header className="mc-rise flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] md:text-[40px] font-medium tracking-[-0.02em] leading-tight">Packages &amp; offers</h1>
          <p className="text-sm text-ink-2 mt-1">Combos, offers, packages and points that bring clients back</p>
        </div>
        {canAdd && addLabel && (
          <button onClick={add} className="h-[46px] px-[18px] rounded-2xl bg-brand text-white font-bold text-sm flex items-center gap-2 mc-tap">
            <Plus size={18} aria-hidden /> {addLabel}
          </button>
        )}
      </header>

      <div role="tablist" aria-label="Kind" className="mc-rise grid grid-cols-5 gap-1 bg-white p-1 rounded-[20px] md:rounded-full border border-[#EAE2D7] md:self-start">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`min-h-[38px] px-2 md:px-4 rounded-2xl md:rounded-full text-[12px] md:text-[13px] font-bold transition-colors ${tab === t.id ? "bg-sidebar text-white" : ""}`}>
            {t.label}
            {t.n ? <span className={`ml-1 ${tab === t.id ? "opacity-70" : "text-muted"}`}>{t.n}</span> : null}
          </button>
        ))}
      </div>

      {(tab === "combo" || tab === "custom") && !manager && (
        <p className="text-sm text-ink-2 -mt-1">The owner and managers make these. You&apos;ll see the ones that fit when you take payment on a bill.</p>
      )}

      {tab === "combo" && (
        <section aria-label="Combos" className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
          {combos.map((c, i) => {
            const worth = c.items.reduce((n, id) => n + priceOf(id), 0);
            const save = Math.max(0, worth - Number(c.combo_price));
            return (
              <article key={c.id} style={{ background: GRADS[i % GRADS.length], animationDelay: `${i * 0.04}s` }} className={`mc-rise mc-lift relative overflow-hidden rounded-[26px] p-5 text-[#FFF7ED] flex flex-col gap-2.5 min-h-[220px] ${c.active ? "" : "opacity-60"}`}>
                <span aria-hidden className="absolute -top-[40%] left-0 w-10 h-[200%] bg-white/15 animate-[mc-shine_3.6s_ease-in-out_infinite]" />
                <span className="flex justify-between items-center gap-2">
                  <span className="text-[11px] font-extrabold tracking-[.12em] px-2.5 py-1 rounded-full bg-white/20">COMBO · {c.items.length} SERVICES</span>
                  <span className={`text-xs font-extrabold ${c.active ? "text-[#86EFAC]" : "text-white/70"}`}>{c.active ? "Live" : "Off"}</span>
                </span>
                <span className="font-display text-2xl leading-tight">{c.name}</span>
                <span className="flex flex-wrap gap-1.5">
                  {c.items.map((id) => (
                    <span key={id} className="text-xs font-bold px-2.5 py-1 rounded-full bg-white/15">
                      {nameOf(id)}
                    </span>
                  ))}
                </span>
                <span className="mt-auto flex flex-wrap items-baseline gap-2.5">
                  <span className="text-[28px] font-extrabold">{money(Number(c.combo_price))}</span>
                  {worth > 0 && <span className="text-sm line-through opacity-70">{money(worth)}</span>}
                  {save > 0 && <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-white text-ink">Save {money(save)}</span>}
                </span>
                <span className="flex items-center justify-between gap-2 text-xs">
                  <span className="opacity-85">{promoUses[c.id] ?? 0} used this month{promoRule(c, services, cats) ? ` · ${promoRule(c, services, cats)}` : ""}</span>
                  {manager && (
                    <button onClick={() => setBuilder(draftOf(c, "combo"))} className="relative h-9 px-3 rounded-xl bg-white/20 font-bold text-white mc-tap">
                      Edit
                    </button>
                  )}
                </span>
              </article>
            );
          })}
          {manager && (
            <button onClick={() => setBuilder(draftOf(null, "combo"))} className="mc-lift min-h-[220px] rounded-[26px] border-2 border-dashed border-[#D9CEC0] flex flex-col items-center justify-center gap-2.5 font-bold text-muted">
              <span className="size-[52px] rounded-[18px] bg-white grid place-items-center">
                <Plus size={22} aria-hidden />
              </span>
              Make a combo
            </button>
          )}
          {!manager && combos.length === 0 && <p className="text-muted">No combos yet.</p>}
        </section>
      )}

      {tab === "custom" && (
        <section aria-label="Custom offers" className="mc-rise bg-white border border-line rounded-[26px] px-5 py-2">
          {customs.length === 0 && (
            <div className="py-8 text-center text-muted flex flex-col items-center gap-2">
              <Sparkles size={26} aria-hidden />
              <p>No offers yet. Try <strong>20% off skin services on Tuesdays</strong>, or <strong>a free blow dry on a client&apos;s birthday month</strong>.</p>
            </div>
          )}
          {customs.map((o, i) => {
            const [bg, fg] = TINTS[i % TINTS.length];
            const badge = o.reward === "pct" ? `${Number(o.value)}%` : o.reward === "amt" ? money(Number(o.value)) : "Free";
            const ended = o.ends_on && o.ends_on < new Date().toISOString().slice(0, 10);
            const state = !o.active ? ["Off", "#F1EBE2", "#5C5248"] : ended ? ["Ended", "#FDECEC", "#B91C1C"] : ["Live", "#DCFCE7", "#15803D"];
            return (
              <div key={o.id} className={`flex items-center gap-3.5 py-3.5 flex-wrap ${i ? "border-t border-line" : ""}`}>
                <span style={{ background: bg, color: fg }} className="size-[52px] rounded-2xl grid place-items-center font-extrabold text-[15px] shrink-0">
                  {badge}
                </span>
                <span className="flex-[1_1_200px] min-w-0">
                  <span className="block font-extrabold text-[15px]">{o.name}</span>
                  <span className="block text-[13px] text-ink-2">{promoRule(o, services, cats)}</span>
                </span>
                <span className="text-xs text-muted min-w-[110px]">{promoUses[o.id] ?? 0} used this month</span>
                <span style={{ background: state[1], color: state[2] }} className="text-xs font-extrabold px-2.5 py-1 rounded-full">
                  {state[0]}
                </span>
                {manager && (
                  <button onClick={() => setBuilder(draftOf(o, "custom"))} className="h-9 px-3 rounded-[11px] border border-[#E3DACE] font-bold text-xs mc-tap">
                    Edit
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}

      {(tab === "packs" || tab === "mem") && (
        <>
          {(tab === "packs" ? packs : mems).length === 0 ? (
            <div className="bg-white rounded-[24px] border border-line p-6 text-center text-muted flex flex-col items-center gap-2">
              <Gift size={28} aria-hidden />
              <p>
                {tab === "packs" ? (
                  <>
                    No packages yet. Try <strong>5 haircuts for {loc().symbol}1,800</strong>.
                  </>
                ) : (
                  <>
                    No memberships yet. Try a <strong>Gold membership</strong> with 10% off for a year.
                  </>
                )}
              </p>
            </div>
          ) : (
            <section aria-label={tab === "packs" ? "Packages" : "Memberships"} className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-4">
              {(tab === "packs" ? packs : mems).map((o, i) => {
                const [bg, fg] = o.kind === "pack" ? TINTS[i % TINTS.length] : ["#FEF3C7", "#8A5A00"];
                const worth = o.kind === "pack" ? priceOf(o.menu_item_id) * Number(o.sessions ?? 0) : 0;
                return (
                  <article key={o.id} style={{ animationDelay: `${i * 0.04}s` }} className={`mc-rise mc-lift bg-white border border-line rounded-[26px] overflow-hidden flex flex-col ${o.active ? "" : "opacity-60"}`}>
                    <div style={{ background: bg }} className="p-[18px] flex flex-col gap-1.5">
                      <span style={{ color: fg }} className="text-xs font-extrabold tracking-[.1em] flex items-center gap-1.5">
                        {o.kind === "pack" ? `${o.sessions} SESSIONS · ${nameOf(o.menu_item_id).toUpperCase()}` : (
                          <>
                            <ShieldCheck size={14} aria-hidden /> MEMBERSHIP
                          </>
                        )}
                      </span>
                      <span className="font-display text-2xl leading-tight">{o.name}</span>
                      <span className="flex items-baseline gap-2 flex-wrap">
                        <span className="text-[26px] font-extrabold">{money(o.price)}</span>
                        {worth > o.price && <span className="text-[13px] line-through text-muted">{money(worth)}</span>}
                        {worth > o.price && (
                          <span style={{ color: fg }} className="text-xs font-extrabold px-2 py-0.5 rounded-full bg-white">
                            Save {money(worth - o.price)}
                          </span>
                        )}
                        {o.kind === "membership" && (
                          <span style={{ color: fg }} className="text-xs font-extrabold px-2 py-0.5 rounded-full bg-white">
                            {Number(o.discount_pct)}% off {o.applies_to === "all" ? "everything" : "services"}
                          </span>
                        )}
                      </span>
                    </div>
                    <div aria-hidden className="relative border-t-2 border-dashed border-[#EAE2D7] mx-3.5">
                      <span className="absolute -left-[26px] -top-2.5 size-5 rounded-full bg-sand" />
                      <span className="absolute -right-[26px] -top-2.5 size-5 rounded-full bg-sand" />
                    </div>
                    <div className="p-[18px] pt-4 flex flex-col gap-2.5">
                      <div className="flex justify-between text-[13px]">
                        <span className="text-ink-2">Clients who bought it</span>
                        <strong>{sold[o.id] ?? 0}</strong>
                      </div>
                      <div className="h-2 rounded-full bg-track overflow-hidden">
                        <div style={{ width: `${Math.min(100, ((sold[o.id] ?? 0) / Math.max(1, ...offers.map((x) => sold[x.id] ?? 0))) * 100)}%`, background: fg }} className="h-full rounded-full animate-[mc-bar_1s_ease_both]" />
                      </div>
                      <div className="text-xs text-muted">Valid {o.valid_days} days{o.active ? "" : " · not on sale"}</div>
                      <div className="flex gap-2">
                        {editable && (
                          <button onClick={() => editPack(o)} className="flex-1 h-[42px] rounded-[13px] border border-[#E3DACE] bg-white font-bold text-[13px] flex items-center justify-center gap-1.5 mc-tap">
                            <Pencil size={14} aria-hidden /> Edit
                          </button>
                        )}
                        <Link href="/pos" className="flex-1 h-[42px] rounded-[13px] bg-sidebar text-white font-bold text-[13px] grid place-items-center mc-tap">
                          Sell to a client
                        </Link>
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>
          )}
          <p className="text-sm text-muted px-1">
            To sell one, open a new bill, add the client&apos;s phone and pick it under <strong>Packages and memberships</strong>. When the bill is paid, it is added to the client.
          </p>
        </>
      )}

      {tab === "points" && (
      <section className="mc-rise rounded-[26px] bg-sidebar text-white p-5 md:p-6 flex flex-col gap-4 max-w-3xl">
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
          <button onClick={saveLoyalty} className="min-h-11 rounded-xl bg-white text-ink font-bold mc-tap">
            Save points
          </button>
        )}
      </section>
      )}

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
