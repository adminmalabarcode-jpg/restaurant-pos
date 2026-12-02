"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, FileText, Plus, Search } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText, money } from "@/lib/format";
import { QUOTE_STATUS, type QuoteRow } from "@/lib/quotes";

export default function QuotesPage() {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const [rows, setRows] = useState<QuoteRow[]>([]);
  const [filter, setFilter] = useState<"open" | "billed" | "all">("open");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase
      .from("quotes")
      .select("id, quote_no, customer_name, customer_phone, site_address, status, total, valid_until, created_at")
      .eq("restaurant_id", restaurant.id)
      .order("created_at", { ascending: false })
      .limit(200)
      .then(({ data, error }: { data: QuoteRow[] | null; error: unknown }) => {
        if (error) toast(errorText(error), "error");
        setRows((data ?? []).map((r) => ({ ...r, total: Number(r.total) })));
        setLoading(false);
      });
  }, [supabase, restaurant.id, toast]);

  const today = new Date().toLocaleDateString("en-CA");
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (filter === "all" || (filter === "billed" ? r.status === "billed" : ["draft", "sent", "accepted"].includes(r.status))) &&
        (!q || `q-${r.quote_no}`.includes(q) || (r.customer_name ?? "").toLowerCase().includes(q) || (r.customer_phone ?? "").includes(q)),
    );
  }, [rows, filter, search]);
  const openValue = rows.filter((r) => ["draft", "sent", "accepted"].includes(r.status)).reduce((s, r) => s + r.total, 0);

  return (
    <div className="p-4 md:p-6 flex flex-col gap-4 max-w-4xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Quotations</h1>
          <p className="text-sm text-muted">Open quotes worth {money(openValue)}</p>
        </div>
        <Link href="/pos" className="flex items-center gap-2 min-h-11 px-4 rounded-2xl bg-brand text-white font-bold">
          <Plus size={18} aria-hidden /> New quote
        </Link>
      </div>
      <p className="text-sm text-muted -mt-2">To make a quote, add items on the billing screen and tap “Save as quote”.</p>

      <label className="flex items-center gap-2 bg-white border border-line rounded-2xl px-4 min-h-12">
        <Search size={18} className="text-muted" aria-hidden />
        <span className="sr-only">Search quotations</span>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search Q-no, name or phone" className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
      </label>
      <div className="flex gap-1 p-1 rounded-2xl bg-track max-w-sm">
        {(
          [
            ["open", "Open"],
            ["billed", "Billed"],
            ["all", "All"],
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
          <FileText size={28} aria-hidden /> No quotations here.
        </div>
      ) : (
        <ul className="bg-white border border-line rounded-2xl divide-y divide-line overflow-hidden">
          {shown.map((r) => {
            const expired = r.valid_until && r.valid_until < today && ["draft", "sent"].includes(r.status);
            return (
              <li key={r.id}>
                <Link href={`/quotes/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-sand/60">
                  <span className="size-10 rounded-xl bg-brand-soft text-brand grid place-items-center shrink-0">
                    <FileText size={18} aria-hidden />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold truncate">
                      Q-{r.quote_no} · {r.customer_name || r.customer_phone || "Walk-in"}
                    </span>
                    <span className="block text-xs text-muted truncate">
                      {new Date(r.created_at).toLocaleDateString("en-IN")}
                      {r.site_address ? ` · ${r.site_address}` : ""}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <span className="font-bold">{money(r.total)}</span>
                    <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${expired ? "bg-[#FFF4DE] text-[#9A5B00]" : QUOTE_STATUS[r.status][1]}`}>
                      {expired ? "Expired" : QUOTE_STATUS[r.status][0]}
                    </span>
                  </span>
                  <ChevronRight size={16} className="text-muted" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
