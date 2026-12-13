"use client";

import { useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { loc } from "@/lib/locale";
import { X } from "lucide-react";
import { qrPath } from "@/lib/qr";
import { money } from "@/lib/format";
import { benefitAmounts, type BenefitChoice, type ClientBenefits } from "@/lib/loyalty";
import type { PaymentMethod } from "@/lib/types";

export interface PaymentInput {
  method: PaymentMethod;
  amount: number;
  tendered?: number;
  reference?: string;
}

interface PromoFit {
  id: string;
  name: string;
  kind: "combo" | "custom";
  amount: number;
  why: string | null;
  staff: boolean;
}

type Mode = "cash" | "upi" | "card" | "split" | "credit";

/** The customer on the bill, for khata (credit). */
export interface CreditCustomer {
  name: string;
  balance: number;
  credit_limit: number | null;
}

/** Amounts are handled in paise to match Postgres rounding exactly. */
const toPaise = (n: number) => Math.round(n * 100);
const fromPaise = (p: number) => p / 100;

export function SettleDialog({
  title,
  orderId,
  serverMath = false,
  subtotal,
  deliveryFee,
  taxSum,
  gstLabel,
  allowDiscount = true,
  credit,
  client,
  upi,
  onClose,
  onConfirm,
}: {
  title: string;
  /** The bill being paid; with serverMath the total comes from the server (VAT-inclusive prices, fees). */
  orderId?: string;
  serverMath?: boolean;
  subtotal: number;
  deliveryFee: number;
  /** Sum of (line amount × GST %) over the bill's lines, as saved on the server. */
  taxSum: number;
  gstLabel: string;
  allowDiscount?: boolean;
  /** undefined = khata is off; null = khata is on but the bill has no customer. */
  credit?: CreditCustomer | null;
  /** Points, packages and membership of the client on the bill. */
  client?: ClientBenefits | null;
  /** The business's UPI ID: when set, UPI shows a QR with the amount filled in. */
  upi?: { id: string; name: string } | null;
  onClose: () => void;
  onConfirm: (payments: PaymentInput[], discount: number, benefits: { packs: { order_item_id: string; client_offer_id: string }[]; membership: string | null; points: number } | null) => Promise<void>;
}) {
  const [mode, setMode] = useState<Mode>(() => (upi?.id && loc().code !== "AE" ? "upi" : "cash"));
  const [discount, setDiscount] = useState("");
  const [received, setReceived] = useState("");
  const [reference, setReference] = useState("");
  const [splitCash, setSplitCash] = useState("");
  const [creditPaid, setCreditPaid] = useState("");
  const uae = loc().code === "AE";
  const second: "upi" | "card" = uae ? "card" : "upi";
  const [creditPaidBy, setCreditPaidBy] = useState<"cash" | "upi" | "card">("cash");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** Set when the payment could not be saved: shows the failure screen. */
  const [failed, setFailed] = useState("");
  const [choice, setChoice] = useState<BenefitChoice>(() => ({
    packs: (client?.packs ?? []).map((p) => p.id),
    membership: Boolean(client?.membership),
    points: 0,
  }));
  const manualNum = Math.min(Math.max(Number(discount) || 0, 0), subtotal);
  const ben = useMemo(() => (client ? benefitAmounts(client, choice, subtotal, manualNum) : null), [client, choice, subtotal, manualNum]);
  const benefitP = ben ? ben.totalP : 0;

  // Combos and offers made by the owner: which fit this bill, and the one applied.
  const [promos, setPromos] = useState<PromoFit[]>([]);
  const [promo, setPromo] = useState<{ id: string; name: string; amount: number } | null>(null);
  const [promoBusy, setPromoBusy] = useState("");
  useEffect(() => {
    if (!orderId) return;
    const sb = supabaseBrowser();
    Promise.all([sb.rpc("promos_for_order", { p_order: orderId }), sb.from("orders").select("promo_id, promo_name, promo_amount").eq("id", orderId).single()]).then(([l, o]) => {
      setPromos(((l.data ?? []) as PromoFit[]).map((x) => ({ ...x, amount: Number(x.amount) })));
      const r = o.data as { promo_id: string | null; promo_name: string | null; promo_amount: number } | null;
      if (r?.promo_id && Number(r.promo_amount) > 0) setPromo({ id: r.promo_id, name: r.promo_name ?? "Offer", amount: Number(r.promo_amount) });
    });
  }, [orderId]);
  async function pickPromo(id: string | null) {
    if (!orderId) return;
    setPromoBusy(id ?? "off");
    setError("");
    const { data, error: e } = await supabaseBrowser().rpc("apply_promo", { p_order: orderId, p_promo: id });
    setPromoBusy("");
    if (e) return setError(e.message);
    const r = data as { amount: number; name?: string };
    setPromo(id && Number(r.amount) > 0 ? { id, name: r.name ?? "Offer", amount: Number(r.amount) } : null);
  }
  const promoP = promo ? toPaise(promo.amount) : 0;

  const calc0 = useMemo(() => {
    const subP = toPaise(subtotal);
    const discP = Math.min(Math.max(toPaise(Number(discount) || 0), 0) + benefitP + promoP, subP);
    const baseP = subP - discP;
    // Same as the server: GST on each line, scaled down by the discount, rounded to the paisa.
    // Integer maths (BigInt) so the total matches Postgres exactly.
    const taxU = BigInt(Math.round(taxSum * 10000)); // rupee·% × 10000
    const num = taxU * BigInt(baseP);
    // taxSum is Σ(line ₹ × rate %): tax in paise = taxSum × base / sub (₹→paise ×100, %→fraction ÷100).
    const den = BigInt(10000) * BigInt(subP || 1);
    const taxP = subP > 0 ? Number((BigInt(2) * num + den) / (BigInt(2) * den)) : 0;
    const totalP = baseP + taxP + toPaise(deliveryFee);
    return { discP, taxP, totalP };
  }, [subtotal, discount, taxSum, deliveryFee, benefitP, promoP]);

  // Prices with VAT inside, service charge, municipality fee: the server works out the bill.
  const [server, setServer] = useState<{ key: number; taxP: number; totalP: number; scP: number; mfP: number; inclusive: boolean } | null>(null);
  useEffect(() => {
    if (!serverMath || !orderId) return;
    const key = calc0.discP;
    let alive = true;
    const t = window.setTimeout(async () => {
      const { data } = await supabaseBrowser().rpc("bill_preview", { p_order: orderId, p_discount: fromPaise(calc0.discP) });
      const b = data as { tax: number; total: number; service_charge: number; municipality_fee: number; inclusive: boolean } | null;
      if (alive && b) setServer({ key, taxP: toPaise(Number(b.tax)), totalP: toPaise(Number(b.total)), scP: toPaise(Number(b.service_charge)), mfP: toPaise(Number(b.municipality_fee)), inclusive: Boolean(b.inclusive) });
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [serverMath, orderId, calc0.discP]);
  const waiting = serverMath && (!server || server.key !== calc0.discP);
  const calc = serverMath && server && server.key === calc0.discP ? { ...calc0, taxP: server.taxP, totalP: server.totalP } : calc0;

  const total = fromPaise(calc.totalP);
  const receivedNum = Number(received) || 0;
  const change = Math.max(0, receivedNum - total);
  const roundUp = Math.ceil(total / 100) * 100;
  const quick = Array.from(new Set([total, roundUp, roundUp + 100, 500, 2000].filter((v) => v >= total))).slice(0, 4);
  const splitCashNum = Math.min(Math.max(Number(splitCash) || 0, 0), total);

  async function confirm() {
    setError("");
    const discountNum = fromPaise(Math.max(0, Math.min(toPaise(manualNum), calc.discP - benefitP - promoP)));
    let payments: PaymentInput[];
    if (mode === "cash") {
      const tendered = received ? receivedNum : total;
      if (tendered + 0.001 < total) {
        setError("Amount received is less than the total.");
        return;
      }
      payments = [{ method: "cash", amount: total, tendered }];
    } else if (mode === "upi" || mode === "card") {
      payments = [{ method: mode, amount: total, reference: reference.trim() || undefined }];
    } else if (mode === "credit") {
      if (!credit) {
        setError("Add the customer's phone number on the bill first.");
        return;
      }
      const now = Math.min(Math.max(Number(creditPaid) || 0, 0), total);
      const onCredit = fromPaise(calc.totalP - toPaise(now));
      payments = [
        { method: creditPaidBy, amount: now },
        { method: "credit", amount: onCredit },
      ].filter((p) => p.amount > 0) as PaymentInput[];
    } else {
      const upi = fromPaise(calc.totalP - toPaise(splitCashNum));
      payments = [
        { method: "cash", amount: splitCashNum },
        { method: second, amount: upi, reference: reference.trim() || undefined },
      ].filter((p) => p.amount > 0) as PaymentInput[];
    }
    setBusy(true);
    try {
      const benefits =
        client && ben && ben.totalP > 0
          ? {
              packs: client.packs.filter((p) => choice.packs.includes(p.id)).map((p) => ({ order_item_id: p.lineId, client_offer_id: p.id })),
              membership: choice.membership && client.membership ? client.membership.id : null,
              points: ben.pts,
            }
          : null;
      await onConfirm(payments, discountNum, benefits);
    } catch (err) {
      setFailed(err instanceof Error ? err.message : String((err as { message?: string })?.message ?? "Could not settle"));
      setBusy(false);
    }
  }

  const modes: { id: Mode; label: string }[] = [
    ...(uae ? [] : [{ id: "upi" as Mode, label: upi ? "UPI QR" : "UPI" }]),
    { id: "cash", label: "Cash" },
    { id: "card", label: "Card" },
    { id: "split", label: "Split" },
    ...(credit !== undefined ? [{ id: "credit" as Mode, label: "Credit" }] : []),
  ];
  const creditNow = Math.min(Math.max(Number(creditPaid) || 0, 0), total);
  const creditAmt = fromPaise(calc.totalP - toPaise(creditNow));
  const newBalance = credit ? Math.round((credit.balance + creditAmt) * 100) / 100 : 0;
  const overLimit = Boolean(credit && credit.credit_limit !== null && newBalance > credit.credit_limit + 0.009);

  const qr = useMemo(() => {
    if (!upi?.id || uae) return null;
    const link = `upi://pay?pa=${encodeURIComponent(upi.id)}&pn=${encodeURIComponent(upi.name)}&am=${total.toFixed(2)}&cu=INR&tn=${encodeURIComponent(title)}`;
    return qrPath(link);
  }, [upi, uae, total, title]);
  const field = "min-h-12 border border-line rounded-2xl px-3.5 bg-white text-[15px]";

  return (
    <div className="fixed inset-0 z-50 bg-ink/50 flex items-end sm:items-center justify-center animate-[mc-rise_.2s_ease_both]" role="dialog" aria-modal aria-label="Take payment">
      <div className="bg-white w-full sm:max-w-[520px] rounded-t-[30px] sm:rounded-[30px] p-5 sm:p-6 pb-[calc(20px+env(safe-area-inset-bottom))] flex flex-col gap-4 max-h-[95vh] overflow-auto animate-[mc-up_.32s_cubic-bezier(.2,.8,.2,1)_both] sm:animate-[mc-rise_.3s_ease_both]">
        {failed ? (
          <div role="alert" className="flex flex-col items-center gap-3 text-center py-2">
            <svg width="88" height="88" viewBox="0 0 88 88" role="img" aria-label="Failed" style={{ animation: "mc-shake .5s .15s ease both" }}>
              <circle cx="44" cy="44" r="40" fill="#FDECEC" /><circle cx="44" cy="44" r="28" fill="#DC2626" />
              <path d="M34 34l20 20M54 34L34 54" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
            </svg>
            <h2 className="font-display text-[26px] font-medium">Payment not saved</h2>
            <p className="text-sm text-ink-2 max-w-sm">{failed}</p>
            <p className="text-xs text-muted">The bill is still open. Nothing was closed.</p>
            <div className="w-full flex flex-col gap-2 mt-2">
              <button onClick={() => { setFailed(""); confirm(); }} className="min-h-[54px] rounded-[18px] bg-sidebar text-white font-extrabold">Try again</button>
              <button onClick={() => { setFailed(""); setMode("cash"); }} className="min-h-[50px] rounded-2xl border border-line font-bold">Pay another way</button>
              <button onClick={onClose} className="min-h-11 text-sm font-bold text-muted">Keep the bill open for later</button>
            </div>
          </div>
        ) : (
          <>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-[26px] font-medium">Take payment</h2>
          <button aria-label="Close" onClick={onClose} className="size-10 grid place-items-center rounded-[13px] bg-sand">
            <X size={18} />
          </button>
        </div>

        <div className="bg-sidebar text-[#f3ece3] rounded-[24px] p-[18px] flex flex-col gap-2">
          <div className="flex justify-between items-baseline"><span className="text-[13px] font-bold text-[#a89e92]">To pay · {title}</span>{waiting && <span className="text-xs text-[#a89e92]">updating…</span>}</div>
          <span className="text-[40px] font-extrabold tracking-[-0.02em] leading-none">{money(total)}</span>
          <div className="text-xs text-[#a89e92] flex flex-wrap gap-x-3 gap-y-1">
            <span>Subtotal {money(subtotal)}</span>
            {calc.discP > 0 && <span className="text-[#86efac]">Saved {money(fromPaise(calc.discP))}</span>}
            {server && server.scP > 0 && <span>Service {money(fromPaise(server.scP))}</span>}
            {server && server.mfP > 0 && <span>Municipality {money(fromPaise(server.mfP))}</span>}
            <span>{server?.inclusive ? `${gstLabel} incl.` : gstLabel} {money(fromPaise(calc.taxP))}</span>
            {deliveryFee > 0 && <span>Delivery {money(deliveryFee)}</span>}
          </div>
        </div>

        {promos.length > 0 && (
          <div className="rounded-[20px] border border-line p-3.5 flex flex-col gap-2 text-sm">
            <span className="text-xs font-extrabold text-muted uppercase tracking-wider">Offers</span>
            {promos
              .slice()
              .sort((a, b) => Number(b.amount > 0) - Number(a.amount > 0))
              .map((p) => {
                const on = promo?.id === p.id;
                const fits = p.amount > 0;
                return (
                  <div key={p.id} className={`flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5 ${on ? "bg-[#ECFDF3] border border-[#BBF7D0]" : fits ? "bg-[#fff4e8]" : "bg-track/60"}`}>
                    <span className="min-w-0">
                      <span className="block font-bold truncate">{fits ? `${p.name} fits this bill` : p.name}</span>
                      <span className={`block text-xs ${fits ? "text-[#15803D] font-semibold" : "text-muted"}`}>{fits ? `Saves ${money(p.amount)}` : p.why}</span>
                    </span>
                    {fits && (
                      <button
                        type="button"
                        disabled={Boolean(promoBusy)}
                        onClick={() => pickPromo(on ? null : p.id)}
                        className={`shrink-0 min-h-10 px-4 rounded-xl font-bold mc-tap disabled:opacity-50 ${on ? "bg-white border border-line" : "bg-sidebar text-white"}`}
                      >
                        {promoBusy === p.id || (on && promoBusy === "off") ? "…" : on ? "Remove" : "Apply"}
                      </button>
                    )}
                  </div>
                );
              })}
            {promo && !promos.some((p) => p.id === promo.id) && (
              <span className="font-semibold text-[#15803D]">{promo.name} · −{money(promo.amount)}</span>
            )}
          </div>
        )}

        {(allowDiscount || (client && ben && (client.packs.length > 0 || client.membership || (client.loyalty && client.points > 0)))) && (
          <div className="rounded-[20px] border border-line p-3.5 flex flex-col gap-2 text-sm">
            {client && ben && (client.packs.length > 0 || client.membership || (client.loyalty && client.points > 0)) && (
              <>
                <span className="text-xs font-extrabold text-muted uppercase tracking-wider">{client.name}’s benefits</span>
                {client.packs.map((p) => (
                  <label key={p.id} className="flex items-center justify-between gap-2 font-semibold">
                    <span>{p.lineName} from {p.name} ({p.left} left)</span>
                    <span className="flex items-center gap-2">
                      {choice.packs.includes(p.id) && <span className="text-[#BE185D] font-bold">−{money(p.unitPrice * Math.min(Math.floor(p.qty), p.left))}</span>}
                      <input type="checkbox" role="switch" checked={choice.packs.includes(p.id)} onChange={(e) => setChoice({ ...choice, packs: e.target.checked ? [...choice.packs, p.id] : choice.packs.filter((x) => x !== p.id) })} className="size-5 accent-brand" />
                    </span>
                  </label>
                ))}
                {client.membership && (
                  <label className="flex items-center justify-between gap-2 font-semibold">
                    <span>{client.membership.name} · {client.membership.pct}% off</span>
                    <span className="flex items-center gap-2">
                      {choice.membership && <span className="text-[#BE185D] font-bold">−{money(fromPaise(ben.memP))}</span>}
                      <input type="checkbox" role="switch" checked={choice.membership} onChange={(e) => setChoice({ ...choice, membership: e.target.checked })} className="size-5 accent-brand" />
                    </span>
                  </label>
                )}
                {client.loyalty && client.points > 0 && (
                  <label className="flex items-center justify-between gap-2 font-semibold">
                    <span>{ben.maxPoints === 0 ? `${client.points} points (need ${client.loyalty.min_redeem} to use)` : `Use ${ben.pts > 0 ? ben.pts : ben.maxPoints} of ${client.points} points`}</span>
                    <span className="flex items-center gap-2">
                      {ben.pts > 0 && <span className="text-[#BE185D] font-bold">−{money(fromPaise(ben.ptsP))}</span>}
                      <input type="checkbox" role="switch" disabled={ben.maxPoints === 0} checked={choice.points > 0 && ben.pts > 0} onChange={(e) => setChoice({ ...choice, points: e.target.checked ? client.points : 0 })} className="size-5 accent-brand" />
                    </span>
                  </label>
                )}
              </>
            )}
            {allowDiscount && (
              <label className="flex items-center justify-between gap-2 font-semibold">
                Discount ({loc().currency})
                <input inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" className="w-28 min-h-10 text-right border border-line rounded-xl px-2.5 bg-white" />
              </label>
            )}
          </div>
        )}

        <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${modes.length}, minmax(0, 1fr))` }} role="radiogroup" aria-label="How is the client paying">
          {modes.map((m) => (
            <button key={m.id} role="radio" aria-checked={mode === m.id} onClick={() => setMode(m.id)}
              className={`min-h-11 rounded-[14px] text-[13px] font-bold border transition-colors ${mode === m.id ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"}`}>
              {m.label}
            </button>
          ))}
        </div>

        {mode === "upi" && qr && (
          <div className="flex gap-4 items-center flex-wrap">
            <div className="relative size-[180px] rounded-[18px] border-2 border-sidebar p-2.5 bg-white shrink-0">
              <svg viewBox={`0 0 ${qr.size} ${qr.size}`} className="size-full" role="img" aria-label={`UPI QR for ${money(total)}`} shapeRendering="crispEdges"><path d={qr.d} fill="#161412" /></svg>
              <span aria-hidden className="absolute left-2 right-2 h-[3px] rounded bg-gradient-to-r from-transparent via-bright to-transparent" style={{ animation: "mc-scan 2.4s ease-in-out infinite" }} />
            </div>
            <div className="flex-1 min-w-[180px] flex flex-col gap-2.5">
              <span className="text-[13px] font-bold text-muted">Client scans with any UPI app</span>
              <span className="text-[30px] font-extrabold leading-none">{money(total)}</span>
              <span className="flex items-center gap-2.5 text-[13px] font-bold text-[#8A5A00] bg-[#FFF7E6] rounded-[14px] px-3 py-2.5">
                <span className="relative size-3"><span className="absolute inset-0 rounded-full bg-[#F59E0B]" /><span className="absolute inset-0 rounded-full bg-[#F59E0B]" style={{ animation: "mc-ripple 1.4s ease-out infinite" }} /></span>
                Waiting for payment
              </span>
              <span className="text-xs text-muted">Pays to {upi?.id}. Check your UPI app, then tap Money received.</span>
            </div>
          </div>
        )}
        {mode === "upi" && !qr && <p className="text-xs bg-sand rounded-xl p-3">Add your UPI ID in Settings → Salon details to show a QR with the amount filled in.</p>}

        {mode === "cash" && (
          <div className="flex flex-col gap-2.5">
            <label className="flex flex-col gap-1.5 text-[13px] font-bold">
              Cash received
              <input inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value.replace(/[^0-9.]/g, ""))} placeholder={String(total)} className="min-h-[58px] rounded-2xl border-2 border-sidebar px-4 text-[26px] font-extrabold" />
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {quick.map((v) => (
                <button key={v} onClick={() => setReceived(String(v))} className={`min-h-10 rounded-xl border text-[13px] font-bold ${receivedNum === v ? "bg-sidebar text-white border-sidebar" : "bg-white border-line"}`}>{money(v)}</button>
              ))}
            </div>
            <div className="flex justify-between items-center bg-[#E9F7EE] rounded-2xl px-4 py-3.5"><span className="font-bold text-[#166534]">Give back</span><strong className="text-2xl text-[#15803D]">{money(change)}</strong></div>
          </div>
        )}

        {(mode === "upi" || mode === "card" || mode === "split") && (
          <div className="flex flex-col gap-2 text-sm">
            {mode === "split" && (
              <label className="flex items-center justify-between gap-2 font-semibold">
                Cash part
                <input inputMode="decimal" value={splitCash} onChange={(e) => setSplitCash(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" className="w-32 min-h-11 text-right border border-line rounded-xl px-2.5" />
              </label>
            )}
            {mode === "split" && (
              <div className="flex justify-between bg-sand rounded-xl p-3"><span>{uae ? "Card part" : "UPI part"}</span><strong>{money(fromPaise(calc.totalP - toPaise(splitCashNum)))}</strong></div>
            )}
            <label className="flex flex-col gap-1.5 font-semibold">
              {mode === "card" ? "Card last 4 digits (optional)" : "UPI reference / UTR (optional)"}
              <input value={reference} onChange={(e) => setReference(e.target.value)} className={field} />
            </label>
          </div>
        )}

        {mode === "credit" &&
          (credit ? (
            <div className="flex flex-col gap-2 text-sm">
              <div className="flex justify-between bg-sand rounded-xl p-3"><span>{credit.name} owes now</span><strong>{money(credit.balance)}</strong></div>
              <label className="flex items-center justify-between gap-2 font-semibold">
                Paid now (optional)
                <input inputMode="decimal" value={creditPaid} onChange={(e) => setCreditPaid(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" className="w-32 min-h-11 text-right border border-line rounded-xl px-2.5" />
              </label>
              {creditNow > 0 && (
                <div className="flex gap-1 p-1 rounded-2xl bg-track">
                  {(["cash", second] as const).map((m) => (
                    <button key={m} onClick={() => setCreditPaidBy(m)} className={`flex-1 min-h-9 rounded-xl text-xs font-bold ${creditPaidBy === m ? "bg-white shadow-sm" : "text-muted"}`}>{m === "cash" ? "Cash" : m === "card" ? "Card" : "UPI"}</button>
                  ))}
                </div>
              )}
              <div className={`flex justify-between rounded-xl p-3 ${overLimit ? "bg-[#FDECEC] text-[#B42318]" : "bg-brand-soft"}`}>
                <span>On credit {money(creditAmt)} · new balance{credit.credit_limit !== null ? ` (limit ${money(credit.credit_limit)})` : ""}</span>
                <strong>{money(newBalance)}</strong>
              </div>
              {overLimit && <p className="text-xs text-[#B42318]">This crosses the credit limit. Take more payment now or raise the limit on the customer.</p>}
            </div>
          ) : (
            <p className="text-sm bg-sand rounded-xl p-3">To give credit, close this, add the customer&apos;s phone number on the bill, and pay again.</p>
          ))}

        {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}

        <button
          onClick={confirm}
          disabled={busy || waiting || (mode === "credit" && (!credit || overLimit))}
          className={`min-h-14 rounded-[18px] text-white font-extrabold text-base disabled:opacity-60 flex items-center justify-center gap-2.5 ${mode === "upi" ? "bg-[#15803D]" : "bg-brand"}`}
        >
          {busy && <span className="size-4 rounded-full border-[2.5px] border-white/35 border-t-white animate-spin" />}
          {busy ? "Saving…" : mode === "credit" ? `Close bill · ${money(creditAmt)} on credit` : mode === "upi" ? `Money received · ${money(total)}` : mode === "cash" ? `Done · close bill ${money(total)}` : `Paid · close bill ${money(total)}`}
        </button>
          </>
        )}
      </div>
    </div>
  );
}

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className={`flex justify-between ${muted ? "text-muted" : ""}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
