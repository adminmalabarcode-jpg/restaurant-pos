"use client";

import { Suspense, useEffect, useState } from "react";
import { loc, setCountry } from "@/lib/locale";
import { useParams, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, prettyDay } from "@/lib/format";
import { ORDER_TYPE_LABEL, type OrderType } from "@/lib/types";
import { METHOD_LABEL, type DayReport } from "@/lib/report-types";
import { Dashes, Receipt } from "@/components/Receipt";

const n2 = (v: number | null | undefined) => Number(v ?? 0).toFixed(2);

function DayPrint() {
  const supabase = supabaseBrowser();
  const { date } = useParams<{ date: string }>();
  const auto = useSearchParams().get("auto") === "1";
  const [r, setR] = useState<DayReport | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      const { data: m } = await supabase
        .from("staff_members")
        .select("restaurant:restaurants(id, name, country)")
        .eq("user_id", auth.user?.id ?? "")
        .limit(1)
        .maybeSingle();
      const rest = m?.restaurant as unknown as { id: string; name: string; country: string } | null;
      if (!rest) return setError("Restaurant not found");
      setCountry(rest.country);
      setName(rest.name);
      const { data, error } = await supabase.rpc("day_report", { p_restaurant: rest.id, p_day: date });
      if (error) return setError(errorText(error));
      setR(data as DayReport);
    })();
  }, [date, supabase]);

  if (error) return <p className="p-6 text-nonveg">{error}</p>;
  const t = r?.totals;

  return (
    <Receipt ready={Boolean(r)} auto={auto}>
      {r && t && (
        <>
          <div className="text-center font-bold text-[15px]">{name}</div>
          <div className="text-center font-bold">DAY-END REPORT</div>
          <div className="text-center">{prettyDay(date)}</div>
          <Dashes />
          <Line l="Bills" r={String(t.bills)} />
          <Line l="Food sales" r={n2(t.subtotal)} />
          <Line l="Discounts" r={`-${n2(t.discount)}`} />
          <Line l={loc().taxName} r={n2(t.tax)} />
          <Line l="Delivery charges" r={n2(t.delivery_fee)} />
          <div className="flex justify-between font-bold text-[14px]"><span>NET SALES</span><span>{n2(t.total)}</span></div>
          <Line l="Average bill" r={n2(t.avg_bill)} />
          <Dashes />
          <div className="font-bold">Payments</div>
          {Object.entries(r.payments).map(([m, v]) => (
            <Line key={m} l={METHOD_LABEL[m] ?? m} r={n2(v)} />
          ))}
          <Dashes />
          <div className="font-bold">Order types</div>
          {Object.entries(r.order_types).map(([k, v]) => (
            <Line key={k} l={`${ORDER_TYPE_LABEL[k as OrderType] ?? k} (${v.bills})`} r={n2(v.total)} />
          ))}
          <Dashes />
          <div className="font-bold">Top items</div>
          {r.top_items.slice(0, 10).map((i) => (
            <Line key={i.name} l={`${i.qty} x ${i.name}`} r={n2(i.amount)} />
          ))}
          <Dashes />
          <Line l={`Cancelled bills (${r.cancelled.bills})`} r={n2(r.cancelled.total)} />
          {r.open_now.bills > 0 && <Line l={`Still open (${r.open_now.bills})`} r={n2(r.open_now.total)} />}
          {r.shifts.length > 0 && (
            <>
              <Dashes />
              <div className="font-bold">Cash shifts</div>
              {r.shifts.map((s) => (
                <Line
                  key={s.id}
                  l={new Date(s.opened_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                  r={s.status === "closed" ? `diff ${n2(s.difference)}` : "open"}
                />
              ))}
            </>
          )}
          <Dashes />
          <div className="text-center">Printed {new Date().toLocaleString("en-IN")}</div>
        </>
      )}
    </Receipt>
  );
}

function Line({ l, r }: { l: string; r: string }) {
  return (
    <div className="flex justify-between gap-2">
      <span>{l}</span>
      <span>{r}</span>
    </div>
  );
}

export default function DayPrintPage() {
  return (
    <Suspense>
      <DayPrint />
    </Suspense>
  );
}
