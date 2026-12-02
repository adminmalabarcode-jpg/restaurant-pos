"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, BookOpen, ChevronRight, MessageCircle, Search } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText, money, timeAgo } from "@/lib/format";
import { reminderText, whatsappLink, type KhataRow } from "@/lib/khata";

export default function KhataPage() {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const [rows, setRows] = useState<KhataRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | "overdue" | "limit">("all");
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("khata_list", { p_restaurant: restaurant.id });
    if (error) toast(errorText(error), "error");
    setRows(
      ((data ?? []) as KhataRow[]).map((r) => ({
        ...r,
        balance: Number(r.balance),
        credit_limit: r.credit_limit === null ? null : Number(r.credit_limit),
        overdue_days: Number(r.overdue_days ?? 0),
      })),
    );
    setLoading(false);
  }, [supabase, restaurant.id, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const total = rows.reduce((s, r) => s + r.balance, 0);
  const overdue = rows.filter((r) => r.overdue_days > 0);
  const overLimit = rows.filter((r) => r.credit_limit !== null && r.balance > r.credit_limit);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (filter === "all" || (filter === "overdue" ? r.overdue_days > 0 : r.credit_limit !== null && r.balance >= r.credit_limit * 0.9)) &&
        (!q || (r.name ?? "").toLowerCase().includes(q) || r.phone.includes(q)),
    );
  }, [rows, filter, search]);

  return (
    <div className="p-4 md:p-6 flex flex-col gap-4 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-bold">Khata</h1>
        <p className="text-sm text-muted">Money customers owe you</p>
      </div>

      <div className="rounded-3xl bg-sidebar text-sidebar-fg p-5 relative overflow-hidden">
        <div className="absolute -right-12 -top-16 size-48 rounded-full bg-brand opacity-50" aria-hidden />
        <div className="relative">
          <div className="text-xs font-semibold opacity-70">To collect</div>
          <div className="text-3xl md:text-4xl font-extrabold tracking-tight">{money(total)}</div>
          <div className="flex flex-wrap gap-2 mt-3 text-xs font-bold">
            <span className="rounded-full bg-white/15 px-3 py-1">{rows.length} customers</span>
            {overdue.length > 0 && <span className="rounded-full bg-[#FDE68A] text-[#5C3D06] px-3 py-1">{overdue.length} overdue</span>}
            {overLimit.length > 0 && <span className="rounded-full bg-[#FCA5A5] text-[#7F1D1D] px-3 py-1">{overLimit.length} over limit</span>}
          </div>
        </div>
      </div>

      <label className="flex items-center gap-2 bg-white border border-line rounded-2xl px-4 min-h-12">
        <Search size={18} className="text-muted" aria-hidden />
        <span className="sr-only">Search</span>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or phone" className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
      </label>

      <div className="flex gap-1 p-1 rounded-2xl bg-track max-w-md">
        {(
          [
            ["all", `All · ${rows.length}`],
            ["overdue", `Overdue · ${overdue.length}`],
            ["limit", "Near limit"],
          ] as const
        ).map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} className={`flex-1 min-h-10 rounded-xl text-sm font-bold ${filter === k ? "bg-white shadow-sm" : "text-muted"}`}>
            {l}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-muted">Loading…</p>
      ) : shown.length === 0 ? (
        <div className="bg-white border border-line rounded-2xl p-8 text-center text-muted flex flex-col items-center gap-2">
          <BookOpen size={28} aria-hidden />
          {rows.length === 0 ? "Nobody owes you money. Give credit from the Settle screen (Credit)." : "Nothing here."}
        </div>
      ) : (
        <ul className="bg-white border border-line rounded-2xl divide-y divide-line overflow-hidden">
          {shown.map((r) => {
            const pct = r.credit_limit ? Math.min(100, (r.balance / r.credit_limit) * 100) : null;
            return (
              <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                <Link href={`/khata/${r.id}`} className="flex-1 min-w-0 flex items-center gap-3">
                  <span className="size-11 rounded-full bg-brand-soft text-brand font-extrabold grid place-items-center shrink-0">
                    {(r.name || r.phone).slice(0, 2).toUpperCase()}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold truncate">{r.name || r.phone}</span>
                    <span className="block text-xs text-muted truncate">
                      {r.overdue_days > 0 ? (
                        <span className="text-[#B42318] font-bold inline-flex items-center gap-1">
                          <AlertTriangle size={12} aria-hidden /> {r.overdue_days} days late
                        </span>
                      ) : r.due_since ? (
                        `Due since ${new Date(r.due_since).toLocaleDateString("en-IN")}`
                      ) : (
                        ""
                      )}
                      {r.last_payment ? ` · paid ${timeAgo(r.last_payment)}` : ""}
                    </span>
                    {pct !== null && (
                      <span className="block h-1.5 rounded-full bg-track mt-1.5 overflow-hidden max-w-40">
                        <span className={`block h-full rounded-full ${pct >= 100 ? "bg-nonveg" : pct >= 80 ? "bg-[#D97706]" : "bg-brand"}`} style={{ width: `${pct}%` }} />
                      </span>
                    )}
                  </span>
                  <span className="font-extrabold">{money(r.balance)}</span>
                  <ChevronRight size={16} className="text-muted" aria-hidden />
                </Link>
                <a
                  href={whatsappLink(r.phone, reminderText({ name: r.name, business: restaurant.name, balance: r.balance, upi: restaurant.upi_id, overdueDays: r.overdue_days }))}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Send WhatsApp reminder to ${r.name || r.phone}`}
                  className="size-10 rounded-xl bg-[#E7F6EC] text-[#16743A] grid place-items-center shrink-0"
                >
                  <MessageCircle size={18} />
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
