"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { ORDER_TYPE_LABEL, type KotTicket, type OrderType } from "@/lib/types";
import { qtyWithUnit } from "@/lib/business";
import { Dashes, Receipt } from "@/components/Receipt";

type Ticket = KotTicket & { order: { bill_no: number; order_type: OrderType; order_note: string | null } };

function KotPrint() {
  const supabase = supabaseBrowser();
  const { id } = useParams<{ id: string }>();
  const auto = useSearchParams().get("auto") === "1";
  const [kot, setKot] = useState<Ticket | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    supabase
      .from("kot_tickets")
      .select("*, order:orders(bill_no, order_type, order_note)")
      .eq("id", id)
      .single()
      .then(({ data, error }) => {
        if (error) setError(errorText(error));
        else setKot(data as Ticket);
      });
  }, [id, supabase]);

  if (error) return <p className="p-6 text-nonveg">{error}</p>;

  return (
    <Receipt ready={Boolean(kot)} auto={auto}>
      {kot && (
        <>
          <div className="text-center text-[13px] font-bold">
            {kot.kind === "cancel" ? "*** CANCEL — DO NOT PREPARE ***" : "KITCHEN ORDER (KOT)"}
          </div>
          <div className="text-center text-[22px] font-bold">{kot.label}</div>
          <div className="flex justify-between">
            <span>{ORDER_TYPE_LABEL[kot.order.order_type]} · Bill #{kot.order.bill_no}</span>
            <span>{new Date(kot.created_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span>
          </div>
          <Dashes />
          {kot.items.map((i, idx) => (
            <div key={idx} className="mb-1">
              <div className="flex text-[15px] font-bold">
                <span className="w-9">{kot.kind === "cancel" ? "−" : ""}{qtyWithUnit(Number(i.qty), i.unit)} ×</span>
                <span className="flex-1">{i.name}</span>
              </div>
              {i.note && <div className="pl-9">↳ {i.note}</div>}
            </div>
          ))}
          {kot.order.order_note && (
            <>
              <Dashes />
              <div className="font-bold">Order note: {kot.order.order_note}</div>
            </>
          )}
          <Dashes />
        </>
      )}
    </Receipt>
  );
}

export default function KotPrintPage() {
  return (
    <Suspense>
      <KotPrint />
    </Suspense>
  );
}
