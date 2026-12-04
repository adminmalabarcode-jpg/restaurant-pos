"use client";

import { Suspense, useEffect, useState } from "react";
import { loc, setCountry } from "@/lib/locale";
import { useParams, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money } from "@/lib/format";
import { Dashes, Receipt } from "@/components/Receipt";
import type { Restaurant } from "@/lib/types";

interface Entry {
  at: string;
  ref: string;
  debit: number;
  credit: number;
  balance: number;
}

function Statement() {
  const supabase = supabaseBrowser();
  const { id } = useParams<{ id: string }>();
  const auto = useSearchParams().get("auto") === "1";
  const [data, setData] = useState<{ biz: Restaurant; cust: { name: string | null; phone: string; gstin: string | null }; rows: Entry[] } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const { data: c, error: e1 } = await supabase.from("customers").select("name, phone, gstin, restaurant_id").eq("id", id).single();
      if (e1 || !c) return setError(errorText(e1));
      const [r, l] = await Promise.all([
        supabase.from("restaurants").select("*").eq("id", (c as { restaurant_id: string }).restaurant_id).single(),
        supabase.rpc("customer_ledger", { p_customer: id }),
      ]);
      if (r.error || l.error) return setError(errorText(r.error || l.error));
      setCountry((r.data as Restaurant | null)?.country);
      setData({
        biz: r.data as Restaurant,
        cust: c as { name: string | null; phone: string; gstin: string | null },
        rows: ((l.data ?? []) as Entry[]).map((e) => ({ ...e, debit: Number(e.debit), credit: Number(e.credit), balance: Number(e.balance) })),
      });
    })();
  }, [id, supabase]);

  if (error) return <p className="p-6 text-nonveg">{error}</p>;
  const last = data?.rows[data.rows.length - 1];
  const d = (s: string) => new Date(s).toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "2-digit" });

  return (
    <Receipt ready={Boolean(data)} auto={auto}>
      {data && (
        <>
          <div className="text-center">
            <div className="text-[15px] font-bold">{data.biz.name}</div>
            {data.biz.address && <div>{data.biz.address}</div>}
            {data.biz.phone && <div>Ph: {data.biz.phone}</div>}
            <div className="font-bold mt-1">ACCOUNT STATEMENT</div>
          </div>
          <Dashes />
          <div>{data.cust.name || "Customer"} · {data.cust.phone}</div>
          {data.cust.gstin && <div>{loc().taxIdName}: {data.cust.gstin}</div>}
          <div>As on {new Date().toLocaleDateString("en-IN")}</div>
          <Dashes />
          <div className="flex font-bold">
            <span className="w-14">Date</span>
            <span className="flex-1">Details</span>
            <span className="w-16 text-right">Amount</span>
            <span className="w-16 text-right">Balance</span>
          </div>
          {data.rows.map((e, i) => (
            <div key={i} className="flex">
              <span className="w-14">{d(e.at)}</span>
              <span className="flex-1 pr-1">{e.ref}</span>
              <span className="w-16 text-right">{e.debit > 0 ? e.debit.toFixed(2) : `-${e.credit.toFixed(2)}`}</span>
              <span className="w-16 text-right">{e.balance.toFixed(2)}</span>
            </div>
          ))}
          <Dashes />
          <div className="flex justify-between text-[15px] font-bold">
            <span>BALANCE DUE</span>
            <span>{money(last?.balance ?? 0)}</span>
          </div>
          {data.biz.upi_id && <div className="text-center mt-1">Pay by UPI: {data.biz.upi_id}</div>}
          <Dashes />
          <div className="text-center">Thank you</div>
        </>
      )}
    </Receipt>
  );
}

export default function StatementPage() {
  return (
    <Suspense>
      <Statement />
    </Suspense>
  );
}
