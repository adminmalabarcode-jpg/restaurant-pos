"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { qrPath, tableLink } from "@/lib/qr";

interface Biz { id: string; name: string; logo_url: string | null; brand_color: string | null }
interface Table { id: string; code: string; qr_token: string }

/** One card per table to stand on it: scan to see the menu and order. 4 cards on an A4 sheet. */
export default function QrTablesPrint() {
  return (
    <Suspense fallback={<p className="p-6 text-muted">Loading…</p>}>
      <Cards />
    </Suspense>
  );
}

function Cards() {
  const supabase = supabaseBrowser();
  const only = useSearchParams().get("table");
  const [biz, setBiz] = useState<Biz | null | undefined>(undefined);
  const [tables, setTables] = useState<Table[]>([]);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return setBiz(null);
      const { data } = await supabase
        .from("staff_members")
        .select("restaurant:restaurants(id, name, logo_url, brand_color)")
        .eq("user_id", auth.user.id)
        .eq("active", true)
        .order("created_at")
        .limit(1);
      const r = (data?.[0] as { restaurant: Biz } | undefined)?.restaurant ?? null;
      setBiz(r);
      if (!r) return;
      let q = supabase.from("dining_tables").select("id, code, qr_token").eq("restaurant_id", r.id).order("sort");
      if (only) q = q.eq("id", only);
      const { data: t } = await q;
      setTables((t ?? []) as Table[]);
    })();
  }, [supabase, only]);

  if (biz === undefined) return <p className="p-6 text-muted">Loading…</p>;
  if (!biz) return <p className="p-6">Sign in first.</p>;
  const accent = biz.brand_color || "#C2410C";

  return (
    <div className="bg-[#eeeef2] min-h-screen py-6 print:bg-white print:py-0">
      <style>{`@page { size: A4; margin: 8mm; } body { background: #fff !important; }`}</style>
      <div className="no-print max-w-[800px] mx-auto px-4 mb-4 flex items-center gap-3">
        <p className="flex-1 text-sm text-muted">{tables.length} table {tables.length === 1 ? "card" : "cards"}. Cut along the lines and stand one on each table.</p>
        <button disabled={!tables.length} onClick={() => window.print()} className="min-h-11 px-5 rounded-xl bg-ink text-white font-semibold disabled:opacity-50">
          Print or save PDF
        </button>
      </div>
      <div className="max-w-[800px] mx-auto bg-white print:max-w-none grid grid-cols-2">
        {tables.map((t) => {
          const { d, size } = qrPath(tableLink(origin, t.qr_token));
          return (
            <div key={t.id} className="border border-dashed border-[#bbb] p-6 flex flex-col items-center gap-3 text-center break-inside-avoid h-[138mm] justify-between">
              <div className="flex flex-col items-center gap-1.5">
                {biz.logo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={biz.logo_url} alt="" className="h-12 w-12 rounded-xl object-cover" />
                ) : null}
                <div className="text-lg font-extrabold text-black">{biz.name}</div>
              </div>
              <div className="text-[13px] font-bold uppercase tracking-[.15em]" style={{ color: accent }}>
                Scan to order
              </div>
              <svg viewBox={`0 0 ${size} ${size}`} className="w-[52mm] h-[52mm]" role="img" aria-label={`QR code for table ${t.code}`} shapeRendering="crispEdges">
                <rect width={size} height={size} fill="#fff" />
                <path d={d} fill="#000" />
              </svg>
              <div>
                <div className="text-[13px] text-[#555]">Table</div>
                <div className="text-4xl font-extrabold text-black leading-none">{t.code}</div>
              </div>
              <div className="text-[11px] text-[#666]">See the menu, order and call a waiter from your phone.</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
