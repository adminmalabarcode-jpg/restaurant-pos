"use client";

import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { money } from "@/lib/format";
import type { PaymentMethod } from "@/lib/types";

export interface PaymentInput {
  method: PaymentMethod;
  amount: number;
  tendered?: number;
  reference?: string;
}

type Mode = "cash" | "upi" | "card" | "split";

/** Amounts are handled in paise to match Postgres rounding exactly. */
const toPaise = (n: number) => Math.round(n * 100);
const fromPaise = (p: number) => p / 100;

export function SettleDialog({
  title,
  subtotal,
  deliveryFee,
  taxSum,
  gstLabel,
  allowDiscount = true,
  onClose,
  onConfirm,
}: {
  title: string;
  subtotal: number;
  deliveryFee: number;
  /** Sum of (line amount × GST %) over the bill's lines, as saved on the server. */
  taxSum: number;
  gstLabel: string;
  allowDiscount?: boolean;
  onClose: () => void;
  onConfirm: (payments: PaymentInput[], discount: number) => Promise<void>;
}) {
  const [mode, setMode] = useState<Mode>("cash");
  const [discount, setDiscount] = useState("");
  const [received, setReceived] = useState("");
  const [reference, setReference] = useState("");
  const [splitCash, setSplitCash] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const calc = useMemo(() => {
    const subP = toPaise(subtotal);
    const discP = Math.min(Math.max(toPaise(Number(discount) || 0), 0), subP);
    const baseP = subP - discP;
    // Same as the server: GST on each line, scaled down by the discount, rounded to the paisa.
    // Integer maths (BigInt) so the total matches Postgres exactly.
    const taxU = BigInt(Math.round(taxSum * 10000)); // rupee·% × 10000
    const num = taxU * BigInt(baseP);
    const den = BigInt(100) * BigInt(subP || 1);
    const taxP = subP > 0 ? Number((BigInt(2) * num + den) / (BigInt(2) * den)) : 0;
    const totalP = baseP + taxP + toPaise(deliveryFee);
    return { discP, taxP, totalP };
  }, [subtotal, discount, taxSum, deliveryFee]);

  const total = fromPaise(calc.totalP);
  const receivedNum = Number(received) || 0;
  const change = Math.max(0, receivedNum - total);
  const roundUp = Math.ceil(total / 100) * 100;
  const quick = Array.from(new Set([total, roundUp, roundUp + 100, 500, 2000].filter((v) => v >= total))).slice(0, 4);
  const splitCashNum = Math.min(Math.max(Number(splitCash) || 0, 0), total);

  async function confirm() {
    setError("");
    const discountNum = fromPaise(calc.discP);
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
    } else {
      const upi = fromPaise(calc.totalP - toPaise(splitCashNum));
      payments = [
        { method: "cash", amount: splitCashNum },
        { method: "upi", amount: upi, reference: reference.trim() || undefined },
      ].filter((p) => p.amount > 0) as PaymentInput[];
    }
    setBusy(true);
    try {
      await onConfirm(payments, discountNum);
    } catch (err) {
      setError(err instanceof Error ? err.message : String((err as { message?: string })?.message ?? "Could not settle"));
      setBusy(false);
    }
  }

  const modes: { id: Mode; label: string }[] = [
    { id: "cash", label: "Cash" },
    { id: "upi", label: "UPI" },
    { id: "card", label: "Card" },
    { id: "split", label: "Split" },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-ink/50 flex items-end sm:items-center justify-center" role="dialog" aria-modal aria-label="Settle bill">
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(20px+env(safe-area-inset-bottom))] flex flex-col gap-4 max-h-[95vh] overflow-auto">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold">Settle {title}</h2>
          <button aria-label="Close" onClick={onClose} className="size-11 grid place-items-center rounded-xl border border-line">
            <X size={20} />
          </button>
        </div>

        <div className="bg-sand rounded-2xl p-3 text-sm flex flex-col gap-1">
          <Row label="Subtotal" value={money(subtotal)} />
          {allowDiscount && (
          <label className="flex items-center justify-between gap-2">
            <span>Discount (₹)</span>
            <input
              inputMode="decimal"
              value={discount}
              onChange={(e) => setDiscount(e.target.value.replace(/[^0-9.]/g, ""))}
              placeholder="0"
              className="w-24 min-h-9 text-right border border-line rounded-lg px-2 bg-white"
            />
          </label>
          )}
          <Row label={gstLabel} value={money(fromPaise(calc.taxP))} muted />
          {deliveryFee > 0 && <Row label="Delivery charge" value={money(deliveryFee)} muted />}
          <div className="flex justify-between font-display text-2xl font-bold pt-1 border-t border-line mt-1">
            <span>Total</span>
            <span>{money(total)}</span>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Payment mode">
          {modes.map((m) => (
            <button
              key={m.id}
              role="radio"
              aria-checked={mode === m.id}
              onClick={() => setMode(m.id)}
              className={`min-h-12 rounded-xl text-sm font-semibold border ${
                mode === m.id ? "bg-ink text-white border-ink" : "bg-white border-line"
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
                <span>UPI part</span>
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

        {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}

        <button
          onClick={confirm}
          disabled={busy}
          className="min-h-14 rounded-2xl bg-ok text-white font-bold text-base disabled:opacity-60"
        >
          {busy ? "Settling…" : `Settle and close ${money(total)}`}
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
