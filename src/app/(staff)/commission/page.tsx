"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Download, Percent, Printer } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { StylistAvatar } from "@/components/salon/StylistAvatar";
import { errorText, money } from "@/lib/format";
import { addDays, dayKey } from "@/lib/salon";
import type { Category, Stylist } from "@/lib/types";

interface Row {
  id: string;
  name: string;
  service_pct: number;
  product_pct: number;
  services: number;
  service_sales: number;
  product_sales: number;
  sales: number;
  commission: number;
  lines: { category: string; pct: number; qty: number; sales: number; commission: number; service: boolean }[];
}
interface Report {
  stylists: Row[];
  unassigned: number;
}

function monthRange(ym: string) {
  const from = `${ym}-01`;
  const [y, m] = ym.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { from, to: addDays(next, -1) };
}
function shiftMonth(ym: string, n: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const monthName = (ym: string) => new Date(`${ym}-01T12:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export default function CommissionPage() {
  const supabase = supabaseBrowser();
  const { restaurant, can } = useStaff();
  const { toast } = useNotify();
  const [ym, setYm] = useState(dayKey(new Date()).slice(0, 7));
  const [report, setReport] = useState<Report | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [rates, setRates] = useState(false);
  const [photos, setPhotos] = useState<Record<string, string | null>>({});
  useEffect(() => {
    supabase
      .from("stylists")
      .select("id, photo_url")
      .eq("restaurant_id", restaurant.id)
      .then(({ data }: { data: unknown }) => setPhotos(Object.fromEntries(((data ?? []) as { id: string; photo_url: string | null }[]).map((x) => [x.id, x.photo_url]))));
  }, [supabase, restaurant.id]);

  const load = useCallback(async () => {
    const { from, to } = monthRange(ym);
    setReport(null);
    const { data, error } = await supabase.rpc("commission_report", { p_restaurant: restaurant.id, p_from: from, p_to: to });
    if (error) return toast(errorText(error), "error");
    const r = data as Report;
    setReport({
      unassigned: Number(r.unassigned),
      stylists: r.stylists.map((s) => ({ ...s, services: Number(s.services), service_sales: Number(s.service_sales), product_sales: Number(s.product_sales), sales: Number(s.sales), commission: Number(s.commission) })),
    });
  }, [supabase, restaurant.id, ym, toast]);
  useEffect(() => {
    load();
  }, [load]);

  const total = report?.stylists.reduce((n, s) => n + s.sales, 0) ?? 0;
  const pay = report?.stylists.reduce((n, s) => n + s.commission, 0) ?? 0;
  const top = Math.max(1, ...(report?.stylists.map((s) => s.sales) ?? [1]));
  const thisMonth = dayKey(new Date()).slice(0, 7);

  function csv() {
    if (!report) return;
    const rows = [["Stylist", "Category", "Rate %", "Qty", "Sales (before GST)", "Commission"]];
    report.stylists.forEach((s) => s.lines.forEach((l) => rows.push([s.name, l.category, String(l.pct), String(Number(l.qty)), Number(l.sales).toFixed(2), Number(l.commission).toFixed(2)])));
    const blob = new Blob([rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `commission-${ym}.csv`;
    a.click();
  }

  return (
    <div className="p-4 md:p-6 flex flex-col gap-4 max-w-3xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Commission</h1>
          <p className="text-sm text-muted">On what clients paid, after discounts, before GST, less returns</p>
        </div>
        <div className="flex gap-2 no-print">
          {can("settings") && (
            <button onClick={() => setRates(true)} className="flex items-center gap-2 min-h-11 px-4 rounded-2xl bg-white border border-line font-bold">
              <Percent size={16} aria-hidden /> Rates
            </button>
          )}
          <button onClick={csv} aria-label="Download CSV" className="size-11 grid place-items-center rounded-2xl bg-white border border-line">
            <Download size={18} />
          </button>
          <button onClick={() => window.print()} aria-label="Print" className="size-11 grid place-items-center rounded-2xl bg-white border border-line">
            <Printer size={18} />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button aria-label="Previous month" onClick={() => setYm(shiftMonth(ym, -1))} className="no-print size-10 grid place-items-center rounded-xl bg-white border border-line">
          <ChevronLeft size={18} />
        </button>
        <span className="flex-1 text-center font-bold">{monthName(ym)}</span>
        <button aria-label="Next month" disabled={ym >= thisMonth} onClick={() => setYm(shiftMonth(ym, 1))} className="no-print size-10 grid place-items-center rounded-xl bg-white border border-line disabled:opacity-40">
          <ChevronRight size={18} />
        </button>
      </div>

      <div className="rounded-3xl bg-sidebar text-white p-5 grid grid-cols-2 gap-4">
        <div>
          <div className="text-xs font-semibold opacity-70">Sales by stylists</div>
          <div className="text-2xl font-extrabold">{money(total)}</div>
        </div>
        <div className="text-right">
          <div className="text-xs font-semibold opacity-70">To pay stylists</div>
          <div className="text-2xl font-extrabold text-sidebar-accent">{money(pay)}</div>
        </div>
      </div>

      {!report ? (
        <p className="text-muted text-center py-6">Loading…</p>
      ) : report.stylists.length === 0 ? (
        <p className="bg-white border border-line rounded-2xl p-6 text-center text-muted">No stylists yet. Add them in Settings.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {report.stylists.map((s, i) => (
            <li key={s.id} className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-3">
              <button onClick={() => setOpen(open === s.id ? null : s.id)} aria-expanded={open === s.id} className="flex items-center gap-3 text-left">
                <StylistAvatar name={s.name} photo={photos[s.id]} size={44} />
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-2 font-extrabold">
                    {s.name}
                    {i === 0 && s.sales > 0 && <span className="text-[10px] font-bold rounded-full px-2 py-0.5 bg-[#FFF4DC] text-[#8A5A00]">Top</span>}
                  </span>
                  <span className="block text-xs text-muted">
                    {Number(s.services)} service{Number(s.services) === 1 ? "" : "s"} · {Number(s.service_pct)}% services{Number(s.product_pct) ? ` · ${Number(s.product_pct)}% products` : ""}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block text-xs text-muted">Commission</span>
                  <span className="block text-lg font-extrabold text-brand">{money(s.commission)}</span>
                </span>
                <ChevronDown size={18} className={`text-muted transition ${open === s.id ? "rotate-180" : ""}`} aria-hidden />
              </button>
              <div className="flex items-center gap-3">
                <div className="flex-1 h-2 rounded-full bg-track overflow-hidden">
                  <div className="h-full rounded-full bg-brand" style={{ width: `${(s.sales / top) * 100}%` }} />
                </div>
                <span className="text-sm font-bold w-24 text-right">{money(s.sales)}</span>
              </div>
              {open === s.id && (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted">
                      <th className="font-semibold py-1">Category</th>
                      <th className="font-semibold py-1 text-right">Qty</th>
                      <th className="font-semibold py-1 text-right">Sales</th>
                      <th className="font-semibold py-1 text-right">Rate</th>
                      <th className="font-semibold py-1 text-right">Commission</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.lines.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-2 text-muted">Nothing this month.</td>
                      </tr>
                    )}
                    {s.lines.map((l, j) => (
                      <tr key={j} className="border-t border-line">
                        <td className="py-1.5">{l.category}{l.service ? "" : " (products)"}</td>
                        <td className="py-1.5 text-right">{Number(l.qty)}</td>
                        <td className="py-1.5 text-right">{money(Number(l.sales))}</td>
                        <td className="py-1.5 text-right">{Number(l.pct)}%</td>
                        <td className="py-1.5 text-right font-bold">{money(Number(l.commission))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </li>
          ))}
        </ul>
      )}
      {report && report.unassigned > 0 && (
        <p className="text-sm text-muted px-1">
          Services worth {money(report.unassigned)} this month have no stylist on the bill, so they earn no commission. Choose the stylist on each line when billing.
        </p>
      )}

      {rates && (
        <RatesSheet
          onClose={() => setRates(false)}
          onSaved={() => {
            setRates(false);
            load();
          }}
        />
      )}
    </div>
  );
}

function RatesSheet({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const [stylists, setStylists] = useState<Stylist[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [base, setBase] = useState<Record<string, { s: string; p: string }>>({});
  const [over, setOver] = useState<Record<string, string>>({}); // `${stylist}:${category}` → pct ("" = base)
  const [who, setWho] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const [s, c, r] = await Promise.all([
        supabase.from("stylists").select("*").eq("restaurant_id", restaurant.id).eq("active", true).order("sort").order("name"),
        supabase.from("categories").select("*").eq("restaurant_id", restaurant.id).order("sort"),
        supabase.from("commission_rates").select("stylist_id, category_id, pct").eq("restaurant_id", restaurant.id),
      ]);
      const st = (s.data ?? []) as Stylist[];
      setStylists(st);
      setWho(st[0]?.id ?? "");
      setCats(((c.data ?? []) as Category[]).filter((x) => x.name !== "Packages and memberships"));
      setBase(Object.fromEntries(st.map((x) => [x.id, { s: String(Number(x.service_pct ?? 0)), p: String(Number(x.product_pct ?? 0)) }])));
      setOver(Object.fromEntries(((r.data ?? []) as { stylist_id: string; category_id: string; pct: number }[]).map((x) => [`${x.stylist_id}:${x.category_id}`, String(Number(x.pct))])));
    })();
  }, [supabase, restaurant.id]);

  const pct = (v: string) => v.replace(/[^0-9.]/g, "").slice(0, 5);
  const ok = (v: string) => v === "" || (Number(v) >= 0 && Number(v) <= 100);

  async function save() {
    if (Object.values(base).some((b) => !ok(b.s) || !ok(b.p)) || Object.values(over).some((v) => !ok(v))) return toast("Rates must be between 0 and 100.", "error");
    setBusy(true);
    try {
      for (const s of stylists) {
        const b = base[s.id];
        const { error } = await supabase.from("stylists").update({ service_pct: Number(b?.s || 0), product_pct: Number(b?.p || 0) }).eq("id", s.id);
        if (error) throw error;
      }
      const keep = Object.entries(over).filter(([, v]) => v !== "");
      const { error: dErr } = await supabase.from("commission_rates").delete().eq("restaurant_id", restaurant.id);
      if (dErr) throw dErr;
      if (keep.length) {
        const { error } = await supabase.from("commission_rates").insert(
          keep.map(([k, v]) => {
            const [stylist_id, category_id] = k.split(":");
            return { restaurant_id: restaurant.id, stylist_id, category_id, pct: Number(v) };
          }),
        );
        if (error) throw error;
      }
      toast("Commission rates saved");
      onSaved();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const field = "min-h-11 w-full rounded-xl border border-line px-3 font-normal bg-white";
  const b = base[who];

  return (
    <Sheet title="Commission rates" onClose={onClose}>
      <div className="flex flex-wrap gap-2">
        {stylists.map((s) => (
          <button key={s.id} aria-pressed={who === s.id} onClick={() => setWho(s.id)} className={`min-h-10 px-4 rounded-full text-sm font-bold ${who === s.id ? "bg-brand text-white" : "bg-track"}`}>
            {s.name}
          </button>
        ))}
      </div>
      {b && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Services %
              <input inputMode="decimal" value={b.s} onChange={(e) => setBase({ ...base, [who]: { ...b, s: pct(e.target.value) } })} className={field} />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Products %
              <input inputMode="decimal" value={b.p} onChange={(e) => setBase({ ...base, [who]: { ...b, p: pct(e.target.value) } })} className={field} />
            </label>
          </div>
          {cats.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold">Different % for a category (optional)</span>
              <ul className="flex flex-col gap-1.5">
                {cats.map((c) => {
                  const k = `${who}:${c.id}`;
                  return (
                    <li key={c.id} className="flex items-center gap-3">
                      <span className="flex-1 text-sm">{c.name}</span>
                      <input inputMode="decimal" aria-label={`${c.name} %`} placeholder={`${b.s || 0}`} value={over[k] ?? ""} onChange={(e) => setOver({ ...over, [k]: pct(e.target.value) })} className="w-20 min-h-10 rounded-xl border border-line px-2 text-center" />
                      <span className="text-sm text-muted">%</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      )}
      <button disabled={busy || stylists.length === 0} onClick={save} className="min-h-12 rounded-2xl bg-brand text-white font-bold disabled:opacity-50">
        {busy ? "Saving…" : "Save rates"}
      </button>
    </Sheet>
  );
}
