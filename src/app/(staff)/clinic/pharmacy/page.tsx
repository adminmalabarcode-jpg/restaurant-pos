"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Pill as PillIcon, Search } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { Page, PageHead, Pill, Tabs, btnLine, btnMain, card } from "@/components/clinic/ui";
import { todayIn, type RxLine } from "@/lib/clinic-data";
import type { MenuItem } from "@/lib/types";

type Batch = { id: string; item_id: string; batch_no: string; expiry: string; qty: number; mrp: number | null };
type Waiting = {
  id: string;
  created_at: string;
  rx: RxLine[];
  patient: { id: string; name: string; code: string; allergy: string } | null;
  doctor: { name: string } | null;
  token: { token: string } | null;
};
type Pick = { drug: string; dose: string; itemId: string; qty: number; outside: boolean };

const isMedicine = (i: MenuItem) => /^(30|33)/.test(i.hsn ?? "");

/** "1-0-1" for "5 days" → 10. Anything we cannot read → 1, which the pharmacist corrects. */
function qtyFromRx(r: RxLine) {
  const perDay = (r.dose.match(/^\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/) ?? []).slice(1).reduce((s, x) => s + Number(x), 0);
  const days = Number((r.days.match(/\d+/) ?? ["0"])[0]);
  const q = Math.ceil(perDay * days);
  return q > 0 ? q : 1;
}

export default function PharmacyPage() {
  const { can } = useStaff();
  const [tab, setTab] = useState<"rx" | "stock" | "expiring">("rx");
  if (!(can("pharmacy") || can("stock"))) {
    return (
      <Page>
        <PageHead title="Pharmacy" sub="You do not have permission to use the pharmacy." />
      </Page>
    );
  }
  return (
    <Page wide>
      <PageHead title="Pharmacy" sub="Prescriptions from today's consults arrive here. Batches go out earliest-expiry first; expired stock can't be given.">
        <Link href="/pos" className={btnLine}>Counter sale</Link>
        <Link href="/purchases/new" className={btnLine}>Stock in (purchase)</Link>
      </PageHead>
      <Tabs value={tab} onChange={setTab} label="Pharmacy" items={[["rx", "To dispense"], ["stock", "Stock and batches"], ["expiring", "Expiring"]]} />
      {tab === "rx" ? <Dispense /> : tab === "stock" ? <StockList /> : <Expiring />}
    </Page>
  );
}

function useMedicines() {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const [items, setItems] = useState<MenuItem[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const load = useCallback(async () => {
    const [{ data: its }, { data: bs }] = await Promise.all([
      supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id).order("name"),
      supabase.from("med_batches").select("id, item_id, batch_no, expiry, qty, mrp").eq("restaurant_id", restaurant.id).order("expiry"),
    ]);
    const withBatch = new Set(((bs ?? []) as Batch[]).map((b) => b.item_id));
    setItems(((its ?? []) as MenuItem[]).filter((i) => isMedicine(i) || withBatch.has(i.id)).map((i) => ({ ...i, price: Number(i.price), stock_qty: Number(i.stock_qty) })));
    setBatches(((bs ?? []) as Batch[]).map((b) => ({ ...b, qty: Number(b.qty) })));
  }, [supabase, restaurant.id]);
  useEffect(() => {
    load();
  }, [load]);
  return { items, batches, reload: load };
}

function Dispense() {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const { items, batches, reload } = useMedicines();
  const today = todayIn(restaurant.time_zone);
  const [waiting, setWaiting] = useState<Waiting[] | null>(null);
  const [open, setOpen] = useState<Waiting | null>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [busy, setBusy] = useState(false);

  const loadWaiting = useCallback(async () => {
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const { data } = await supabase
      .from("clinic_visits")
      .select("id, created_at, rx, patient:clinic_patients(id, name, code, allergy), doctor:clinic_doctors(name), token:clinic_tokens(token)")
      .eq("restaurant_id", restaurant.id)
      .is("dispensed_at", null)
      .gte("created_at", since)
      .order("created_at");
    setWaiting(((data ?? []) as unknown as Waiting[]).filter((v) => Array.isArray(v.rx) && v.rx.some((r) => r.drug?.trim())));
  }, [supabase, restaurant.id]);
  useEffect(() => {
    loadWaiting();
  }, [loadWaiting]);

  const usable = useCallback((itemId: string) => batches.filter((b) => b.item_id === itemId && b.expiry >= today && b.qty > 0), [batches, today]);
  const hasBatches = useCallback((itemId: string) => batches.some((b) => b.item_id === itemId), [batches]);
  const inStock = useCallback((itemId: string) => (hasBatches(itemId) ? usable(itemId).reduce((s, b) => s + b.qty, 0) : null), [hasBatches, usable]);

  function openVisit(v: Waiting) {
    setOpen(v);
    setPicks(
      v.rx
        .filter((r) => r.drug?.trim())
        .map((r) => {
          const name = r.drug.trim().toLowerCase();
          const item = items.find((i) => i.name.toLowerCase() === name) ?? items.find((i) => name.startsWith(i.name.split(" ")[0].toLowerCase()));
          const qty = qtyFromRx(r);
          const have = item ? inStock(item.id) : 0;
          return { drug: r.drug, dose: [r.dose, r.days, r.when].filter(Boolean).join(" · "), itemId: item?.id ?? "", qty, outside: !item || have === 0 };
        }),
    );
  }

  /** Which batches the server will take, earliest expiry first. */
  function plan(itemId: string, qty: number) {
    let left = qty;
    const out: { b: Batch; q: number }[] = [];
    for (const b of usable(itemId)) {
      if (left <= 0) break;
      const q = Math.min(b.qty, left);
      out.push({ b, q });
      left -= q;
    }
    return out;
  }

  const giving = picks.filter((p) => !p.outside && p.itemId && p.qty > 0);
  const amount = giving.reduce((s, p) => {
    const it = items.find((i) => i.id === p.itemId);
    if (!it) return s;
    const base = it.price * p.qty;
    return s + base + (base * Number(it.tax_rate ?? 0)) / 100;
  }, 0);

  async function give(separate: boolean) {
    if (!open) return;
    for (const p of giving) {
      const have = inStock(p.itemId);
      if (have !== null && have < p.qty) return toast(`Only ${have} of ${items.find((i) => i.id === p.itemId)?.name} in stock. Lower the quantity or mark it buying outside.`, "error");
    }
    setBusy(true);
    const { data, error } = await supabase.rpc("clinic_dispense", {
      p_visit: open.id,
      p_lines: giving.map((p) => ({ item_id: p.itemId, qty: p.qty })),
      p_outside: picks.filter((p) => p.outside).map((p) => p.drug),
      p_separate: separate,
    });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    const r = data as { bill_no: string | null };
    toast(giving.length ? `Medicines given · added to bill #${r.bill_no}` : "Marked as buying outside");
    setOpen(null);
    reload();
    loadWaiting();
  }

  return (
    <div className="flex flex-wrap gap-4 items-start">
      <section className={`${card} p-3 flex-[1_1_280px] max-w-sm flex flex-col gap-2`}>
        <div className="text-[11px] font-extrabold tracking-wider text-muted px-2 pt-1">WAITING FOR MEDICINES</div>
        {waiting === null ? (
          <p className="text-sm text-muted p-2">Loading…</p>
        ) : waiting.length === 0 ? (
          <p className="text-sm text-muted p-2">No prescriptions waiting. They appear here when a doctor saves a consult with medicines.</p>
        ) : (
          waiting.map((v) => (
            <button key={v.id} onClick={() => openVisit(v)} className={`text-left rounded-2xl px-3.5 py-3 ${open?.id === v.id ? "bg-[#fff1e6] ring-2 ring-[#f97316]" : "bg-sand"}`}>
              <div className="flex justify-between gap-2">
                <strong className="truncate">{v.patient?.name}</strong>
                {v.token && <span className="text-xs font-extrabold text-[#c2410c]">{v.token.token}</span>}
              </div>
              <div className="text-xs text-muted">{v.doctor?.name ?? "No doctor"} · {v.rx.filter((r) => r.drug?.trim()).length} medicines</div>
            </button>
          ))
        )}
      </section>

      <section className={`${card} flex-[999_1_560px] min-w-0 overflow-hidden`}>
        {!open ? (
          <div className="p-8 text-center text-sm text-muted">
            <PillIcon className="mx-auto mb-2" aria-hidden />
            Pick a patient on the left.
          </div>
        ) : (
          <>
            <div className="px-5 py-4 border-b border-line">
              <strong className="text-lg">Rx · {open.patient?.name}</strong>
              <div className="text-xs text-muted">{open.patient?.code} · {open.doctor?.name}</div>
              {open.patient?.allergy?.trim() && (
                <p role="alert" className="mt-2 rounded-xl bg-[#FDECEC] text-[#9b1c1c] px-3 py-2 text-sm font-bold flex gap-2">
                  <AlertTriangle size={16} aria-hidden /> Allergy: {open.patient.allergy}
                </p>
              )}
            </div>
            <ul className="divide-y divide-line">
              {picks.map((p, i) => {
                const item = items.find((x) => x.id === p.itemId);
                const have = p.itemId ? inStock(p.itemId) : 0;
                const pl = p.itemId && !p.outside && hasBatches(p.itemId) ? plan(p.itemId, p.qty) : [];
                const short = have !== null && p.qty > (have ?? 0);
                const set = (patch: Partial<Pick>) => setPicks(picks.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                return (
                  <li key={i} className={`px-5 py-3 flex flex-wrap gap-3 items-start ${p.outside ? "bg-[#fafaf8]" : ""}`}>
                    <div className="flex-1 min-w-[200px]">
                      <div className="font-semibold">{p.drug}</div>
                      <div className="text-xs text-muted">{p.dose}</div>
                      <select aria-label={`Medicine for ${p.drug}`} value={p.itemId} onChange={(e) => set({ itemId: e.target.value, outside: !e.target.value })} className="mt-1.5 text-xs rounded-lg border border-line px-1.5 py-1 bg-white max-w-full">
                        <option value="">Not in our pharmacy</option>
                        {items.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
                      </select>
                    </div>
                    <div className="w-48 text-xs">
                      {p.outside ? (
                        <span className="text-muted">Buying outside</span>
                      ) : !item ? null : have === null ? (
                        <span className="text-muted">No batches recorded</span>
                      ) : have === 0 ? (
                        <span className="font-bold text-[#9b1c1c]">Out of stock</span>
                      ) : (
                        <>
                          {pl.map(({ b, q }) => (
                            <div key={b.id}>{b.batch_no} · {q} <span className="text-muted">exp {b.expiry.slice(5, 7)}/{b.expiry.slice(0, 4)}</span></div>
                          ))}
                          <div className={short ? "font-bold text-[#9b1c1c]" : "text-muted"}>{have} in stock</div>
                        </>
                      )}
                    </div>
                    <input aria-label={`Quantity of ${p.drug}`} inputMode="numeric" disabled={p.outside} value={p.qty} onChange={(e) => set({ qty: Number(e.target.value.replace(/\D/g, "")) || 0 })} className="w-16 min-h-9 rounded-lg border border-line text-right px-2 disabled:opacity-40" />
                    <div className="w-20 text-right font-bold">{item && !p.outside ? money(item.price * p.qty * (1 + Number(item.tax_rate ?? 0) / 100)) : "—"}</div>
                    <label className="w-full flex items-center gap-2 text-xs text-muted">
                      <input type="checkbox" checked={p.outside} onChange={(e) => set({ outside: e.target.checked })} className="size-4 accent-[#f97316]" /> Buying outside
                    </label>
                  </li>
                );
              })}
            </ul>
            <div className="px-5 py-4 border-t border-line flex flex-wrap gap-2">
              <button disabled={busy} onClick={() => give(false)} className={`${btnMain} flex-1 min-h-12 rounded-full`}>
                {busy ? "Saving…" : giving.length ? `Give medicines · add ${money(amount)} to the bill` : "Done (all buying outside)"}
              </button>
              {giving.length > 0 && <button disabled={busy} onClick={() => give(true)} className={`${btnLine} min-h-12 rounded-full`}>Separate pharmacy bill</button>}
            </div>
            <p className="px-5 pb-4 text-xs text-muted">Quantity comes from dose × days and can be changed. Stock goes down from the batches shown as soon as medicines are given; payment is taken in Billing.</p>
          </>
        )}
      </section>
    </div>
  );
}

function StockList() {
  const { restaurant } = useStaff();
  const { items, batches } = useMedicines();
  const today = todayIn(restaurant.time_zone);
  const [q, setQ] = useState("");
  const shown = useMemo(() => items.filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase())), [items, q]);
  return (
    <section className={`${card} overflow-hidden`}>
      <label className="flex items-center gap-2 m-3 min-h-11 px-4 rounded-full bg-sand">
        <Search size={16} className="text-muted" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a medicine" className="flex-1 bg-transparent outline-none text-sm" aria-label="Find a medicine" />
      </label>
      {shown.length === 0 ? (
        <p className="p-6 text-sm text-muted">No medicines yet. Add them in Items (HSN 3004 etc.), then stock them in with a purchase.</p>
      ) : (
        <ul className="divide-y divide-line">
          {shown.map((i) => {
            const bs = batches.filter((b) => b.item_id === i.id && b.qty > 0);
            const good = bs.filter((b) => b.expiry >= today).reduce((s, b) => s + b.qty, 0);
            const low = i.reorder_level !== null && (bs.length ? good : i.stock_qty) <= Number(i.reorder_level);
            return (
              <li key={i.id} className="px-5 py-3 flex flex-wrap gap-3 items-start text-sm">
                <div className="flex-1 min-w-[200px]">
                  <div className="font-semibold">{i.name}</div>
                  <div className="text-xs text-muted">{money(i.price)} · {Number(i.tax_rate ?? 0)}% · HSN {i.hsn}</div>
                </div>
                <div className="flex flex-wrap gap-1.5 flex-[2_1_260px]">
                  {bs.length === 0 ? (
                    <span className="text-xs text-muted">No batches recorded</span>
                  ) : (
                    bs.map((b) => (
                      <Pill key={b.id} cls={b.expiry < today ? "bg-[#FDECEC] text-[#9b1c1c]" : "bg-sand text-ink-2"}>
                        {b.batch_no} · {b.qty} · exp {b.expiry.slice(5, 7)}/{b.expiry.slice(2, 4)}
                      </Pill>
                    ))
                  )}
                </div>
                <div className="w-28 text-right">
                  <div className="font-bold">{bs.length ? good : i.stock_qty} {i.unit}</div>
                  {low && <div className="text-xs font-bold text-[#c2410c]">Low stock</div>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Expiring() {
  const { restaurant } = useStaff();
  const { items, batches } = useMedicines();
  const today = todayIn(restaurant.time_zone);
  const soon = todayIn(restaurant.time_zone, 90);
  const list = batches.filter((b) => b.qty > 0 && b.expiry <= soon);
  const name = (id: string) => items.find((i) => i.id === id)?.name ?? "Medicine";
  return (
    <section className={`${card} overflow-hidden`}>
      {list.length === 0 ? (
        <p className="p-6 text-sm text-muted">Nothing expires in the next 90 days.</p>
      ) : (
        <ul className="divide-y divide-line">
          {list.map((b) => (
            <li key={b.id} className="px-5 py-3 flex items-center gap-3 text-sm">
              <span className="flex-1 min-w-0"><b>{name(b.item_id)}</b> <span className="text-muted">· batch {b.batch_no}</span></span>
              <span>{b.qty} left</span>
              <Pill cls={b.expiry < today ? "bg-[#FDECEC] text-[#9b1c1c]" : "bg-[#fff8e6] text-[#92400e]"}>
                {b.expiry < today ? "Expired · blocked" : "Expires"} {b.expiry.slice(8, 10)}/{b.expiry.slice(5, 7)}/{b.expiry.slice(0, 4)}
              </Pill>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
