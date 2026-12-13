"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { loc } from "@/lib/locale";
import { errorText, money } from "@/lib/format";
import type { Category, MenuItem } from "@/lib/types";

export interface Promo {
  id: string;
  restaurant_id: string;
  kind: "combo" | "custom";
  name: string;
  active: boolean;
  items: string[];
  combo_price: number | null;
  reward: "pct" | "amt" | "free" | null;
  value: number | null;
  free_item_id: string | null;
  scope: "all" | "category" | "items";
  category_id: string | null;
  scope_items: string[];
  min_bill: number;
  days: number[];
  time_from: string | null;
  time_to: string | null;
  starts_on: string | null;
  ends_on: string | null;
  audience: "all" | "new" | "members" | "birthday";
  per_client: "once" | "monthly" | "unlimited";
  staff_can_apply: boolean;
  show_online: boolean;
  created_at: string;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const AUDIENCE: Record<Promo["audience"], string> = { all: "Every client", new: "New clients only", members: "Members only", birthday: "Birthday month" };
const PER: Record<Promo["per_client"], string> = { once: "Once", monthly: "Once a month", unlimited: "No limit" };

export function promoRule(p: Promo, items: MenuItem[], cats: Category[]) {
  const nm = (id: string | null) => items.find((i) => i.id === id)?.name ?? "a service";
  const parts: string[] = [];
  if (p.kind === "custom") {
    const on = p.scope === "all" ? "all services" : p.scope === "category" ? (cats.find((c) => c.id === p.category_id)?.name ?? "a category") : `${p.scope_items.length} services`;
    parts.push(p.reward === "pct" ? `${Number(p.value)}% off ${on}` : p.reward === "amt" ? `${money(Number(p.value))} off ${on}` : `Free ${nm(p.free_item_id)}`);
    if (Number(p.min_bill) > 0) parts.push(`bill over ${money(Number(p.min_bill))}`);
  }
  if (p.days.length < 7) parts.push(p.days.map((d) => DAYS[d]).join(", "));
  if (p.time_from && p.time_to) parts.push(`${p.time_from.slice(0, 5)}–${p.time_to.slice(0, 5)}`);
  if (p.audience !== "all") parts.push(AUDIENCE[p.audience].toLowerCase());
  if (p.ends_on) parts.push(`till ${new Date(p.ends_on).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`);
  return parts.join(" · ");
}

interface Draft {
  id?: string;
  kind: "combo" | "custom";
  name: string;
  items: string[];
  combo_price: string;
  reward: "pct" | "amt" | "free";
  value: string;
  free_item_id: string;
  scope: "all" | "category" | "items";
  category_id: string;
  scope_items: string[];
  min_bill: string;
  days: number[];
  time_from: string;
  time_to: string;
  starts_on: string;
  ends_on: string;
  audience: Promo["audience"];
  per_client: Promo["per_client"];
  staff_can_apply: boolean;
  show_online: boolean;
  active: boolean;
}

export function draftOf(p: Promo | null, kind: "combo" | "custom"): Draft {
  if (!p)
    return {
      kind,
      name: "",
      items: [],
      combo_price: "",
      reward: "pct",
      value: "20",
      free_item_id: "",
      scope: "all",
      category_id: "",
      scope_items: [],
      min_bill: "",
      days: [0, 1, 2, 3, 4, 5, 6],
      time_from: "",
      time_to: "",
      starts_on: "",
      ends_on: "",
      audience: "all",
      per_client: "unlimited",
      staff_can_apply: true,
      show_online: true,
      active: true,
    };
  return {
    id: p.id,
    kind: p.kind,
    name: p.name,
    items: p.items,
    combo_price: p.combo_price === null ? "" : String(Number(p.combo_price)),
    reward: p.reward ?? "pct",
    value: p.value === null ? "" : String(Number(p.value)),
    free_item_id: p.free_item_id ?? "",
    scope: p.scope,
    category_id: p.category_id ?? "",
    scope_items: p.scope_items,
    min_bill: Number(p.min_bill) ? String(Number(p.min_bill)) : "",
    days: p.days,
    time_from: p.time_from?.slice(0, 5) ?? "",
    time_to: p.time_to?.slice(0, 5) ?? "",
    starts_on: p.starts_on ?? "",
    ends_on: p.ends_on ?? "",
    audience: p.audience,
    per_client: p.per_client,
    staff_can_apply: p.staff_can_apply,
    show_online: p.show_online,
    active: p.active,
  };
}

const field = "h-[46px] rounded-[14px] border border-[#E3DACE] px-3.5 text-sm bg-white w-full font-normal";
const lab = "flex flex-col gap-1.5 text-[13px] font-bold";

function Step({ n, title }: { n: number; title: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="size-7 rounded-[9px] bg-sidebar text-white grid place-items-center text-[13px] font-extrabold shrink-0">{n}</span>
      <span className="font-extrabold text-[15px]">{title}</span>
    </div>
  );
}

export function PromoBuilder({
  start,
  services,
  categories,
  onClose,
  onSaved,
}: {
  start: Draft;
  services: MenuItem[];
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const [d, setD] = useState<Draft>(start);
  const [busy, setBusy] = useState(false);
  const set = (x: Partial<Draft>) => setD((o) => ({ ...o, ...x }));
  const sym = loc().symbol;

  const picked = services.filter((s) => d.items.includes(s.id));
  const worth = picked.reduce((n, s) => n + Number(s.price), 0);
  const price = Number(d.combo_price) || 0;
  const quick = worth > 0 ? [0.85, 0.8, 0.75].map((f) => Math.round((worth * f) / 50) * 50) : [];

  const preview = useMemo(() => {
    if (d.kind === "combo") {
      return {
        tag: `COMBO · ${picked.length || 0} SERVICES`,
        title: d.name || "Your combo",
        what: picked.map((s) => s.name).join(" + ") || "Pick 2 or 3 services",
        price: price ? money(price) : "—",
        was: worth ? money(worth) : "",
        save: worth && price && worth > price ? `Save ${money(worth - price)}` : "",
      };
    }
    const v = Number(d.value) || 0;
    const big = d.reward === "pct" ? `${v}% off` : d.reward === "amt" ? `${money(v)} off` : "Free";
    const free = services.find((s) => s.id === d.free_item_id)?.name;
    return {
      tag: "OFFER",
      title: d.name || "Your offer",
      what: d.reward === "free" ? `Free ${free ?? "service"}` : `${big} ${d.scope === "all" ? "all services" : d.scope === "category" ? (categories.find((c) => c.id === d.category_id)?.name ?? "") : `${d.scope_items.length} services`}`,
      price: big,
      was: "",
      save: "",
    };
  }, [d, picked, price, worth, services, categories]);

  const rule = [
    d.days.length < 7 ? d.days.map((x) => DAYS[x]).join(", ") : "Every day",
    d.time_from && d.time_to ? `${d.time_from}–${d.time_to}` : "",
    d.kind === "custom" ? AUDIENCE[d.audience] : "",
    d.staff_can_apply ? "Any staff can apply" : "Owner or manager applies",
  ]
    .filter(Boolean)
    .join(" · ");

  async function save(active: boolean) {
    if (!d.name.trim()) return toast("Give it a name", "error");
    if (d.kind === "combo" && (d.items.length < 2 || d.items.length > 3)) return toast("Pick 2 or 3 services for the combo", "error");
    if (d.kind === "combo" && !(price > 0)) return toast("Enter the combo price", "error");
    if (d.kind === "combo" && price >= worth) return toast(`The combo price should be less than ${money(worth)}`, "error");
    if (d.kind === "custom" && d.reward !== "free" && !(Number(d.value) > 0)) return toast("Enter how much it takes off", "error");
    if (d.kind === "custom" && d.reward === "pct" && Number(d.value) > 100) return toast("Percent can't be over 100", "error");
    if (d.kind === "custom" && d.reward === "free" && !d.free_item_id) return toast("Choose the free service", "error");
    if (d.kind === "custom" && d.scope === "category" && !d.category_id) return toast("Choose the category", "error");
    if (d.kind === "custom" && d.scope === "items" && d.scope_items.length === 0) return toast("Pick at least one service", "error");
    if (d.days.length === 0) return toast("Pick at least one day", "error");
    if ((d.time_from && !d.time_to) || (!d.time_from && d.time_to)) return toast("Fill both times, or leave both empty", "error");
    if (d.starts_on && d.ends_on && d.ends_on < d.starts_on) return toast("The end date is before the start date", "error");
    setBusy(true);
    const row = {
      restaurant_id: restaurant.id,
      kind: d.kind,
      name: d.name.trim().slice(0, 60),
      active,
      items: d.kind === "combo" ? d.items : [],
      combo_price: d.kind === "combo" ? price : null,
      reward: d.kind === "custom" ? d.reward : null,
      value: d.kind === "custom" && d.reward !== "free" ? Number(d.value) : null,
      free_item_id: d.kind === "custom" && d.reward === "free" ? d.free_item_id : null,
      scope: d.scope,
      category_id: d.scope === "category" ? d.category_id : null,
      scope_items: d.scope === "items" ? d.scope_items : [],
      min_bill: Number(d.min_bill) || 0,
      days: d.days,
      time_from: d.time_from || null,
      time_to: d.time_to || null,
      starts_on: d.starts_on || null,
      ends_on: d.ends_on || null,
      audience: d.kind === "custom" ? d.audience : "all",
      per_client: d.kind === "custom" ? d.per_client : "unlimited",
      staff_can_apply: d.staff_can_apply,
      show_online: d.show_online,
    };
    const { error } = d.id ? await supabase.from("promos").update(row).eq("id", d.id) : await supabase.from("promos").insert(row);
    setBusy(false);
    if (error) return toast(errorText(error), "error", { title: "Not saved" });
    toast(active ? `${row.name} is live. Staff will see it on the bill.` : `${row.name} saved as a draft`, "ok", { title: d.id ? "Offer updated" : "Offer created" });
    onSaved();
  }

  async function remove() {
    if (!d.id) return;
    setBusy(true);
    const { error } = await supabase.from("promos").delete().eq("id", d.id);
    setBusy(false);
    if (error) return toast(errorText(error), "error", { title: "Not deleted" });
    toast(`${d.name} deleted`, "ok");
    onSaved();
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="mc-rise flex flex-wrap items-end justify-between gap-4">
        <div>
          <button type="button" onClick={onClose} className="flex items-center gap-1.5 text-sm font-bold text-muted mc-tap">
            <ArrowLeft size={16} aria-hidden /> Packages &amp; offers
          </button>
          <h1 className="font-display text-[34px] md:text-[40px] font-medium tracking-[-0.02em] leading-tight">{d.id ? "Edit" : "Create"}</h1>
        </div>
        {!d.id && (
          <div role="tablist" aria-label="What to create" className="flex gap-1 bg-white p-1 rounded-full border border-[#EAE2D7]">
            {(["combo", "custom"] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={d.kind === k} onClick={() => set({ kind: k })} className={`h-[38px] px-4 rounded-full text-[13px] font-bold transition-colors ${d.kind === k ? "bg-sidebar text-white" : ""}`}>
                {k === "combo" ? "Combo" : "Custom offer"}
              </button>
            ))}
          </div>
        )}
      </header>
      <p className="mc-rise text-sm text-ink-2 -mt-2">Only the owner and managers can create or change offers. Everyone else sees them in the bill and can apply them.</p>

      <div className="flex flex-wrap gap-5 items-start">
        <section aria-label="Details" className="mc-rise flex-[999_1_520px] min-w-0 flex flex-col gap-4">
          {d.kind === "combo" ? (
            <>
              <div className="bg-white border border-line rounded-[24px] p-5 flex flex-col gap-3.5">
                <Step n={1} title="Pick 2 or 3 services" />
                <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-2">
                  {services.map((s) => {
                    const on = d.items.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => set({ items: on ? d.items.filter((x) => x !== s.id) : d.items.length >= 3 ? d.items : [...d.items, s.id] })}
                        className={`flex items-center justify-between gap-2 text-left rounded-2xl border px-3.5 py-3 mc-tap transition-colors ${on ? "border-bright bg-[#fff4e8]" : "border-line bg-white"}`}
                      >
                        <span className="min-w-0">
                          <span className="block font-bold text-sm truncate">{s.name}</span>
                          <span className="block text-xs text-muted">
                            {money(Number(s.price))}
                            {s.duration_min ? ` · ${s.duration_min} min` : ""}
                          </span>
                        </span>
                        <span className={`size-6 rounded-full grid place-items-center shrink-0 ${on ? "bg-bright text-on-bright mc-pop" : "border border-line"}`}>{on && <Check size={14} aria-hidden />}</span>
                      </button>
                    );
                  })}
                </div>
                {d.items.length >= 3 && <p className="text-xs text-muted">Up to 3 services in one combo.</p>}
              </div>
              <div className="bg-white border border-line rounded-[24px] p-5 flex flex-col gap-3.5">
                <Step n={2} title="Name and price" />
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className={lab}>
                    Combo name
                    <input className={field} value={d.name} placeholder="Glow & go" onChange={(e) => set({ name: e.target.value })} />
                  </label>
                  <label className={lab}>
                    Combo price ({sym})
                    <input className={field} inputMode="decimal" value={d.combo_price} onChange={(e) => set({ combo_price: e.target.value.replace(/[^0-9.]/g, "") })} />
                  </label>
                </div>
                {quick.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted font-semibold">Quick price:</span>
                    {quick.map((q, i) => (
                      <button key={q} type="button" onClick={() => set({ combo_price: String(q) })} className="h-9 px-3 rounded-full border border-line bg-white font-bold mc-tap">
                        {money(q)} <span className="text-muted font-semibold">({[15, 20, 25][i]}% off)</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="bg-white border border-line rounded-[24px] p-5 flex flex-col gap-3.5">
                <Step n={1} title="What does the client get?" />
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ["pct", "%", "Percent off"],
                      ["amt", sym, "Amount off"],
                      ["free", "Free", "Free service"],
                    ] as const
                  ).map(([id, big, label]) => (
                    <button key={id} type="button" aria-pressed={d.reward === id} onClick={() => set({ reward: id })} className={`rounded-2xl border px-3 py-3 flex flex-col items-center gap-0.5 mc-tap ${d.reward === id ? "border-bright bg-[#fff4e8]" : "border-line bg-white"}`}>
                      <span className="font-display text-2xl">{big}</span>
                      <span className="text-xs font-bold">{label}</span>
                    </button>
                  ))}
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className={lab}>
                    Offer name
                    <input className={field} value={d.name} placeholder="Tuesday glow hours" onChange={(e) => set({ name: e.target.value })} />
                  </label>
                  {d.reward === "free" ? (
                    <label className={lab}>
                      Free service
                      <select className={field} value={d.free_item_id} onChange={(e) => set({ free_item_id: e.target.value })}>
                        <option value="">Choose…</option>
                        {services.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({money(Number(s.price))})
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <label className={lab}>
                      {d.reward === "pct" ? "Percent off" : `Amount off (${sym})`}
                      <input className={field} inputMode="decimal" value={d.value} onChange={(e) => set({ value: e.target.value.replace(/[^0-9.]/g, "") })} />
                    </label>
                  )}
                </div>
                {d.reward !== "free" && (
                  <div className="grid sm:grid-cols-2 gap-3">
                    <label className={lab}>
                      On which services
                      <select className={field} value={d.scope} onChange={(e) => set({ scope: e.target.value as Draft["scope"] })}>
                        <option value="all">All services</option>
                        <option value="category">One category</option>
                        <option value="items">Pick services…</option>
                      </select>
                    </label>
                    {d.scope === "category" ? (
                      <label className={lab}>
                        Category
                        <select className={field} value={d.category_id} onChange={(e) => set({ category_id: e.target.value })}>
                          <option value="">Choose…</option>
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <label className={lab}>
                        Bill at least ({sym}, optional)
                        <input className={field} inputMode="decimal" value={d.min_bill} onChange={(e) => set({ min_bill: e.target.value.replace(/[^0-9.]/g, "") })} />
                      </label>
                    )}
                  </div>
                )}
                {d.reward !== "free" && d.scope === "items" && (
                  <div className="flex flex-wrap gap-2">
                    {services.map((s) => {
                      const on = d.scope_items.includes(s.id);
                      return (
                        <button key={s.id} type="button" aria-pressed={on} onClick={() => set({ scope_items: on ? d.scope_items.filter((x) => x !== s.id) : [...d.scope_items, s.id] })} className={`h-9 px-3 rounded-full border text-sm font-bold mc-tap ${on ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"}`}>
                          {s.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="bg-white border border-line rounded-[24px] p-5 flex flex-col gap-3.5">
                <Step n={2} title="When and for whom" />
                <div className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-bold">Days</span>
                  <div className="grid grid-cols-7 gap-1.5">
                    {DAYS.map((l, i) => {
                      const on = d.days.includes(i);
                      return (
                        <button key={l} type="button" aria-pressed={on} onClick={() => set({ days: on ? d.days.filter((x) => x !== i) : [...d.days, i].sort() })} className={`h-10 rounded-xl text-[13px] font-bold mc-tap ${on ? "bg-sidebar text-white" : "bg-track"}`}>
                          {l}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <label className={lab}>
                    From time
                    <input type="time" className={field} value={d.time_from} onChange={(e) => set({ time_from: e.target.value })} />
                  </label>
                  <label className={lab}>
                    To time
                    <input type="time" className={field} value={d.time_to} onChange={(e) => set({ time_to: e.target.value })} />
                  </label>
                  <label className={lab}>
                    Starts
                    <input type="date" className={field} value={d.starts_on} onChange={(e) => set({ starts_on: e.target.value })} />
                  </label>
                  <label className={lab}>
                    Valid till
                    <input type="date" className={field} value={d.ends_on} onChange={(e) => set({ ends_on: e.target.value })} />
                  </label>
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className={lab}>
                    Who can use it
                    <select className={field} value={d.audience} onChange={(e) => set({ audience: e.target.value as Draft["audience"] })}>
                      {Object.entries(AUDIENCE).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={lab}>
                    Times per client
                    <select className={field} value={d.per_client} onChange={(e) => set({ per_client: e.target.value as Draft["per_client"] })}>
                      {Object.entries(PER).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            </>
          )}

          <div className="bg-white border border-line rounded-[24px] p-5 flex flex-col gap-3">
            <Step n={3} title="Who applies it" />
            <label className="flex items-center justify-between gap-3 text-sm font-semibold min-h-10">
              Staff can apply it without asking me
              <input type="checkbox" role="switch" checked={d.staff_can_apply} onChange={(e) => set({ staff_can_apply: e.target.checked })} className="size-5 accent-brand" />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm font-semibold min-h-10">
              Show it on the online booking page
              <input type="checkbox" role="switch" checked={d.show_online} onChange={(e) => set({ show_online: e.target.checked })} className="size-5 accent-brand" />
            </label>
          </div>

          <div className="flex flex-wrap gap-2.5">
            {d.id && (
              <button type="button" disabled={busy} onClick={remove} className="h-12 px-5 rounded-2xl border border-[#FCA5A5] text-[#B91C1C] font-bold bg-white disabled:opacity-50">
                Delete
              </button>
            )}
            <span className="flex-1" />
            <button type="button" disabled={busy} onClick={() => save(false)} className="h-12 px-5 rounded-2xl border border-line bg-white font-bold disabled:opacity-50 mc-tap">
              {d.id && !d.active ? "Save, keep off" : d.id ? "Switch off" : "Save as draft"}
            </button>
            <button type="button" disabled={busy} onClick={() => save(true)} className="h-12 px-6 rounded-2xl bg-brand text-white font-bold disabled:opacity-50 mc-tap">
              {busy ? "Saving…" : d.id ? "Save and keep live" : "Start the offer"}
            </button>
          </div>
        </section>

        <aside aria-label="Preview" className="flex-[1_1_320px] md:sticky md:top-6 flex flex-col gap-3">
          <span className="text-[11px] font-extrabold tracking-[.12em] text-muted">HOW CLIENTS AND STAFF SEE IT</span>
          <div className="relative overflow-hidden rounded-[26px] p-5 text-[#FFF7ED] flex flex-col gap-2.5 min-h-[210px] bg-[linear-gradient(135deg,#C2410C,#7C2D12)]">
            <span aria-hidden className="absolute -top-[40%] left-0 w-10 h-[200%] bg-white/15 animate-[mc-shine_3.6s_ease-in-out_infinite]" />
            <span className="self-start text-[11px] font-extrabold tracking-[.12em] px-2.5 py-1 rounded-full bg-white/20">{preview.tag}</span>
            <span className="font-display text-2xl leading-tight">{preview.title}</span>
            <span className="text-sm opacity-90">{preview.what}</span>
            <span className="mt-auto flex flex-wrap items-baseline gap-2.5">
              <span className="text-[28px] font-extrabold">{preview.price}</span>
              {preview.was && <span className="text-sm line-through opacity-70">{preview.was}</span>}
              {preview.save && <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-white text-ink">{preview.save}</span>}
            </span>
          </div>
          <div className="bg-white border border-line rounded-[22px] p-4 flex flex-col gap-2">
            <span className="text-[11px] font-extrabold tracking-[.12em] text-muted">IN THE BILL</span>
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#fff4e8] px-3 py-2.5">
              <span className="font-bold text-sm">{preview.title} fits this bill</span>
              <span className="h-9 px-3.5 rounded-xl bg-sidebar text-white text-sm font-bold grid place-items-center">Apply</span>
            </div>
            <span className="text-xs text-muted">{rule}</span>
          </div>
        </aside>
      </div>
    </div>
  );
}
