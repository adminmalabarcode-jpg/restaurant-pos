"use client";

import { Suspense, useEffect, useState } from "react";
import { setCountry } from "@/lib/locale";
import { useParams, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { METHOD_LABEL, type ShiftSummary } from "@/lib/report-types";
import { Dashes, Receipt } from "@/components/Receipt";

const n2 = (v: number | null | undefined) => Number(v ?? 0).toFixed(2);
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

function ShiftPrint() {
  const supabase = supabaseBrowser();
  const { id } = useParams<{ id: string }>();
  const auto = useSearchParams().get("auto") === "1";
  const [s, setS] = useState<ShiftSummary | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.rpc("shift_summary", { p_shift: id });
      if (error) return setError(errorText(error));
      const { data: sh } = await supabase.from("shifts").select("restaurant:restaurants(name, country)").eq("id", id).single();
      setCountry((sh?.restaurant as unknown as { country: string } | null)?.country);
      setName((sh?.restaurant as unknown as { name: string } | null)?.name ?? "");
      setS(data as ShiftSummary);
    })();
  }, [id, supabase]);

  if (error) return <p className="p-6 text-nonveg">{error}</p>;

  return (
    <Receipt ready={Boolean(s)} auto={auto}>
      {s && (
        <>
          <div className="text-center font-bold text-[15px]">{name}</div>
          <div className="text-center font-bold">SHIFT REPORT</div>
          <Dashes />
          <Line l="Opened" r={when(s.opened_at)} />
          <Line l="Closed" r={s.closed_at ? when(s.closed_at) : "still open"} />
          <Dashes />
          <Line l="Bills settled" r={String(s.bills)} />
          <Line l="Total sales" r={n2(s.sales)} />
          {Number(s.discounts) > 0 && <Line l="Discounts" r={n2(s.discounts)} />}
          {Object.entries(s.payments).map(([m, v]) => (
            <Line key={m} l={`  ${METHOD_LABEL[m] ?? m}`} r={n2(v)} />
          ))}
          <Dashes />
          <Line l="Opening cash" r={n2(s.opening_cash)} />
          <Line l="+ Cash sales" r={n2(s.cash_sales)} />
          {Number(s.khata_cash) > 0 && <Line l="+ Khata cash" r={n2(Number(s.khata_cash))} />}
          {Number(s.cash_refunds) > 0 && <Line l="- Cash refunds" r={n2(Number(s.cash_refunds))} />}
          <Line l="+ Cash in" r={n2(s.cash_in)} />
          <Line l="- Cash out" r={n2(s.cash_out)} />
          <div className="flex justify-between font-bold"><span>Expected cash</span><span>{n2(s.expected_cash)}</span></div>
          {s.counted_cash != null && (
            <>
              <Line l="Counted cash" r={n2(s.counted_cash)} />
              <div className="flex justify-between font-bold">
                <span>Difference</span>
                <span>{Number(s.difference) === 0 ? "MATCHED" : n2(s.difference)}</span>
              </div>
            </>
          )}
          {s.movements.length > 0 && (
            <>
              <Dashes />
              {s.movements.map((m, i) => (
                <Line key={i} l={`${m.kind === "out" ? "OUT" : "IN"} ${m.reason}`} r={n2(m.amount)} />
              ))}
            </>
          )}
          {s.note && (
            <>
              <Dashes />
              <div>Note: {s.note}</div>
            </>
          )}
          <Dashes />
          <div className="mt-6">Cashier sign: ____________</div>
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

export default function ShiftPrintPage() {
  return (
    <Suspense>
      <ShiftPrint />
    </Suspense>
  );
}
