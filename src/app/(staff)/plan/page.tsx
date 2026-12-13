"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BadgeCheck, CalendarClock, Check, CreditCard, FileText, FlaskConical, Landmark } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { errorText } from "@/lib/format";
import { METHOD_LABEL, loadRazorpay, price, type Quote, type SaasInvoice, type SaasPlan } from "@/lib/billing";

type Status = { configured: boolean; test: boolean };
type Contact = { support_name: string; support_phone: string | null; support_email: string | null };

declare global {
  interface Window {
    Razorpay?: new (opts: Record<string, unknown>) => { open: () => void; on: (ev: string, cb: (r: { error?: { description?: string } }) => void) => void };
  }
}

export default function PlanPage() {
  const supabase = supabaseBrowser();
  const { restaurant, isOwner, role, reloadRestaurant } = useStaff();
  const { toast } = useNotify();
  const [plans, setPlans] = useState<SaasPlan[]>([]);
  const [invoices, setInvoices] = useState<SaasInvoice[]>([]);
  const [cycle, setCycle] = useState<"month" | "year">("year");
  const [status, setStatus] = useState<Status | null>(null);
  const [contact, setContact] = useState<Contact | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const allowed = isOwner || role === "manager";
  const r = restaurant;

  const load = useCallback(async () => {
    const [p, i, c] = await Promise.all([
      supabase.from("saas_plans").select("*").eq("country", restaurant.country ?? "IN").eq("active", true).order("sort"),
      supabase.from("saas_invoices").select("*").eq("restaurant_id", restaurant.id).eq("status", "paid").order("paid_at", { ascending: false }),
      supabase.from("platform_settings").select("support_name, support_phone, support_email").maybeSingle(),
    ]);
    setPlans((p.data ?? []) as SaasPlan[]);
    setInvoices((i.data ?? []) as SaasInvoice[]);
    setContact((c.data as Contact) ?? null);
  }, [supabase, restaurant.id, restaurant.country]);

  useEffect(() => {
    load();
    fetch("/api/billing/status")
      .then((x) => x.json())
      .then((s: Status) => setStatus(s))
      .catch(() => setStatus({ configured: false, test: false }));
  }, [load]);

  useEffect(() => {
    if (r.plan_cycle) setCycle(r.plan_cycle);
  }, [r.plan_cycle]);

  const until = restaurant.valid_until ? new Date(restaurant.valid_until) : null;
  const daysLeft = until ? Math.ceil((until.getTime() - Date.now()) / 86_400_000) : null;
  const current = plans.find((p) => p.id === r.plan_id) ?? null;
  const state = useMemo(() => {
    if (restaurant.status === "suspended") return { label: "Paused by support", tone: "bg-[#FDECEA] text-[#B42318]" };
    if (until && daysLeft !== null && daysLeft <= 0) return { label: restaurant.status === "trial" ? "Trial ended" : "Plan ended", tone: "bg-[#FDECEA] text-[#B42318]" };
    if (restaurant.status === "trial") return { label: "Free trial", tone: "bg-brand-soft text-brand" };
    return { label: "Active", tone: "bg-[#E7F6EC] text-[#16743A]" };
  }, [restaurant.status, until, daysLeft]);

  async function choose(planId: string) {
    const { data, error } = await supabase.rpc("billing_quote", { p_rid: restaurant.id, p_plan: planId, p_cycle: cycle });
    if (error) return toast(errorText(error), "error");
    setQuote(data as Quote);
  }

  async function pay() {
    if (!quote) return;
    setBusy(true);
    try {
      const ok = await loadRazorpay();
      if (!ok || !window.Razorpay) throw new Error("Could not open the payment window. Check the internet and try again.");
      const { data: s } = await supabase.auth.getSession();
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${s.session?.access_token ?? ""}` },
        body: JSON.stringify({ restaurantId: restaurant.id, planId: quote.plan_id, cycle: quote.cycle }),
      });
      const o = await res.json();
      if (!res.ok) throw new Error(o.error || "Could not start the payment");
      const rzp = new window.Razorpay({
        key: o.keyId,
        order_id: o.orderId,
        amount: o.amount,
        currency: o.currency,
        name: "Malabar Code",
        description: o.description,
        prefill: o.prefill,
        notes: { business: restaurant.name },
        theme: { color: restaurant.brand_color || "#C2410C" },
        handler: async (resp: Record<string, string>) => {
          const v = await fetch("/api/billing/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(resp) });
          const out = await v.json();
          if (!v.ok) return toast(out.error || "Payment received; it will show here shortly.", "error");
          toast(`Paid. Invoice ${out.invoice_no ?? ""} is ready.`);
          setQuote(null);
          await reloadRestaurant();
          load();
        },
        modal: { ondismiss: () => setBusy(false) },
      });
      rzp.on("payment.failed", (e) => toast(e.error?.description || "Payment failed. No money was taken.", "error"));
      rzp.open();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  if (!allowed) {
    return <p className="p-6 text-muted">Only the owner or a manager can see the plan and payments.</p>;
  }

  const offline = status && !status.configured;

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-5 max-w-5xl w-full mx-auto">
      <div>
        <h1 className="font-display text-2xl font-bold">Plan and billing</h1>
        <p className="text-sm text-muted">Pay for Malabar Code, see how long your plan runs and download invoices.</p>
      </div>

      <section className="rounded-[24px] bg-sidebar text-sidebar-fg p-5 relative overflow-hidden" aria-label="Your plan">
        <div className="absolute -right-16 -top-20 size-56 rounded-full bg-brand opacity-40" aria-hidden />
        <div className="relative flex flex-wrap items-center gap-4">
          <span className="size-12 rounded-2xl bg-white/15 grid place-items-center">
            <BadgeCheck size={22} aria-hidden />
          </span>
          <div className="flex-1 min-w-48">
            <div className="text-sm opacity-75">Current plan</div>
            <div className="font-display text-2xl font-bold">{current ? `${current.name} · ${r.plan_cycle === "year" ? "Yearly" : "Monthly"}` : restaurant.status === "trial" ? "Free trial" : "Malabar Code"}</div>
          </div>
          <span className={`text-xs font-bold rounded-full px-3 py-1.5 ${state.tone}`}>{state.label}</span>
          {until && (
            <div className="basis-full flex items-center gap-2 text-sm opacity-90">
              <CalendarClock size={16} aria-hidden />
              {daysLeft !== null && daysLeft > 0
                ? `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left · until ${until.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`
                : `Ended on ${until.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}. Billing is locked until you pay; your data is safe.`}
            </div>
          )}
        </div>
      </section>

      {status?.test && (
        <p className="rounded-2xl bg-[#FFF8DB] text-[#5C4A06] px-4 py-3 text-sm flex gap-2">
          <FlaskConical size={18} className="shrink-0" aria-hidden />
          <span>
            <strong>Test mode.</strong> No real money is taken. Pay with UPI ID <code className="bg-white/70 rounded px-1">success@razorpay</code> or a Razorpay test card.
          </span>
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold text-lg">{current ? "Renew or change plan" : "Choose a plan"}</h2>
        <div className="flex gap-1 p-1 rounded-2xl bg-track" role="radiogroup" aria-label="Billing period">
          {(
            [
              ["month", "Monthly"],
              ["year", "Yearly · 2 months free"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} role="radio" aria-checked={cycle === k} onClick={() => setCycle(k)} className={`min-h-10 px-4 rounded-xl text-sm font-bold ${cycle === k ? "bg-white shadow-sm" : "text-muted"}`}>
              {l}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {plans.map((p) => {
          const amt = cycle === "year" ? p.price_year : p.price_month;
          const isCurrent = p.id === r.plan_id;
          return (
            <article key={p.id} className={`rounded-[24px] bg-white p-5 flex flex-col gap-3 ring-2 ${isCurrent ? "ring-brand" : "ring-transparent"}`}>
              <div className="flex items-center justify-between">
                <h3 className="font-display text-xl font-bold">{p.name}</h3>
                {isCurrent && <span className="text-[11px] font-bold rounded-full px-2.5 py-1 bg-brand-soft text-brand">Your plan</span>}
              </div>
              <p className="text-sm text-muted -mt-2">{p.blurb}</p>
              <div>
                <span className="font-display text-3xl font-bold">{price(amt, p.currency)}</span>
                <span className="text-sm text-muted"> / {cycle === "year" ? "year" : "month"}</span>
                {cycle === "year" && <div className="text-xs text-muted">{price(Math.round(p.price_year / 12), p.currency)} a month</div>}
              </div>
              <ul className="flex flex-col gap-1.5 text-sm flex-1">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2">
                    <Check size={16} className="text-brand shrink-0 mt-0.5" aria-hidden /> {f}
                  </li>
                ))}
              </ul>
              <button
                onClick={() => choose(p.id)}
                disabled={!status?.configured}
                className={`min-h-12 rounded-full font-bold disabled:opacity-40 ${isCurrent ? "bg-ink text-white" : "bg-brand text-white"}`}
              >
                {isCurrent ? "Renew" : "Choose"} · {price(amt, p.currency)}
              </button>
            </article>
          );
        })}
        {plans.length === 0 && <p className="text-muted text-sm">No plans yet. Contact support.</p>}
      </div>

      {offline && (
        <div className="rounded-[20px] bg-white p-4 flex gap-3 text-sm">
          <Landmark size={20} className="shrink-0 text-muted" aria-hidden />
          <span>
            Online payment is not switched on yet. Pay by bank transfer or UPI and send the receipt to {contact?.support_name || "support"}
            {contact?.support_phone ? ` on ${contact.support_phone}` : ""}. We will extend your plan and send the invoice. You can also message us from{" "}
            <Link href="/help" className="font-semibold underline">Help and support</Link>.
          </span>
        </div>
      )}

      <section className="flex flex-col gap-2" aria-labelledby="inv-h">
        <h2 id="inv-h" className="font-bold text-lg">Invoices</h2>
        {invoices.length === 0 ? (
          <p className="text-sm text-muted bg-white rounded-[20px] p-5">No payments yet.</p>
        ) : (
          <ul className="bg-white rounded-[24px] divide-y divide-sand overflow-hidden">
            {invoices.map((i) => (
              <li key={i.id}>
                <Link href={`/print/saas-invoice/${i.id}`} target="_blank" className="flex items-center gap-3 px-4 py-3 hover:bg-sand/40">
                  <span className="size-10 rounded-full bg-sand grid place-items-center shrink-0">
                    <FileText size={18} aria-hidden />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold">{i.invoice_no}</span>
                    <span className="block text-xs text-muted">
                      {i.plan_name} · {i.cycle === "year" ? "1 year" : "1 month"} · {METHOD_LABEL[i.method ?? ""] ?? i.method} ·{" "}
                      {i.paid_at ? new Date(i.paid_at).toLocaleDateString("en-IN") : ""}
                    </span>
                  </span>
                  <span className="font-bold">{price(i.total, i.currency)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {quote && (
        <Sheet title={`${quote.plan_name} · ${quote.cycle === "year" ? "1 year" : "1 month"}`} onClose={() => setQuote(null)}>
          <div className="flex flex-col gap-3">
            <dl className="rounded-2xl bg-sand p-4 flex flex-col gap-1.5 text-sm">
              <div className="flex justify-between">
                <dt>Plan</dt>
                <dd>{price(quote.amount, quote.currency)}</dd>
              </div>
              {Number(quote.cgst) > 0 && (
                <>
                  <div className="flex justify-between">
                    <dt>CGST 9%</dt>
                    <dd>{price(quote.cgst, quote.currency)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>SGST 9%</dt>
                    <dd>{price(quote.sgst, quote.currency)}</dd>
                  </div>
                </>
              )}
              {Number(quote.igst) > 0 && (
                <div className="flex justify-between">
                  <dt>IGST 18%</dt>
                  <dd>{price(quote.igst, quote.currency)}</dd>
                </div>
              )}
              <div className="flex justify-between font-extrabold text-base border-t border-black/10 pt-1.5 mt-1">
                <dt>To pay</dt>
                <dd>{price(quote.total, quote.currency)}</dd>
              </div>
            </dl>
            <p className="text-xs text-muted">
              {until && daysLeft !== null && daysLeft > 0
                ? `Your plan will run ${quote.cycle === "year" ? "one year" : "one month"} after ${until.toLocaleDateString("en-IN")}, so you lose no days.`
                : `Your plan starts today and runs ${quote.cycle === "year" ? "one year" : "one month"}.`}{" "}
              Pay by UPI, card or net banking. By paying you agree to the{" "}
              <a href="https://malabarcode.com/terms" target="_blank" rel="noreferrer" className="underline">terms</a> and{" "}
              <a href="https://malabarcode.com/refund" target="_blank" rel="noreferrer" className="underline">refund policy</a>.
            </p>
            <button onClick={pay} disabled={busy} className="min-h-12 rounded-full bg-brand text-white font-bold flex items-center justify-center gap-2 disabled:opacity-50">
              <CreditCard size={18} aria-hidden /> {busy ? "Opening…" : `Pay ${price(quote.total, quote.currency)}`}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
