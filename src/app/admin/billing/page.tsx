"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Banknote, CircleAlert, CreditCard, FileText, FlaskConical, Pencil, Plus, Receipt, Settings2, Wallet } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useAdmin } from "@/components/admin/AdminContext";
import { Card, CardTitle, PageHeader, StatCard, TypeIcon, btnGhost, btnPrimary, btnSoft, inputCls } from "@/components/admin/ui";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { errorText, timeAgo } from "@/lib/format";
import { METHOD_LABEL, price, type SaasPlan } from "@/lib/billing";
import type { BusinessType } from "@/lib/types";

type Biz = {
  restaurant_id: string; name: string; business_type: BusinessType; country: string; status: string; valid_until: string | null;
  plan_id: string | null; plan_name: string | null; plan_cycle: string | null; last_paid_at: string | null; last_total: number | null;
  currency: string | null; paid_total: number; open_due: boolean;
};
type Inv = {
  id: string; invoice_no: string | null; restaurant_id: string; business: string; plan_name: string; cycle: string; currency: string;
  total: number; status: string; method: string | null; reference: string | null; paid_at: string | null; created_at: string; period_end: string | null;
};
type Ev = { at: string; event: string; ref: string | null; result: string };
type Rzp = { configured: boolean; test: boolean; keyId: string | null; webhook: boolean; token: boolean };
type Seller = { billing_name: string; billing_address: string; billing_gstin: string; billing_state_code: string; billing_email: string; invoice_prefix: string };

const TABS = [
  { key: "biz", label: "Businesses" },
  { key: "payments", label: "Payments" },
  { key: "plans", label: "Plans" },
  { key: "setup", label: "Setup" },
] as const;

const days = (iso: string | null) => (iso ? Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000) : null);

export default function AdminBilling() {
  const supabase = supabaseBrowser();
  const { role } = useAdmin();
  const { toast } = useNotify();
  const owner = role === "owner";
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("biz");
  const [biz, setBiz] = useState<Biz[]>([]);
  const [inv, setInv] = useState<Inv[]>([]);
  const [plans, setPlans] = useState<SaasPlan[]>([]);
  const [recording, setRecording] = useState<Biz | null>(null);
  const [editing, setEditing] = useState<Partial<SaasPlan> | null>(null);

  const load = useCallback(async () => {
    const [b, i, p] = await Promise.all([
      supabase.rpc("admin_billing_overview"),
      supabase.rpc("admin_billing_invoices", { p_rid: null, p_limit: 300 }),
      supabase.from("saas_plans").select("*").order("country").order("sort"),
    ]);
    if (b.error) toast(errorText(b.error), "error");
    setBiz((b.data ?? []) as Biz[]);
    setInv((i.data ?? []) as Inv[]);
    setPlans((p.data ?? []) as SaasPlan[]);
  }, [supabase, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const stats = useMemo(() => {
    const now = Date.now();
    const monthAgo = now - 30 * 86_400_000;
    const paid = inv.filter((x) => x.status === "paid");
    const inr30 = paid.filter((x) => x.currency === "INR" && x.paid_at && new Date(x.paid_at).getTime() > monthAgo).reduce((a, x) => a + Number(x.total), 0);
    const aed30 = paid.filter((x) => x.currency === "AED" && x.paid_at && new Date(x.paid_at).getTime() > monthAgo).reduce((a, x) => a + Number(x.total), 0);
    const paying = biz.filter((x) => x.plan_id && (days(x.valid_until) ?? 0) > 0).length;
    const soon = biz.filter((x) => {
      const d = days(x.valid_until);
      return d !== null && d > 0 && d <= 7;
    }).length;
    const ended = biz.filter((x) => (days(x.valid_until) ?? 1) <= 0).length;
    return { inr30, aed30, paying, soon, ended };
  }, [inv, biz]);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Billing" subtitle="Plans, payments from businesses and Malabar Code invoices." />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Wallet} label="Collected (30 days)" value={price(stats.inr30, "INR")} sub={stats.aed30 ? `+ ${price(stats.aed30, "AED")}` : "India"} tone="emerald" />
        <StatCard icon={CreditCard} label="On a paid plan" value={String(stats.paying)} sub={`of ${biz.length} businesses`} tone="indigo" />
        <StatCard icon={CircleAlert} label="Ending in 7 days" value={String(stats.soon)} sub="Remind them to renew" tone="amber" />
        <StatCard icon={Receipt} label="Ended or trial over" value={String(stats.ended)} sub="Billing locked" tone="rose" />
      </div>

      <div className="flex gap-1 p-1 rounded-2xl bg-white self-start overflow-x-auto max-w-full">
        {TABS.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)} className={`whitespace-nowrap min-h-10 px-4 rounded-xl text-sm font-bold ${tab === t.key ? "bg-[#161616] text-white" : "text-muted"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "biz" && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-slate-500 text-left bg-sand/60">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Business</th>
                  <th className="px-3 py-2.5 font-semibold">Plan</th>
                  <th className="px-3 py-2.5 font-semibold">Runs until</th>
                  <th className="px-3 py-2.5 font-semibold">Last payment</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Paid so far</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {biz.map((b) => {
                  const d = days(b.valid_until);
                  return (
                    <tr key={b.restaurant_id} className="border-t border-sand">
                      <td className="px-4 py-2.5">
                        <Link href={`/admin/businesses/${b.restaurant_id}`} className="flex items-center gap-2 font-semibold hover:underline">
                          <TypeIcon type={b.business_type} size={14} /> {b.name}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5">
                        {b.plan_name ? `${b.plan_name} · ${b.plan_cycle === "year" ? "yearly" : "monthly"}` : <span className="text-slate-500 capitalize">{b.status}</span>}
                        {b.open_due && <span className="ml-2 text-[10px] font-bold rounded-full px-2 py-0.5 bg-[#FFF4E5] text-[#8A4B07]">paying now</span>}
                      </td>
                      <td className={`px-3 py-2.5 whitespace-nowrap ${d !== null && d <= 0 ? "text-[#B42318] font-semibold" : d !== null && d <= 7 ? "text-[#8A4B07] font-semibold" : ""}`}>
                        {b.valid_until ? new Date(b.valid_until).toLocaleDateString("en-IN") : "No end"}
                        {d !== null && <span className="block text-[11px] font-normal text-slate-500">{d > 0 ? `${d} days left` : "ended"}</span>}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{b.last_paid_at ? `${price(b.last_total ?? 0, b.currency ?? "INR")} · ${timeAgo(b.last_paid_at)}` : "—"}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">{price(b.paid_total, b.country === "AE" ? "AED" : "INR")}</td>
                      <td className="px-4 py-2.5 text-right">
                        {owner && (
                          <button onClick={() => setRecording(b)} className={btnSoft}>
                            <Banknote size={14} aria-hidden /> Record payment
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === "payments" && <Payments inv={inv} owner={owner} onChanged={load} />}

      {tab === "plans" && (
        <div className="flex flex-col gap-3">
          {owner && (
            <button onClick={() => setEditing({ country: "IN", currency: "INR", features: [], active: true, sort: plans.length + 1 })} className={btnPrimary + " self-start"}>
              <Plus size={16} aria-hidden /> New plan
            </button>
          )}
          {(["IN", "AE"] as const).map((c) => (
            <Card key={c}>
              <CardTitle icon={CreditCard}>{c === "IN" ? "India (₹, + GST)" : "UAE (AED)"}</CardTitle>
              <div className="px-5 pb-5 grid gap-3 md:grid-cols-3">
                {plans
                  .filter((p) => p.country === c)
                  .map((p) => (
                    <div key={p.id} className={`rounded-2xl p-4 flex flex-col gap-1.5 ${p.active ? "bg-sand" : "bg-sand/40 opacity-70"}`}>
                      <div className="flex items-center justify-between">
                        <span className="font-bold">{p.name}</span>
                        {owner && (
                          <button onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`} className="size-8 grid place-items-center rounded-full hover:bg-white">
                            <Pencil size={14} />
                          </button>
                        )}
                      </div>
                      <div className="text-sm">
                        {price(p.price_month, p.currency)} / month · {price(p.price_year, p.currency)} / year
                      </div>
                      <div className="text-xs text-slate-500">
                        {p.max_staff ? `Up to ${p.max_staff} logins` : "Logins not limited by plan"} · id {p.id}
                        {!p.active && " · hidden"}
                      </div>
                    </div>
                  ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === "setup" && <Setup owner={owner} />}

      {recording && <RecordPayment b={recording} plans={plans.filter((p) => p.country === recording.country && p.active)} onClose={() => setRecording(null)} onDone={load} />}
      {editing && <PlanEditor plan={editing} onClose={() => setEditing(null)} onDone={load} />}
    </div>
  );
}

function Payments({ inv, owner, onChanged }: { inv: Inv[]; owner: boolean; onChanged: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  async function voidIt(id: string) {
    const { error } = await supabase.rpc("admin_void_invoice", { p_invoice: id });
    if (error) return toast(errorText(error), "error");
    onChanged();
  }
  return (
    <Card className="overflow-hidden">
      {inv.length === 0 ? (
        <p className="p-6 text-sm text-slate-500">No payments yet.</p>
      ) : (
        <ul className="divide-y divide-sand">
          {inv.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="size-10 rounded-full bg-sand grid place-items-center shrink-0">
                <FileText size={17} aria-hidden />
              </span>
              <span className="flex-1 min-w-48">
                <span className="block font-semibold">
                  {i.invoice_no ?? (i.status === "void" ? "Cancelled" : "Waiting for payment")} · {i.business}
                </span>
                <span className="block text-xs text-slate-500">
                  {i.plan_name} · {i.cycle === "year" ? "1 year" : "1 month"} · {METHOD_LABEL[i.method ?? ""] ?? "—"}
                  {i.reference ? ` · ${i.reference}` : ""} · {timeAgo(i.paid_at ?? i.created_at)}
                </span>
              </span>
              <span className={`font-bold ${i.status === "paid" ? "" : "text-slate-400 line-through"}`}>{price(i.total, i.currency)}</span>
              {i.status === "paid" ? (
                <Link href={`/print/saas-invoice/${i.id}`} target="_blank" className={btnGhost}>
                  Invoice
                </Link>
              ) : i.status === "due" && owner ? (
                <button onClick={() => voidIt(i.id)} className={btnGhost}>
                  Cancel
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function RecordPayment({ b, plans, onClose, onDone }: { b: Biz; plans: SaasPlan[]; onClose: () => void; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [plan, setPlan] = useState(b.plan_id && plans.some((p) => p.id === b.plan_id) ? b.plan_id : (plans[0]?.id ?? ""));
  const [cycle, setCycle] = useState<"month" | "year">(b.plan_cycle === "month" ? "month" : "year");
  const [method, setMethod] = useState("bank");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const p = plans.find((x) => x.id === plan);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await supabase.rpc("admin_record_payment", { p_rid: b.restaurant_id, p_plan: plan, p_cycle: cycle, p_method: method, p_reference: ref });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(`Saved. Invoice ${(data as { invoice_no?: string }).invoice_no ?? ""}.`);
    onDone();
    onClose();
  }

  return (
    <Sheet title={`Record payment · ${b.name}`} onClose={onClose}>
      <form onSubmit={save} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Plan
          <select value={plan} onChange={(e) => setPlan(e.target.value)} className={inputCls}>
            {plans.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-2">
          {(["month", "year"] as const).map((c) => (
            <button type="button" key={c} onClick={() => setCycle(c)} aria-pressed={cycle === c} className={`flex-1 min-h-11 rounded-2xl text-sm font-bold ${cycle === c ? "bg-[#161616] text-white" : "bg-sand"}`}>
              {c === "year" ? "1 year" : "1 month"} {p ? `· ${price(c === "year" ? p.price_year : p.price_month, p.currency)}` : ""}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          How they paid
          <select value={method} onChange={(e) => setMethod(e.target.value)} className={inputCls}>
            <option value="bank">Bank transfer</option>
            <option value="upi">UPI</option>
            <option value="cash">Cash</option>
            <option value="free">Free period (no charge)</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Reference
          <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="UTR / UPI ref / note" className={inputCls} />
        </label>
        <p className="text-xs text-slate-500">GST is added as on the plan page. The plan is extended from today, or from the current end date if it has not ended yet.</p>
        <button disabled={busy || !plan} className={btnPrimary}>
          {busy ? "Saving…" : "Save payment and make invoice"}
        </button>
      </form>
    </Sheet>
  );
}

function PlanEditor({ plan, onClose, onDone }: { plan: Partial<SaasPlan>; onClose: () => void; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const isNew = !plan.id;
  const [f, setF] = useState({
    id: plan.id ?? "",
    name: plan.name ?? "",
    country: plan.country ?? "IN",
    price_month: String(plan.price_month ?? ""),
    price_year: String(plan.price_year ?? ""),
    max_staff: plan.max_staff ? String(plan.max_staff) : "",
    blurb: plan.blurb ?? "",
    features: (plan.features ?? []).join("\n"),
    active: plan.active ?? true,
    sort: String(plan.sort ?? 0),
  });
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.rpc("admin_save_plan", {
      p_id: f.id || `${f.country.toLowerCase()}_${f.name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
      p_name: f.name,
      p_country: f.country,
      p_price_month: Number(f.price_month),
      p_price_year: Number(f.price_year),
      p_max_staff: f.max_staff ? Number(f.max_staff) : null,
      p_blurb: f.blurb,
      p_features: f.features.split("\n").map((x) => x.trim()).filter(Boolean),
      p_active: f.active,
      p_sort: Number(f.sort) || 0,
    });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast("Plan saved");
    onDone();
    onClose();
  }

  return (
    <Sheet title={isNew ? "New plan" : `Edit ${plan.name}`} onClose={onClose}>
      <form onSubmit={save} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Name
            <input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputCls} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Country
            <select disabled={!isNew} value={f.country} onChange={(e) => setF({ ...f, country: e.target.value as "IN" | "AE" })} className={inputCls}>
              <option value="IN">India (₹)</option>
              <option value="AE">UAE (AED)</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Monthly price
            <input required inputMode="decimal" value={f.price_month} onChange={(e) => setF({ ...f, price_month: e.target.value })} className={inputCls} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Yearly price
            <input required inputMode="decimal" value={f.price_year} onChange={(e) => setF({ ...f, price_year: e.target.value })} className={inputCls} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Logins allowed
            <input inputMode="numeric" value={f.max_staff} onChange={(e) => setF({ ...f, max_staff: e.target.value })} placeholder="No limit" className={inputCls} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Order on page
            <input inputMode="numeric" value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })} className={inputCls} />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          One line about it
          <input value={f.blurb} onChange={(e) => setF({ ...f, blurb: e.target.value })} className={inputCls} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          What is included (one per line)
          <textarea rows={4} value={f.features} onChange={(e) => setF({ ...f, features: e.target.value })} className={inputCls + " py-2"} />
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} className="size-5" />
          Show to businesses
        </label>
        <p className="text-xs text-slate-500">Price is before GST. A changed price applies to the next payment; paid invoices stay as they are.</p>
        <button disabled={busy} className={btnPrimary}>
          {busy ? "Saving…" : "Save plan"}
        </button>
      </form>
    </Sheet>
  );
}

function Setup({ owner }: { owner: boolean }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [rzp, setRzp] = useState<Rzp | null>(null);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [events, setEvents] = useState<Ev[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/billing/status").then((r) => r.json()).then(setRzp).catch(() => null);
    supabase
      .from("platform_settings")
      .select("billing_name, billing_address, billing_gstin, billing_state_code, billing_email, invoice_prefix")
      .maybeSingle()
      .then(({ data }) => {
        const d = (data ?? {}) as Partial<Seller>;
        setSeller({
          billing_name: d.billing_name ?? "Malabar Code",
          billing_address: d.billing_address ?? "",
          billing_gstin: d.billing_gstin ?? "",
          billing_state_code: d.billing_state_code ?? "32",
          billing_email: d.billing_email ?? "",
          invoice_prefix: d.invoice_prefix ?? "MC",
        });
      });
    supabase.rpc("admin_payment_events", { p_limit: 20 }).then(({ data }) => setEvents((data ?? []) as Ev[]));
  }, [supabase]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!seller) return;
    setBusy(true);
    const { error } = await supabase
      .from("platform_settings")
      .update({
        billing_name: seller.billing_name.trim() || "Malabar Code",
        billing_address: seller.billing_address.trim() || null,
        billing_gstin: seller.billing_gstin.trim().toUpperCase() || null,
        billing_state_code: seller.billing_state_code.trim() || "32",
        billing_email: seller.billing_email.trim() || null,
        invoice_prefix: seller.invoice_prefix.trim().toUpperCase() || "MC",
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1);
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast("Invoice details saved");
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const row = (ok: boolean | undefined, text: string) => (
    <li className="flex items-center gap-2">
      <span className={`size-2.5 rounded-full ${ok ? "bg-[#16743A]" : "bg-[#d6d6d0]"}`} aria-hidden />
      {text}
    </li>
  );

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardTitle icon={CreditCard}>Razorpay</CardTitle>
        <div className="px-5 pb-5 flex flex-col gap-3 text-sm">
          {rzp?.test && (
            <p className="rounded-2xl bg-[#FFF8DB] text-[#5C4A06] px-3 py-2 flex gap-2">
              <FlaskConical size={16} className="shrink-0 mt-0.5" aria-hidden /> Test mode: payments are pretend. Switch to live keys after Razorpay KYC.
            </p>
          )}
          <ul className="flex flex-col gap-1.5">
            {row(rzp?.configured, rzp?.configured ? `Keys set (${rzp.keyId})` : "Keys not set: RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Vercel")}
            {row(rzp?.webhook, rzp?.webhook ? "Webhook secret set" : "Webhook secret not set: RAZORPAY_WEBHOOK_SECRET")}
            {row(rzp?.token, rzp?.token ? "Server token set" : "Server token not set: BILLING_TOKEN")}
          </ul>
          <div className="rounded-2xl bg-sand p-3 text-xs flex flex-col gap-1">
            <span className="font-semibold">Webhook URL for the Razorpay Dashboard</span>
            <code className="break-all">{origin}/api/billing/webhook</code>
            <span className="text-slate-500">Events: payment.captured, order.paid, payment.failed</span>
          </div>
          {events.length > 0 && (
            <details>
              <summary className="cursor-pointer font-semibold">Last payment events</summary>
              <ul className="mt-2 divide-y divide-sand text-xs">
                {events.map((e, i) => (
                  <li key={i} className="py-1.5 flex gap-2">
                    <span className="font-semibold">{e.event}</span>
                    <span className="text-slate-500 truncate">{e.ref}</span>
                    <span className="ml-auto">{e.result}</span>
                    <span className="text-slate-500 whitespace-nowrap">{timeAgo(e.at)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </Card>

      {seller && (
        <Card>
          <CardTitle icon={Settings2}>Details on your invoices</CardTitle>
          <form onSubmit={save} className="px-5 pb-5 flex flex-col gap-3">
            <p className="text-sm text-slate-500 -mt-1">Leave GSTIN empty until you register for GST: invoices then show no GST. With a GSTIN, Indian businesses are charged 18%.</p>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Business name
                <input disabled={!owner} value={seller.billing_name} onChange={(e) => setSeller({ ...seller, billing_name: e.target.value })} className={inputCls} />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                GSTIN
                <input disabled={!owner} value={seller.billing_gstin} onChange={(e) => setSeller({ ...seller, billing_gstin: e.target.value })} placeholder="32XXXXX…" className={inputCls} />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold sm:col-span-2">
                Address
                <textarea disabled={!owner} rows={2} value={seller.billing_address} onChange={(e) => setSeller({ ...seller, billing_address: e.target.value })} className={inputCls + " py-2"} />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Email on invoice
                <input disabled={!owner} value={seller.billing_email} onChange={(e) => setSeller({ ...seller, billing_email: e.target.value })} className={inputCls} />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  State code
                  <input disabled={!owner} value={seller.billing_state_code} onChange={(e) => setSeller({ ...seller, billing_state_code: e.target.value })} className={inputCls} />
                </label>
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Invoice prefix
                  <input disabled={!owner} value={seller.invoice_prefix} onChange={(e) => setSeller({ ...seller, invoice_prefix: e.target.value })} className={inputCls} />
                </label>
              </div>
            </div>
            {owner && (
              <button disabled={busy} className={btnPrimary + " self-start"}>
                {busy ? "Saving…" : "Save invoice details"}
              </button>
            )}
          </form>
        </Card>
      )}
    </div>
  );
}
