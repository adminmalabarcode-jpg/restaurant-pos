"use client";

import { useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { loc } from "@/lib/locale";
import { X } from "lucide-react";
import { money } from "@/lib/format";
import { benefitAmounts, type BenefitChoice, type ClientBenefits } from "@/lib/loyalty";
import type { PaymentMethod } from "@/lib/types";

export interface PaymentInput {
  method: PaymentMethod;
  amount: number;
  tendered?: number;
  reference?: string;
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
  onClose: () => void;
  onConfirm: (payments: PaymentInput[], discount: number, benefits: { packs: { order_item_id: string; client_offer_id: string }[]; membership: string | null; points: number } | null) => Promise<void>;
}) {
  const [mode, setMode] = useState<Mode>("cash");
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
  const [choice, setChoice] = useState<BenefitChoice>(() => ({
    packs: (client?.packs ?? []).map((p) => p.id),
    membership: Boolean(client?.membership),
    points: 0,
  }));
  const manualNum = Math.min(Math.max(Number(discount) || 0, 0), subtotal);
  const ben = useMemo(() => (client ? benefitAmounts(client, choice, subtotal, manualNum) : null), [client, choice, subtotal, manualNum]);
  const benefitP = ben ? ben.totalP : 0;

  const calc0 = useMemo(() => {
    const subP = toPaise(subtotal);
    const discP = Math.min(Math.max(toPaise(Number(discount) || 0), 0) + benefitP, subP);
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
  }, [subtotal, discount, taxSum, deliveryFee, benefitP]);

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
    const discountNum = fromPaise(Math.min(toPaise(manualNum), calc.discP - benefitP));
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
      setError(err instanceof Error ? err.message : String((err as { message?: string })?.message ?? "Could not settle"));
      setBusy(false);
    }
  }

  const modes: { id: Mode; label: string }[] = [
    { id: "cash", label: "Cash" },
    ...(uae ? [] : [{ id: "upi" as Mode, label: "UPI" }]),
    { id: "card", label: "Card" },
    { id: "split", label: "Split" },
    ...(credit !== undefined ? [{ id: "credit" as Mode, label: "Credit" }] : []),
  ];
  const creditNow = Math.min(Math.max(Number(creditPaid) || 0, 0), total);
  const creditAmt = fromPaise(calc.totalP - toPaise(creditNow));
  const newBalance = credit ? Math.round((credit.balance + creditAmt) * 100) / 100 : 0;
  const overLimit = Boolean(credit && credit.credit_limit !== null && newBalance > credit.credit_limit + 0.009);

  return (
    <div className="fixed inset-0 z-50 bg-ink/50 flex items-end sm:items-center justify-center" role="dialog" aria-modal aria-label="Settle bill">
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(20px+env(safe-area-inset-bottom))] flex flex-col gap-4 max-h-[95vh] overflow-auto">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold">Settle {title}</h2>
          <button aria-label="Close" onClick={onClose} className="size-11 grid place-items-center rounded-full border border-line">
            <X size={20} />
          </button>
        </div>

        <div className="bg-sand rounded-[20px] p-4 text-sm flex flex-col gap-1">
          <Row label="Subtotal" value={money(subtotal)} />
          {allowDiscount && (
          <label className="flex items-center justify-between gap-2">
            <span>Discount ({loc().currency})</span>
            <input
              inputMode="decimal"
              value={discount}
              onChange={(e) => setDiscount(e.target.value.replace(/[^0-9.]/g, ""))}
              placeholder="0"
              className="w-24 min-h-9 text-right border border-line rounded-lg px-2 bg-white"
            />
          </label>
          )}
          {client && ben && (client.packs.length > 0 || client.membership || (client.loyalty && client.points > 0)) && (
            <div className="flex flex-col gap-1.5 py-1.5 my-0.5 border-y border-line">
              <span className="text-xs font-bold text-muted uppercase tracking-wider">{client.name}</span>
              {client.packs.map((p) => (
                <label key={p.id} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <input type="checkbox" checked={choice.packs.includes(p.id)} onChange={(e) => setChoice({ ...choice, packs: e.target.checked ? [...choice.packs, p.id] : choice.packs.filter((x) => x !== p.id) })} className="size-5 accent-brand" />
                    {p.lineName} from {p.name} ({p.left} left)
                  </span>
                  {choice.packs.includes(p.id) && <span className="text-ok font-semibold">−{money(p.unitPrice * Math.min(Math.floor(p.qty), p.left))}</span>}
                </label>
              ))}
              {client.membership && (
                <label className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <input type="checkbox" checked={choice.membership} onChange={(e) => setChoice({ ...choice, membership: e.target.checked })} className="size-5 accent-brand" />
                    {client.membership.name} · {client.membership.pct}% off
                  </span>
                  {choice.membership && <span className="text-ok font-semibold">−{money(fromPaise(ben.memP))}</span>}
                </label>
              )}
              {client.loyalty && client.points > 0 && (
                <label className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <input type="checkbox" disabled={ben.maxPoints === 0} checked={choice.points > 0 && ben.pts > 0} onChange={(e) => setChoice({ ...choice, points: e.target.checked ? client.points : 0 })} className="size-5 accent-brand" />
                    {ben.maxPoints === 0
                      ? `${client.points} points (need ${client.loyalty.min_redeem} to use)`
                      : `Use ${ben.pts > 0 ? ben.pts : ben.maxPoints} of ${client.points} points`}
                  </span>
                  {ben.pts > 0 && <span className="text-ok font-semibold">−{money(fromPaise(ben.ptsP))}</span>}
                </label>
              )}
            </div>
          )}
          {server && server.scP > 0 && <Row label="Service charge" value={money(fromPaise(server.scP))} muted />}
          {server && server.mfP > 0 && <Row label="Municipality fee" value={money(fromPaise(server.mfP))} muted />}
          <Row label={server?.inclusive ? `${gstLabel} (included)` : gstLabel} value={waiting ? "…" : money(fromPaise(calc.taxP))} muted />
          {deliveryFee > 0 && <Row label="Delivery charge" value={money(deliveryFee)} muted />}
          <div className="flex justify-between font-display text-2xl font-bold pt-1 border-t border-line mt-1">
            <span>Total</span>
            <span>{money(total)}</span>
          </div>
        </div>

        <div className={`grid ${modes.length === 5 ? "grid-cols-5" : modes.length === 3 ? "grid-cols-3" : "grid-cols-4"} gap-2`} role="radiogroup" aria-label="Payment mode">
          {modes.map((m) => (
            <button
              key={m.id}
              role="radio"
              aria-checked={mode === m.id}
              onClick={() => setMode(m.id)}
              className={`min-h-12 rounded-full text-sm font-bold ${
                mode === m.id ? "bg-brand text-white" : "bg-sand text-ink"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {mode === "cash" && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              {quick.map((v) => (
                <button key={v} onClick={() => setReceived(String(v))} className="min-h-10 px-3 rounded-lg border border-line bg-sand text-sm font-semibold">
                  {money(v)}
                </button>
              ))}
            </div>
            <label className="flex items-center justify-between gap-2 text-sm">
              Received
              <input
                inputMode="decimal"
                value={received}
                onChange={(e) => setReceived(e.target.value.replace(/[^0-9.]/g, ""))}
                placeholder={String(total)}
                className="w-32 min-h-11 text-right border border-line rounded-lg px-2"
              />
            </label>
            <div className="flex justify-between text-sm bg-sand rounded-xl p-3">
              <span>Return change</span>
              <strong className="text-ok">{money(change)}</strong>
            </div>
          </div>
        )}

        {(mode === "upi" || mode === "card" || mode === "split") && (
          <div className="flex flex-col gap-2 text-sm">
            {mode === "split" && (
              <label className="flex items-center justify-between gap-2">
                Cash part
                <input
                  inputMode="decimal"
                  value={splitCash}
                  onChange={(e) => setSplitCash(e.target.value.replace(/[^0-9.]/g, ""))}
                  placeholder="0"
                  className="w-32 min-h-11 text-right border border-line rounded-lg px-2"
                />
              </label>
            )}
            {mode === "split" && (
              <div className="flex justify-between bg-sand rounded-xl p-3">
                <span>{uae ? "Card part" : "UPI part"}</span>
                <strong>{money(fromPaise(calc.totalP - toPaise(splitCashNum)))}</strong>
              </div>
            )}
            <label className="flex flex-col gap-1">
              {mode === "card" ? "Card last 4 digits (optional)" : "UPI reference / UTR (optional)"}
              <input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                className="min-h-11 border border-line rounded-lg px-3"
              />
            </label>
          </div>
        )}

        {mode === "credit" &&
          (credit ? (
            <div className="flex flex-col gap-2 text-sm">
              <div className="flex justify-between bg-sand rounded-xl p-3">
                <span>{credit.name} owes now</span>
                <strong>{money(credit.balance)}</strong>
              </div>
              <label className="flex items-center justify-between gap-2">
                Paid now (optional)
                <input
                  inputMode="decimal"
                  value={creditPaid}
                  onChange={(e) => setCreditPaid(e.target.value.replace(/[^0-9.]/g, ""))}
                  placeholder="0"
                  className="w-32 min-h-11 text-right border border-line rounded-lg px-2"
                />
              </label>
              {creditNow > 0 && (
                <div className="flex gap-1 p-1 rounded-2xl bg-track">
                  {(["cash", second] as const).map((m) => (
                    <button key={m} onClick={() => setCreditPaidBy(m)} className={`flex-1 min-h-9 rounded-xl text-xs font-bold ${creditPaidBy === m ? "bg-white shadow-sm" : "text-muted"}`}>
                      {m === "cash" ? "Cash" : m === "card" ? "Card" : "UPI"}
                    </button>
                  ))}
                </div>
              )}
              <div className={`flex justify-between rounded-xl p-3 ${overLimit ? "bg-[#FDECEC] text-[#B42318]" : "bg-brand-soft"}`}>
                <span>
                  On credit {money(creditAmt)} · new balance
                  {credit.credit_limit !== null ? ` (limit ${money(credit.credit_limit)})` : ""}
                </span>
                <strong>{money(newBalance)}</strong>
              </div>
              {overLimit && <p className="text-xs text-[#B42318]">This crosses the credit limit. Take more payment now or raise the limit on the customer.</p>}
            </div>
          ) : (
            <p className="text-sm bg-sand rounded-xl p-3">To give credit, close this, type the customer&apos;s phone number on the bill, and settle again.</p>
          ))}

        {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}

        <button
          onClick={confirm}
          disabled={busy || waiting || (mode === "credit" && (!credit || overLimit))}
          className="min-h-14 rounded-full bg-ok text-white font-bold text-base disabled:opacity-60"
        >
          {busy ? "Settling…" : mode === "credit" ? `Settle · ${money(creditAmt)} on credit` : `Settle and close ${money(total)}`}
        </button>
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
