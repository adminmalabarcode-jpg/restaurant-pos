"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { loc } from "@/lib/locale";
import { ArrowDownCircle, ArrowUpCircle, Printer, Wallet } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText, money, timeOf } from "@/lib/format";
import { METHOD_LABEL, type ShiftSummary } from "@/lib/report-types";
import { usePrintQueue } from "@/components/PrintQueue";

const NOTES_IN = [500, 200, 100, 50, 20, 10];
const NOTES_AE = [1000, 500, 200, 100, 50, 20, 10, 5];

export default function ShiftPage() {
  const supabase = supabaseBrowser();
  const { restaurant, can } = useStaff();
  const { confirm } = useNotify();
  const { enqueue, frame } = usePrintQueue();
  const [summary, setSummary] = useState<ShiftSummary | null>(null);
  const [lastClosed, setLastClosed] = useState<ShiftSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // open shift form
  const [opening, setOpening] = useState("");
  // cash in/out form
  const [move, setMove] = useState<{ kind: "in" | "out"; amount: string; reason: string } | null>(null);
  // close form
  const [closing, setClosing] = useState(false);
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [coins, setCoins] = useState("");
  const [direct, setDirect] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const { data: open, error } = await supabase
      .from("shifts")
      .select("id")
      .eq("restaurant_id", restaurant.id)
      .eq("status", "open")
      .maybeSingle();
    if (error) {
      setError(errorText(error));
      setLoading(false);
      return;
    }
    if (open) {
      const { data, error: e2 } = await supabase.rpc("shift_summary", { p_shift: open.id });
      if (e2) setError(errorText(e2));
      setSummary((data as ShiftSummary) ?? null);
    } else {
      setSummary(null);
      const { data: last } = await supabase
        .from("shifts")
        .select("summary")
        .eq("restaurant_id", restaurant.id)
        .eq("status", "closed")
        .order("closed_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      setLastClosed((last?.summary as ShiftSummary) ?? null);
    }
    setLoading(false);
  }, [supabase, restaurant.id]);

  useEffect(() => {
    load();
    const t = window.setInterval(load, 30_000);
    return () => window.clearInterval(t);
  }, [load]);

  const noteTotal = useMemo(
    () => (loc().code === "AE" ? NOTES_AE : NOTES_IN).reduce((s, n) => s + n * (Number(counts[n]) || 0), 0) + (Number(coins) || 0),
    [counts, coins],
  );
  const counted = direct !== "" ? Number(direct) || 0 : noteTotal;
  const diff = summary ? Math.round((counted - Number(summary.expected_cash)) * 100) / 100 : 0;

  async function run(fn: () => PromiseLike<{ error: unknown }>, after?: () => void) {
    setBusy(true);
    setError("");
    const { error } = await fn();
    setBusy(false);
    if (error) return setError(errorText(error));
    after?.();
    load();
  }

  async function openShift(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(opening);
    if (opening === "" || !Number.isFinite(amt) || amt < 0) return setError("Enter the cash in the drawer now (0 if empty).");
    await run(() => supabase.rpc("open_shift", { p_restaurant: restaurant.id, p_opening_cash: amt }), () => setOpening(""));
  }

  async function saveMove(e: React.FormEvent) {
    e.preventDefault();
    if (!move || !summary) return;
    const amt = Number(move.amount);
    if (!amt || amt <= 0) return setError("Enter an amount.");
    if (!move.reason.trim()) return setError("Enter a reason, e.g. vegetables, gas, change.");
    await run(
      () => supabase.rpc("add_cash_movement", { p_shift: summary.shift_id, p_kind: move.kind, p_amount: amt, p_reason: move.reason.trim() }),
      () => setMove(null),
    );
  }

  async function closeShift() {
    if (!summary) return;
    if (
      summary.open_bills > 0 &&
      !(await confirm({
        title: `${summary.open_bills} bill(s) are still open`,
        body: "They stay open and will count in the next shift. Close this shift anyway?",
        confirmLabel: "Close shift",
      }))
    )
      return;
    const id = summary.shift_id;
    await run(
      () => supabase.rpc("close_shift", { p_shift: id, p_counted_cash: counted, p_note: note }),
      () => {
        setClosing(false);
        setCounts({});
        setCoins("");
        setDirect("");
        setNote("");
        enqueue(`/print/shift/${id}?auto=1`);
      },
    );
  }

  if (loading) return <p className="p-6 text-muted">Loading shift…</p>;

  if (!can("shift")) {
    return <p className="p-6 text-muted">You do not have permission to handle the cash shift. Ask the owner.</p>;
  }

  return (
    <div className="p-4 md:p-6 flex flex-col gap-4 max-w-2xl">
      <h1 className="font-display text-2xl font-bold">Cash shift</h1>
      {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}

      {!summary && (
        <>
          <form onSubmit={openShift} className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-3">
            <div>
              <h2 className="font-semibold text-lg">Open a shift</h2>
              <p className="text-sm text-muted">Count the cash in the drawer before you start billing.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {[0, 500, 1000, 2000].map((v) => (
                <button type="button" key={v} onClick={() => setOpening(String(v))} className="min-h-10 px-3 rounded-lg border border-line bg-sand text-sm font-semibold">
                  {money(v)}
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Opening cash ({loc().currency})
              <input
                inputMode="decimal"
                value={opening}
                onChange={(e) => setOpening(e.target.value.replace(/[^0-9.]/g, ""))}
                className="min-h-12 rounded-xl border border-line px-3 text-lg font-normal"
              />
            </label>
            <button disabled={busy} className="min-h-12 rounded-xl bg-brand text-white font-bold disabled:opacity-60">
              {busy ? "Opening…" : "Open shift"}
            </button>
          </form>

          {lastClosed && (
            <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">Last shift</h2>
                <button onClick={() => enqueue(`/print/shift/${lastClosed.shift_id}?auto=1`)} className="flex items-center gap-1.5 text-sm font-semibold min-h-10 px-3 rounded-lg border border-line">
                  <Printer size={16} /> Print
                </button>
              </div>
              <Row label="Time" value={`${timeOf(lastClosed.opened_at)} – ${timeOf(lastClosed.closed_at)}`} />
              <Row label="Sales" value={`${money(lastClosed.sales)} · ${lastClosed.bills} bills`} />
              <Row label="Expected cash" value={money(lastClosed.expected_cash)} />
              <Row label="Counted cash" value={money(lastClosed.counted_cash)} />
              <DiffRow diff={Number(lastClosed.difference)} />
            </section>
          )}
        </>
      )}

      {summary && (
        <>
          <section className="bg-ink text-white rounded-2xl p-4 flex flex-col gap-1">
            <div className="text-sm text-orange-200 flex items-center gap-2">
              <Wallet size={16} aria-hidden /> Shift open since {timeOf(summary.opened_at)}
            </div>
            <div className="text-sm">Cash that should be in the drawer now</div>
            <div className="font-display text-4xl font-bold">{money(summary.expected_cash)}</div>
          </section>

          <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-1.5">
            <Row label="Opening cash" value={money(summary.opening_cash)} />
            <Row label="+ Cash sales" value={money(summary.cash_sales)} />
            {Number(summary.khata_cash) > 0 && <Row label="+ Khata collected (cash)" value={money(Number(summary.khata_cash))} />}
            {Number(summary.cash_refunds) > 0 && <Row label="− Cash refunds (returns)" value={money(Number(summary.cash_refunds))} />}
            <Row label="+ Cash added" value={money(summary.cash_in)} />
            <Row label="− Cash paid out" value={money(summary.cash_out)} />
            <div className="border-t border-line my-1" />
            {Object.entries(summary.payments)
              .filter(([m]) => m !== "cash")
              .map(([m, v]) => (
                <Row key={m} label={`${METHOD_LABEL[m] ?? m} (not in drawer)`} value={money(v)} muted />
              ))}
            <Row label="Bills settled" value={`${summary.bills} · ${money(summary.sales)}`} muted />
            {summary.discounts > 0 && <Row label="Discounts" value={money(summary.discounts)} muted />}
            {summary.open_bills > 0 && (
              <p className="text-sm text-brand font-semibold">{summary.open_bills} bill(s) still open</p>
            )}
          </section>

          {summary.movements.length > 0 && (
            <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-1.5">
              <h2 className="font-semibold">Cash in / out</h2>
              {summary.movements.map((m, i) => (
                <Row key={i} label={`${timeOf(m.at)} · ${m.reason}`} value={`${m.kind === "out" ? "−" : "+"}${money(m.amount)}`} />
              ))}
            </section>
          )}

          {!closing && !move && (
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setMove({ kind: "out", amount: "", reason: "" })} className="min-h-12 rounded-xl border border-ink font-semibold flex items-center justify-center gap-2">
                <ArrowUpCircle size={18} /> Cash out
              </button>
              <button onClick={() => setMove({ kind: "in", amount: "", reason: "" })} className="min-h-12 rounded-xl border border-ink font-semibold flex items-center justify-center gap-2">
                <ArrowDownCircle size={18} /> Cash in
              </button>
              <button onClick={() => setClosing(true)} className="col-span-2 min-h-13 rounded-xl bg-brand text-white font-bold">
                Close shift
              </button>
            </div>
          )}

          {move && (
            <form onSubmit={saveMove} className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-3">
              <h2 className="font-semibold">{move.kind === "out" ? "Cash paid out of the drawer" : "Cash added to the drawer"}</h2>
              <input
                aria-label="Amount"
                inputMode="decimal"
                placeholder={`Amount (${loc().currency})`}
                value={move.amount}
                onChange={(e) => setMove({ ...move, amount: e.target.value.replace(/[^0-9.]/g, "") })}
                className="min-h-12 rounded-xl border border-line px-3"
              />
              <input
                aria-label="Reason"
                placeholder={move.kind === "out" ? "Vegetables, gas, staff advance…" : "Change from owner…"}
                value={move.reason}
                onChange={(e) => setMove({ ...move, reason: e.target.value })}
                className="min-h-12 rounded-xl border border-line px-3"
              />
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setMove(null)} className="min-h-12 rounded-xl border border-line font-semibold">Cancel</button>
                <button disabled={busy} className="min-h-12 rounded-xl bg-ink text-white font-bold disabled:opacity-60">Save</button>
              </div>
            </form>
          )}

          {closing && (
            <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-3">
              <div>
                <h2 className="font-semibold text-lg">Close shift</h2>
                <p className="text-sm text-muted">Count the cash in the drawer. Enter the number of notes, or type the total.</p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {(loc().code === "AE" ? NOTES_AE : NOTES_IN).map((n) => (
                  <label key={n} className="flex items-center gap-2 text-sm">
                    <span className="w-16 font-semibold">{loc().symbol}{n} ×</span>
                    <input
                      inputMode="numeric"
                      value={counts[n] ?? ""}
                      onChange={(e) => {
                        setDirect("");
                        setCounts({ ...counts, [n]: e.target.value.replace(/\D/g, "") });
                      }}
                      className="w-full min-h-10 rounded-lg border border-line px-2"
                    />
                  </label>
                ))}
                <label className="flex items-center gap-2 text-sm">
                  <span className="w-14 font-semibold">Coins</span>
                  <input
                    inputMode="decimal"
                    value={coins}
                    onChange={(e) => {
                      setDirect("");
                      setCoins(e.target.value.replace(/[^0-9.]/g, ""));
                    }}
                    className="w-full min-h-10 rounded-lg border border-line px-2"
                  />
                </label>
              </div>
              <label className="flex items-center justify-between gap-2 text-sm font-semibold">
                Or total counted ({loc().currency})
                <input
                  inputMode="decimal"
                  value={direct}
                  placeholder={String(noteTotal)}
                  onChange={(e) => setDirect(e.target.value.replace(/[^0-9.]/g, ""))}
                  className="w-32 min-h-10 rounded-lg border border-line px-2 text-right font-normal"
                />
              </label>
              <div className="bg-sand rounded-xl p-3 flex flex-col gap-1 text-sm">
                <Row label="Expected" value={money(summary.expected_cash)} />
                <Row label="Counted" value={money(counted)} />
                <DiffRow diff={diff} />
              </div>
              <input
                aria-label="Note"
                placeholder="Note (optional), e.g. reason for difference"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="min-h-11 rounded-xl border border-line px-3"
              />
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => setClosing(false)} className="min-h-12 rounded-xl border border-line font-semibold">Back</button>
                <button disabled={busy} onClick={closeShift} className="min-h-12 rounded-xl bg-ok text-white font-bold disabled:opacity-60">
                  {busy ? "Closing…" : "Close and print"}
                </button>
              </div>
            </section>
          )}
        </>
      )}
      {frame}
    </div>
  );
}

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 text-sm ${muted ? "text-muted" : ""}`}>
      <span>{label}</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}

function DiffRow({ diff }: { diff: number }) {
  const label = diff === 0 ? "Matched" : diff < 0 ? `Short by ${money(-diff)}` : `Extra ${money(diff)}`;
  const cls = diff === 0 ? "text-ok" : diff < 0 ? "text-nonveg" : "text-blue-700";
  return (
    <div className="flex justify-between text-sm font-bold">
      <span>Difference</span>
      <span className={cls}>{label}</span>
    </div>
  );
}
