"use client";

import { useCallback, useEffect, useState } from "react";
import { loc } from "@/lib/locale";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, FileText, MessageCircle, Phone, Receipt, RotateCcw, Wallet } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { usePrintQueue } from "@/components/PrintQueue";
import { errorText, money } from "@/lib/format";
import { reminderText, whatsappLink, type KhataRow } from "@/lib/khata";

interface Entry {
  at: string;
  kind: "opening" | "bill" | "payment" | "return";
  ref: string;
  ref_id: string | null;
  debit: number;
  credit: number;
  balance: number;
  note: string | null;
}
interface Cust {
  id: string;
  name: string | null;
  phone: string;
  gstin: string | null;
  credit_limit: number | null;
  credit_days: number;
}

export default function CustomerKhata() {
  const supabase = supabaseBrowser();
  const { id } = useParams<{ id: string }>();
  const { restaurant, can } = useStaff();
  const { toast } = useNotify();
  const { enqueue, frame } = usePrintQueue();
  const [cust, setCust] = useState<Cust | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [info, setInfo] = useState<KhataRow | null>(null);
  const [receive, setReceive] = useState(false);

  const load = useCallback(async () => {
    const [c, l, k] = await Promise.all([
      supabase.from("customers").select("id, name, phone, gstin, credit_limit, credit_days").eq("id", id).single(),
      supabase.rpc("customer_ledger", { p_customer: id }),
      supabase.rpc("khata_list", { p_restaurant: restaurant.id }),
    ]);
    if (c.error || l.error) return toast(errorText(c.error || l.error), "error");
    const cc = c.data as Cust;
    setCust({ ...cc, credit_limit: cc.credit_limit === null ? null : Number(cc.credit_limit) });
    setEntries(((l.data ?? []) as Entry[]).map((e) => ({ ...e, debit: Number(e.debit), credit: Number(e.credit), balance: Number(e.balance) })));
    const row = ((k.data ?? []) as KhataRow[]).find((r) => r.id === id);
    setInfo(row ? { ...row, balance: Number(row.balance), overdue_days: Number(row.overdue_days ?? 0) } : null);
  }, [supabase, id, restaurant.id, toast]);

  useEffect(() => {
    load();
  }, [load]);

  if (!cust) return <p className="p-6 text-muted">Loading…</p>;
  const balance = entries.length ? entries[entries.length - 1].balance : 0;
  const pct = cust.credit_limit ? Math.min(100, (balance / cust.credit_limit) * 100) : null;
  const overdue = info?.overdue_days ?? 0;
  const wa = whatsappLink(cust.phone, reminderText({ name: cust.name, business: restaurant.name, balance, upi: restaurant.upi_id, overdueDays: overdue }));

  return (
    <div className="p-4 md:p-6 flex flex-col gap-4 max-w-3xl">
      <div className="flex items-center gap-3">
        <Link href="/khata" aria-label="Back" className="size-11 grid place-items-center rounded-2xl bg-white border border-line">
          <ArrowLeft size={20} />
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-2xl font-bold truncate">{cust.name || cust.phone}</h1>
          <p className="text-sm text-muted truncate">
            {cust.phone}
            {cust.gstin ? ` · ${cust.gstin}` : ""}
          </p>
        </div>
        <a href={`tel:${cust.phone}`} aria-label="Call" className="size-11 grid place-items-center rounded-2xl bg-white border border-line">
          <Phone size={18} />
        </a>
      </div>

      <div className="rounded-3xl bg-sidebar text-sidebar-fg p-5 relative overflow-hidden">
        <div className="absolute -right-12 -top-16 size-48 rounded-full bg-brand opacity-50" aria-hidden />
        <div className="relative flex flex-col gap-3">
          <div className="flex justify-between items-start gap-3">
            <div>
              <div className="text-xs font-semibold opacity-70">Balance due</div>
              <div className="text-4xl font-extrabold tracking-tight">{money(balance)}</div>
            </div>
            {overdue > 0 ? (
              <span className="rounded-full bg-[#FDE68A] text-[#5C3D06] px-3 py-1 text-xs font-extrabold">{overdue} days late</span>
            ) : balance > 0 ? (
              <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold">Pay within {cust.credit_days} days</span>
            ) : (
              <span className="rounded-full bg-[#BBF7D0] text-[#14532D] px-3 py-1 text-xs font-extrabold">All clear</span>
            )}
          </div>
          {pct !== null && (
            <>
              <div className="h-2 rounded-full bg-white/15 overflow-hidden">
                <div className={`h-full rounded-full ${pct >= 100 ? "bg-[#F87171]" : "bg-[#FCD34D]"}`} style={{ width: `${pct}%` }} />
              </div>
              <div className="flex justify-between text-xs font-semibold opacity-80">
                <span>{Math.round(pct)}% of {money(cust.credit_limit!)} limit</span>
                <span>{money(Math.max(0, cust.credit_limit! - balance))} left</span>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {can("settle") && (
          <button onClick={() => setReceive(true)} className="min-h-12 rounded-2xl bg-brand text-white font-bold flex items-center justify-center gap-2">
            <Wallet size={18} aria-hidden /> Receive
          </button>
        )}
        <a href={wa} target="_blank" rel="noreferrer" className="min-h-12 rounded-2xl bg-white border border-line font-bold flex items-center justify-center gap-2">
          <MessageCircle size={18} aria-hidden /> Remind
        </a>
        <button onClick={() => enqueue(`/print/statement/${cust.id}?auto=1`)} className="min-h-12 rounded-2xl bg-white border border-line font-bold flex items-center justify-center gap-2">
          <FileText size={18} aria-hidden /> Statement
        </button>
      </div>

      <h2 className="text-xs font-bold tracking-wider text-muted uppercase px-1">History</h2>
      {entries.length === 0 ? (
        <p className="text-muted text-sm px-1">No credit yet.</p>
      ) : (
        <ul className="bg-white border border-line rounded-2xl divide-y divide-line overflow-hidden">
          {[...entries].reverse().map((e, i) => {
            const Icon = e.kind === "bill" ? Receipt : e.kind === "return" ? RotateCcw : e.kind === "payment" ? Wallet : FileText;
            const up = e.debit > 0;
            return (
              <li key={i} className="flex items-center gap-3 px-4 py-3">
                <span className={`size-10 rounded-xl grid place-items-center shrink-0 ${up ? "bg-[#FDECEC] text-[#B42318]" : "bg-[#E7F6EC] text-[#16743A]"}`}>
                  <Icon size={17} aria-hidden />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold">{e.ref}</span>
                  <span className="block text-xs text-muted truncate">
                    {new Date(e.at).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                    {e.note ? ` · ${e.note}` : ""}
                  </span>
                </span>
                <span className="text-right">
                  <span className={`block font-extrabold ${up ? "text-[#B42318]" : "text-[#16743A]"}`}>
                    {up ? "+" : "−"} {money(up ? e.debit : e.credit)}
                  </span>
                  <span className="block text-xs text-muted">bal {money(e.balance)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {receive && <ReceiveSheet customerId={cust.id} name={cust.name || cust.phone} balance={balance} onClose={() => setReceive(false)} onDone={load} />}
      {frame}
    </div>
  );
}

function ReceiveSheet({ customerId, name, balance, onClose, onDone }: { customerId: string; name: string; balance: number; onClose: () => void; onDone: () => Promise<void> }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [amount, setAmount] = useState(balance > 0 ? String(balance) : "");
  const [method, setMethod] = useState("cash");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return toast("Enter an amount.", "error");
    setBusy(true);
    const { data, error } = await supabase.rpc("receive_payment", { p_customer: customerId, p_amount: n, p_method: method, p_note: note });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(`Received ${money(n)} from ${name}. Balance ${money(Number(data))}.`);
    await onDone();
    onClose();
  }
  return (
    <Sheet title={`Receive from ${name}`} onClose={onClose}>
      <p className="text-sm text-muted -mt-2">Owes {money(balance)}</p>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Amount ({loc().currency})
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="min-h-12 rounded-xl border border-line px-3 font-normal text-lg" />
      </label>
      <div className="flex gap-1 p-1 rounded-2xl bg-track">
        {(loc().code === "AE" ? ["cash", "card", "bank", "cheque"] : ["cash", "upi", "card", "bank", "cheque"]).map((m) => (
          <button key={m} onClick={() => setMethod(m)} className={`flex-1 min-h-10 rounded-xl text-xs font-bold capitalize ${method === m ? "bg-white shadow-sm" : "text-muted"}`}>
            {m === "upi" ? "UPI" : m}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Note
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="UTR, cheque no.…" className="min-h-11 rounded-xl border border-line px-3 font-normal" />
      </label>
      {method === "cash" && <p className="text-xs text-muted">Cash received here is added to the open cash shift.</p>}
      <button disabled={busy} onClick={save} className="min-h-12 rounded-2xl bg-brand text-white font-bold disabled:opacity-60">
        {busy ? "Saving…" : "Save payment"}
      </button>
    </Sheet>
  );
}
