"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { LAB_SELECT, rangeText, type LabOrder } from "@/lib/lab";

type Clinic = { name: string; address: string | null; phone: string | null };

/** A lab report on A4, for print or "Save as PDF". */
export default function LabReportPrint() {
  const supabase = supabaseBrowser();
  const { id } = useParams<{ id: string }>();
  const [r, setR] = useState<(LabOrder & { restaurant_id: string }) | null>(null);
  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const { data, error: e } = await supabase.from("lab_orders").select(`${LAB_SELECT}, restaurant_id`).eq("id", id).single();
      if (e || !data) return setError(errorText(e) || "Report not found");
      const row = data as unknown as LabOrder & { restaurant_id: string };
      setR(row);
      const { data: c } = await supabase.from("restaurants").select("name, address, phone").eq("id", row.restaurant_id).single();
      setClinic(c as Clinic);
    })();
  }, [supabase, id]);

  if (error) return <p className="p-6 text-nonveg">{error}</p>;
  if (!r || !clinic) return <p className="p-6 text-muted">Loading…</p>;
  const when = (t: string | null) => (t ? new Date(t).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—");

  return (
    <main className="min-h-screen bg-white text-black p-8 print:p-0 max-w-[800px] mx-auto font-sans text-[14px]">
      <div className="flex justify-between items-start border-b-2 border-black pb-3">
        <div>
          <div className="text-xl font-bold">{clinic.name}</div>
          {clinic.address && <div>{clinic.address}</div>}
          {clinic.phone && <div>Ph: {clinic.phone}</div>}
        </div>
        <div className="text-right">
          <div className="text-lg font-bold">Lab report</div>
          <div>{r.name}</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-1 py-3 border-b border-black/30">
        <div><b>Patient:</b> {r.patient?.name} ({r.patient?.code})</div>
        <div><b>Ordered by:</b> {r.doctor?.name ?? "—"}</div>
        <div><b>Sample:</b> {when(r.sample_at)}</div>
        <div><b>Reported:</b> {when(r.result_at)}</div>
        {r.where_done === "outside" && r.lab_name && <div className="col-span-2"><b>Done at:</b> {r.lab_name}</div>}
      </div>
      {r.results.length > 0 ? (
        <table className="w-full mt-4 border-collapse">
          <thead>
            <tr className="text-left border-b border-black"><th className="py-1.5">Test</th><th>Result</th><th>Unit</th><th>Normal range</th></tr>
          </thead>
          <tbody>
            {r.results.map((x, i) => (
              <tr key={i} className="border-b border-black/20">
                <td className="py-1.5">{x.name}</td>
                <td className={x.flag ? "font-bold" : ""}>{x.value} {x.flag && `(${x.flag})`}</td>
                <td>{x.unit ?? ""}</td>
                <td>{rangeText(x)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="mt-4">The report from {r.lab_name || "the lab"} is attached to the patient&apos;s record.</p>
      )}
      {r.note && <p className="mt-4"><b>Note:</b> {r.note}</p>}
      <p className="mt-10 text-xs">This report is for the treating doctor. Values marked HIGH or LOW are outside the normal range given.</p>
      <button onClick={() => window.print()} className="mt-6 print:hidden min-h-11 px-5 rounded-full bg-black text-white font-bold">Print</button>
    </main>
  );
}
