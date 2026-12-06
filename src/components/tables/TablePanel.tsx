"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeftRight, CalendarClock, Merge, Printer, Scissors, Sparkles, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money, timeAgo } from "@/lib/format";
import { loc } from "@/lib/locale";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import type { DiningTable, Order, OrderItem, TableReservation } from "@/lib/types";
import type { TableStatus } from "@/components/tables/TableArt";

type Props = {
  table: DiningTable | null;
  status: TableStatus;
  bills: Order[];
  bookings: TableReservation[];
  tables: DiningTable[];
  billsBy: Record<string, Order[]>;
  statusOf: (t: DiningTable) => TableStatus;
  onReserve: (tableId?: string) => void;
  onChanged: () => void;
  onClose: () => void;
  bare?: boolean;
};

const CHIP: Record<TableStatus, string> = {
  free: "bg-[#e9f7ee] text-[#15803d]",
  seated: "bg-bright text-on-bright",
  billed: "bg-white text-[#141414]",
  reserved: "bg-[#e8f0fd] text-[#1d4ed8]",
  cleaning: "bg-track text-ink-2",
};
const LABEL: Record<TableStatus, string> = { free: "Free", seated: "Eating", billed: "Bill printed", reserved: "Reserved", cleaning: "Cleaning" };
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const btn = "min-h-11 rounded-2xl border border-line bg-white text-[13px] font-bold flex items-center justify-center gap-1.5 px-2 disabled:opacity-50";

/** Right-hand panel (laptop) or sheet (phone) for one table. With no table picked it lists today's bookings. */
export function TablePanel(p: Props) {
  const supabase = supabaseBrowser();
  const { can } = useStaff();
  const { toast, confirm } = useNotify();
  const [billId, setBillId] = useState<string | null>(null);
  const [lines, setLines] = useState<OrderItem[]>([]);
  const [sheet, setSheet] = useState<null | "split" | "move" | "join">(null);
  const bill = p.bills.find((b) => b.id === billId) ?? p.bills[0] ?? null;

  useEffect(() => {
    setBillId(null);
    setSheet(null);
  }, [p.table?.id]);
  useEffect(() => {
    if (!bill) return setLines([]);
    supabase.from("order_items").select("*").eq("order_id", bill.id).order("name").then(({ data }) => setLines((data ?? []) as OrderItem[]));
  }, [supabase, bill?.id, bill?.total]); // eslint-disable-line react-hooks/exhaustive-deps

  async function call(fn: string, args: Record<string, unknown>, ok: string) {
    const { error } = await supabase.rpc(fn, args);
    if (error) {
      toast(errorText(error), "error");
      return false;
    }
    toast(ok, "ok");
    p.onChanged();
    return true;
  }

  const card = "bg-white rounded-[24px] overflow-hidden";
  if (!p.table) {
    return (
      <div className={`${card} p-4 flex flex-col gap-3`}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Today&apos;s bookings</h2>
          <button onClick={() => p.onReserve()} className="h-10 px-4 rounded-full bg-ink text-white text-sm font-bold">Book a table</button>
        </div>
        {p.bookings.length === 0 && <p className="text-sm text-muted py-2">No bookings for the rest of today. Tap a table to start an order.</p>}
        {p.bookings.map((b) => <Booking key={b.id} b={b} tables={p.tables} onDone={p.onChanged} />)}
      </div>
    );
  }

  const t = p.table;
  const nf = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2));
  return (
    <div className={p.bare ? "flex flex-col gap-3" : `${card} flex flex-col`}>
      {!p.bare && (
        <div className="bg-sidebar text-sidebar-fg px-5 py-4 flex items-center justify-between gap-3">
          <strong className="text-lg">Table {t.code}</strong>
          <div className="flex items-center gap-2">
            <span className={`h-7 px-3 rounded-full text-xs font-extrabold flex items-center ${CHIP[p.status]}`}>{LABEL[p.status]}</span>
            <button aria-label="Close" onClick={p.onClose} className="size-9 grid place-items-center rounded-full bg-sidebar-hover"><X size={16} /></button>
          </div>
        </div>
      )}

      {bill ? (
        <>
          {p.bills.length > 1 && (
            <div role="tablist" aria-label="Bills on this table" className={`flex gap-1 p-1 bg-track rounded-full ${p.bare ? "" : "mx-4 mt-4"}`}>
              {p.bills.map((b) => (
                <button key={b.id} role="tab" aria-selected={bill.id === b.id} onClick={() => setBillId(b.id)}
                  className={`flex-1 h-9 rounded-full text-[13px] font-bold ${bill.id === b.id ? "bg-white shadow-sm" : "text-muted"}`}>#{b.bill_no} · {money(b.total)}</button>
              ))}
            </div>
          )}
          <dl className={`grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm ${p.bare ? "" : "px-5 pt-4"}`}>
            <Fact k="Guests" v={bill.guests ? String(bill.guests) : `${t.seats} seats`} />
            <Fact k="Bill" v={`#${bill.bill_no}${bill.bill_printed_at ? " · printed" : ""}`} />
            <Fact k="Seated" v={`${hhmm(bill.created_at)} · ${timeAgo(bill.created_at)}`} />
            <Fact k="Name" v={bill.customer_name || "—"} />
          </dl>
          <ul className={`flex flex-col ${p.bare ? "" : "px-5"} pt-1`}>
            {lines.map((l) => (
              <li key={l.id} className="grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-3 min-h-11 border-b border-sand last:border-0">
                <span className="size-8 rounded-[10px] bg-sand grid place-items-center text-[13px] font-extrabold">{nf(Number(l.qty))}</span>
                <span className="text-sm font-semibold truncate">{l.name}</span>
                <span className="text-sm font-bold">{money(Number(l.unit_price) * Number(l.qty))}</span>
              </li>
            ))}
          </ul>
          <div className={`flex flex-col gap-1 text-[13px] text-muted ${p.bare ? "" : "px-5"}`}>
            <div className="flex justify-between"><span>Items</span><span>{money(bill.subtotal)}</span></div>
            {Number(bill.service_charge) > 0 && <div className="flex justify-between"><span>Service charge</span><span>{money(bill.service_charge)}</span></div>}
            <div className="flex justify-between"><span>{loc().taxName}{bill.tax_inclusive ? " (included)" : ""}</span><span>{money(bill.tax)}</span></div>
          </div>
          <div className={`h-12 rounded-2xl bg-brand-soft text-brand-text px-4 flex items-center justify-between ${p.bare ? "" : "mx-5"}`}>
            <strong>To pay</strong><strong className="text-xl">{money(bill.total)}</strong>
          </div>
          <div className={`grid grid-cols-3 gap-2 ${p.bare ? "" : "p-5 pt-1"}`}>
            {can("settle") && (
              <Link href={`/pos?order=${bill.id}&pay=1`} className="col-span-3 min-h-12 rounded-2xl bg-brand text-white font-extrabold flex items-center justify-center">Take payment</Link>
            )}
            <Link href={`/pos?order=${bill.id}`} className={btn}>Add items</Link>
            <button onClick={() => window.open(`/print/bill/${bill.id}`, "_blank")} className={btn}><Printer size={15} aria-hidden /> Print</button>
            <button onClick={() => setSheet("split")} disabled={lines.length < 1 || (lines.length === 1 && Number(lines[0].qty) < 2)} className={btn}><Scissors size={15} aria-hidden /> Split</button>
            <button onClick={() => setSheet("move")} className={btn}><ArrowLeftRight size={15} aria-hidden /> Move</button>
            <button onClick={() => setSheet("join")} className={btn}><Merge size={15} aria-hidden /> Join</button>
            <button onClick={() => p.onReserve(t.id)} className={btn}><CalendarClock size={15} aria-hidden /> Book</button>
          </div>
        </>
      ) : (
        <div className={`flex flex-col gap-3 ${p.bare ? "" : "p-5"}`}>
          <p className="text-sm text-muted">{t.seats} seats{p.status === "cleaning" && t.cleaning_since ? ` · guests left ${timeAgo(t.cleaning_since)} ago` : ""}</p>
          {p.status === "cleaning" && (
            <button onClick={() => call("set_table_clean", { p_table: t.id }, `Table ${t.code} is ready`)} className="min-h-12 rounded-2xl bg-ink text-white font-bold flex items-center justify-center gap-2">
              <Sparkles size={17} aria-hidden /> Mark clean
            </button>
          )}
          {p.bookings.map((b) => <Booking key={b.id} b={b} tables={p.tables} onDone={p.onChanged} />)}
          <div className="grid grid-cols-2 gap-2">
            <Link href={`/pos?table=${t.id}`} className="min-h-12 rounded-2xl bg-brand text-white font-extrabold flex items-center justify-center">Start order</Link>
            <button onClick={() => p.onReserve(t.id)} className="min-h-12 rounded-2xl border border-line bg-white font-bold flex items-center justify-center gap-2"><CalendarClock size={17} aria-hidden /> Book</button>
          </div>
        </div>
      )}

      {sheet === "split" && bill && (
        <SplitSheet bill={bill} lines={lines} onClose={() => setSheet(null)}
          onDone={async (picked) => {
            const { data, error } = await supabase.rpc("split_bill", { p_order: bill.id, p_lines: picked });
            if (error) return toast(errorText(error), "error");
            toast(`New bill #${(data as { bill_no: number }).bill_no} on table ${t.code}`, "ok");
            setSheet(null);
            setBillId((data as { id: string }).id);
            p.onChanged();
          }} />
      )}
      {sheet === "move" && bill && (
        <Sheet title={`Move bill #${bill.bill_no} to`} onClose={() => setSheet(null)}>
          <p className="text-sm text-muted">Free tables. Food still coming follows the guests.</p>
          <div className="grid grid-cols-3 gap-2">
            {p.tables.filter((x) => x.id !== t.id && !(p.billsBy[x.id]?.length)).map((x) => (
              <button key={x.id} onClick={async () => { if (await call("move_table", { p_order: bill.id, p_table: x.id }, `Moved to table ${x.code}`)) { setSheet(null); p.onClose(); } }}
                className="min-h-16 rounded-2xl border border-line bg-white flex flex-col items-center justify-center">
                <span className="font-extrabold text-lg">{x.code}</span>
                <span className="text-[11px] font-bold text-muted">{x.seats} seats{p.statusOf(x) !== "free" ? ` · ${LABEL[p.statusOf(x)].toLowerCase()}` : ""}</span>
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {sheet === "join" && bill && (
        <Sheet title={`Join into bill #${bill.bill_no}`} onClose={() => setSheet(null)}>
          <p className="text-sm text-muted">Pick the bill to bring onto table {t.code}. Its items and kitchen orders move here; that bill closes.</p>
          {(() => {
            const others = Object.entries(p.billsBy).flatMap(([tid, list]) => list.filter((b) => b.id !== bill.id).map((b) => ({ b, code: p.tables.find((x) => x.id === tid)?.code ?? "" })));
            if (!others.length) return <p className="text-sm text-muted">No other open dine-in bill to join.</p>;
            return others.map(({ b, code }) => (
              <button key={b.id} onClick={async () => {
                if (!(await confirm({ title: `Join bill #${b.bill_no} into #${bill.bill_no}?`, body: `Table ${code}'s items move to table ${t.code}. This cannot be undone.`, confirmLabel: "Join bills", cancelLabel: "Back" }))) return;
                if (await call("join_bills", { p_from: b.id, p_into: bill.id }, `Bills joined on table ${t.code}`)) setSheet(null);
              }} className="min-h-14 rounded-2xl border border-line bg-white px-4 grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-3 text-left">
                <span className="font-extrabold text-lg">{code}</span>
                <span className="text-sm text-muted truncate">Bill #{b.bill_no}{b.customer_name ? ` · ${b.customer_name}` : ""}</span>
                <span className="font-bold">{money(b.total)}</span>
              </button>
            ));
          })()}
        </Sheet>
      )}
    </div>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-muted">{k}</dt>
      <dd className="font-bold truncate">{v}</dd>
    </div>
  );
}

function SplitSheet({ bill, lines, onClose, onDone }: { bill: Order; lines: OrderItem[]; onClose: () => void; onDone: (picked: { id: string; qty: number }[]) => void }) {
  const [q, setQ] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const picked = lines.filter((l) => (q[l.id] ?? 0) > 0).map((l) => ({ id: l.id, qty: q[l.id] }));
  const amount = lines.reduce((a, l) => a + Number(l.unit_price) * (q[l.id] ?? 0), 0);
  const leftCount = lines.reduce((a, l) => a + Number(l.qty) - (q[l.id] ?? 0), 0);
  return (
    <Sheet title={`Split bill #${bill.bill_no}`} onClose={onClose}>
      <p className="text-sm text-muted">Choose what goes on the new bill. Everything else stays on #{bill.bill_no}.</p>
      <ul className="flex flex-col">
        {lines.map((l) => {
          const max = Number(l.qty);
          const v = q[l.id] ?? 0;
          const whole = Number.isInteger(max);
          return (
            <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_120px] items-center gap-3 min-h-14 border-b border-sand">
              <span className="min-w-0"><span className="block text-sm font-bold truncate">{l.name}</span><span className="text-xs text-muted">{whole ? max : max.toFixed(2)} on bill · {money(l.unit_price)} each</span></span>
              {whole ? (
                <span className="grid grid-cols-[40px_minmax(0,1fr)_40px] h-10 rounded-full bg-sand overflow-hidden">
                  <button aria-label={`Fewer ${l.name}`} onClick={() => setQ({ ...q, [l.id]: Math.max(0, v - 1) })} className="text-lg font-bold">−</button>
                  <span className="grid place-items-center font-extrabold">{v}</span>
                  <button aria-label={`More ${l.name}`} onClick={() => setQ({ ...q, [l.id]: Math.min(max, v + 1) })} className="text-lg font-bold">+</button>
                </span>
              ) : (
                <button onClick={() => setQ({ ...q, [l.id]: v ? 0 : max })} aria-pressed={v > 0} className={`h-10 rounded-full text-sm font-bold border ${v ? "bg-brand text-white border-brand" : "bg-white border-line"}`}>{v ? "Moving" : "Move all"}</button>
              )}
            </li>
          );
        })}
      </ul>
      <button disabled={busy || picked.length === 0 || leftCount <= 0} onClick={async () => { setBusy(true); await onDone(picked); setBusy(false); }}
        className="min-h-14 rounded-2xl bg-brand text-white font-extrabold disabled:opacity-50">
        {leftCount <= 0 ? "Leave something on the first bill" : picked.length ? `Make new bill · ${money(amount)} before tax` : "Choose items"}
      </button>
    </Sheet>
  );
}

function Booking({ b, tables, onDone }: { b: TableReservation; tables: DiningTable[]; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const code = tables.find((t) => t.id === b.table_id)?.code;
  const late = new Date(b.at).getTime() < Date.now() - 15 * 60_000;
  async function set(status: string) {
    const { error } = await supabase.rpc("set_reservation_status", { p_id: b.id, p_status: status });
    if (error) return toast(errorText(error), "error");
    onDone();
  }
  return (
    <div className="rounded-2xl border border-line p-3 flex flex-col gap-2">
      <div className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-3">
        <span className={`h-10 rounded-xl grid place-items-center text-sm font-extrabold ${late ? "bg-[#fdecec] text-[#b91c1c]" : "bg-[#e8f0fd] text-[#1d4ed8]"}`}>{hhmm(b.at)}</span>
        <span className="min-w-0"><span className="block font-bold truncate">{b.guest_name}</span><span className="block text-xs text-muted truncate">{b.guests} people{code ? ` · table ${code}` : " · no table yet"}{b.phone ? ` · ${b.phone}` : ""}</span></span>
      </div>
      {b.note && <p className="text-xs text-ink-2">{b.note}</p>}
      <div className="grid grid-cols-3 gap-2">
        {b.table_id ? (
          <Link href={`/pos?table=${b.table_id}`} onClick={() => set("seated")} className="min-h-10 rounded-xl bg-brand text-white text-[13px] font-bold grid place-items-center">Seat now</Link>
        ) : (
          <button onClick={() => set("seated")} className="min-h-10 rounded-xl bg-brand text-white text-[13px] font-bold">Arrived</button>
        )}
        <button onClick={() => set("no_show")} className="min-h-10 rounded-xl border border-line text-[13px] font-bold">No-show</button>
        <button onClick={() => set("cancelled")} className="min-h-10 rounded-xl border border-line text-[13px] font-bold text-nonveg">Cancel</button>
      </div>
    </div>
  );
}

/** Book a table for later today or another day. */
export function ReserveSheet({ tables, tableId, onClose, onSaved }: { tables: DiningTable[]; tableId?: string; onClose: () => void; onSaved: () => void }) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const d = new Date(Date.now() + 60 * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [guests, setGuests] = useState(2);
  const [day, setDay] = useState(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  const [time, setTime] = useState(`${pad(d.getHours())}:00`);
  const [table, setTable] = useState(tableId ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const field = "min-h-12 rounded-xl border border-line px-3 text-[15px] bg-white";
  async function save() {
    setBusy(true);
    setError("");
    const at = new Date(`${day}T${time}:00`);
    const { error } = await supabase.rpc("save_reservation", {
      p_restaurant: restaurant.id, p_id: null,
      p_info: { guest_name: name, phone, guests, at: at.toISOString(), table_id: table || null, note },
    });
    setBusy(false);
    if (error) return setError(errorText(error));
    toast("Table booked", "ok");
    onSaved();
  }
  return (
    <Sheet title="Book a table" onClose={onClose}>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs font-bold text-muted">Date<input type="date" value={day} onChange={(e) => setDay(e.target.value)} className={field} /></label>
        <label className="flex flex-col gap-1 text-xs font-bold text-muted">Time<input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={field} /></label>
      </div>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Name<input value={name} onChange={(e) => setName(e.target.value)} className={field} /></label>
      <div className="grid grid-cols-[minmax(0,1fr)_132px] gap-2 items-end">
        <label className="flex flex-col gap-1 text-xs font-bold text-muted">Mobile<input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" className={field} /></label>
        <div className="flex flex-col gap-1 text-xs font-bold text-muted">People
          <span className="grid grid-cols-[44px_minmax(0,1fr)_44px] h-12 rounded-xl border border-line overflow-hidden text-ink">
            <button aria-label="Fewer people" onClick={() => setGuests(Math.max(1, guests - 1))} className="bg-sand text-lg font-bold">−</button>
            <span className="grid place-items-center text-base font-extrabold">{guests}</span>
            <button aria-label="More people" onClick={() => setGuests(Math.min(100, guests + 1))} className="bg-sand text-lg font-bold">+</button>
          </span>
        </div>
      </div>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Table
        <select value={table} onChange={(e) => setTable(e.target.value)} className={field}>
          <option value="">Decide when they come</option>
          {tables.filter((t) => t.seats >= Math.min(guests, Math.max(...tables.map((x) => x.seats)))).map((t) => <option key={t.id} value={t.id}>{t.code} · {t.seats} seats</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-bold text-muted">Note (optional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Birthday, high chair…" className={field} /></label>
      {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
      <button disabled={busy || !name.trim()} onClick={save} className="min-h-14 rounded-2xl bg-brand text-white font-extrabold disabled:opacity-50">{busy ? "Saving…" : "Book table"}</button>
    </Sheet>
  );
}
