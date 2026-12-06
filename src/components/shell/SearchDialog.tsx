"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, ReceiptText, Search, User, UtensilsCrossed, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { money } from "@/lib/format";
import type { NavItem } from "@/lib/nav";

type Hit = { key: string; href: string; title: string; sub: string; icon: "page" | "customer" | "bill" | "item" };

/** One box to find a page, a customer, a bill number or an item. Opens with Ctrl+K / Cmd+K or the search button. */
export function SearchDialog({ nav, onClose }: { nav: NavItem[]; onClose: () => void }) {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const { restaurant, can } = useStaff();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Hit[]>([]);
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const pages = useMemo<Hit[]>(() => {
    const t = q.trim().toLowerCase();
    return nav
      .filter((n) => !t || n.label.toLowerCase().includes(t) || n.help.toLowerCase().includes(t))
      .slice(0, t ? 5 : 8)
      .map((n) => ({ key: "p" + n.href, href: n.href, title: n.label, sub: n.help, icon: "page" }));
  }, [nav, q]);

  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) {
      setFound([]);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(async () => {
      const safe = t.replace(/[%_,()*]/g, " ").trim();
      const jobs: PromiseLike<Hit[]>[] = [];
      if (can("customers") || can("billing")) {
        jobs.push(
          supabase.from("customers").select("id, name, phone").eq("restaurant_id", restaurant.id)
            .or(`name.ilike.%${safe}%,phone.ilike.%${safe.replace(/\s/g, "")}%`).limit(5)
            .then(({ data }) => ((data ?? []) as { id: string; name: string | null; phone: string }[]).map((c) => ({ key: "c" + c.id, href: `/customers/${c.id}`, title: c.name || c.phone, sub: c.phone, icon: "customer" as const }))),
        );
      }
      if (/^\d{1,9}$/.test(safe) && (can("billing") || can("settle") || can("reports"))) {
        jobs.push(
          supabase.from("orders").select("id, bill_no, status, total, customer_name").eq("restaurant_id", restaurant.id).eq("bill_no", Number(safe)).limit(3)
            .then(({ data }) => ((data ?? []) as { id: string; bill_no: number; status: string; total: number; customer_name: string | null }[]).map((o) => ({
              key: "o" + o.id,
              href: o.status === "open" || o.status === "held" ? `/pos?order=${o.id}` : `/print/bill/${o.id}`,
              title: `Bill #${o.bill_no}`,
              sub: `${o.status === "settled" ? "Paid" : o.status === "cancelled" ? "Cancelled" : "Not paid"} · ${money(o.total)}${o.customer_name ? ` · ${o.customer_name}` : ""}`,
              icon: "bill" as const,
            }))),
        );
      }
      jobs.push(
        supabase.from("menu_items").select("id, name, price").eq("restaurant_id", restaurant.id).ilike("name", `%${safe}%`).limit(5)
          .then(({ data }) => ((data ?? []) as { id: string; name: string; price: number }[]).map((i) => ({ key: "i" + i.id, href: `/menu?item=${i.id}`, title: i.name, sub: money(i.price), icon: "item" as const }))),
      );
      const all = (await Promise.all(jobs)).flat();
      if (alive) setFound(all);
    }, 220);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [q, supabase, restaurant.id, can]);

  const hits = [...pages, ...found];
  useEffect(() => setCursor(0), [q]);

  function go(h: Hit) {
    onClose();
    if (h.href.startsWith("/print/")) window.open(h.href, "_blank");
    else router.push(h.href);
  }

  const Icon = { page: ArrowRight, customer: User, bill: ReceiptText, item: UtensilsCrossed };
  return (
    <div className="no-print fixed inset-0 z-50 bg-ink/50 flex items-start justify-center p-3 pt-[10vh]" role="dialog" aria-modal aria-label="Search" onClick={onClose}>
      <div className="w-full max-w-xl bg-white rounded-[24px] shadow-[var(--shadow-float)] overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 px-4 border-b border-line">
          <Search size={20} className="text-muted shrink-0" aria-hidden />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Page, customer, phone, bill number or item"
            aria-label="Search" className="flex-1 min-h-14 bg-transparent text-[16px] outline-none !shadow-none !border-0"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(c + 1, hits.length - 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
              if (e.key === "Enter" && hits[cursor]) go(hits[cursor]);
            }} />
          <button aria-label="Close search" onClick={onClose} className="size-10 grid place-items-center rounded-full hover:bg-track"><X size={18} /></button>
        </div>
        <ul className="max-h-[60vh] overflow-auto p-2" role="listbox" aria-label="Results">
          {hits.map((h, i) => {
            const I = Icon[h.icon];
            return (
              <li key={h.key} role="option" aria-selected={i === cursor}>
                <Link href={h.href} target={h.href.startsWith("/print/") ? "_blank" : undefined} onClick={(e) => { e.preventDefault(); go(h); }} onMouseEnter={() => setCursor(i)}
                  className={`grid grid-cols-[40px_minmax(0,1fr)] items-center gap-3 min-h-14 px-3 rounded-2xl ${i === cursor ? "bg-track" : ""}`}>
                  <span className="size-10 rounded-xl bg-sand grid place-items-center text-ink-2"><I size={18} aria-hidden /></span>
                  <span className="min-w-0">
                    <span className="block font-bold truncate">{h.title}</span>
                    <span className="block text-sm text-muted truncate">{h.sub}</span>
                  </span>
                </Link>
              </li>
            );
          })}
          {hits.length === 0 && <li className="p-6 text-center text-muted">Nothing found for “{q}”.</li>}
        </ul>
      </div>
    </div>
  );
}
