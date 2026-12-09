"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Search, Trash2 } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { clinicOf, rupees } from "@/lib/clinic";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Page, PageHead, Pill, SampleNote, btnLine, btnMain, card, field, labelCls } from "@/components/clinic/ui";

type Line = { id: string; name: string; sub: string; code: string; qty: number; rate: number; gst: number };
type Mode = "Cash" | "UPI" | "Card" | "Split" | "Insurance";

const START: Line[] = [
  { id: "a", name: "Consultation", sub: "Dr. Sana Kareem · follow-up", code: "999312", qty: 1, rate: 500, gst: 0 },
  { id: "b", name: "IOPA X-ray", sub: "Tooth 36", code: "999316", qty: 1, rate: 250, gst: 0 },
  { id: "c", name: "Root canal — sitting 1", sub: "Treatment plan stage 1 of 4", code: "999312", qty: 1, rate: 2500, gst: 0 },
  { id: "d", name: "Amoxicillin 500 mg", sub: "Batch AMX2411 · exp 08/26", code: "3004", qty: 10, rate: 6, gst: 12 },
  { id: "e", name: "Ibuprofen 400 mg", sub: "Batch IBU2409 · exp 03/26", code: "3004", qty: 6, rate: 3, gst: 12 },
];

export default function ClinicBillingPage() {
  return (
    <Suspense>
      <Billing />
    </Suspense>
  );
}

function Billing() {
  const { settings, can } = useStaff();
  const { toast } = useNotify();
  const params = useSearchParams();
  const pid = params.get("patient");
  const [patient, setPatient] = useState<{ id: string; name: string; code: string } | null>(null);
  useEffect(() => {
    if (!pid) return;
    supabaseBrowser().from("clinic_patients").select("id, name, code").eq("id", pid).maybeSingle().then(({ data }) => setPatient(data));
  }, [pid]);
  const addons = clinicOf(settings).addons;
  const [lines, setLines] = useState<Line[]>(START);
  const [mode, setMode] = useState<Mode>("UPI");
  const [discount, setDiscount] = useState(0);
  const [wa, setWa] = useState(Boolean(addons.whatsapp));

  const t = useMemo(() => {
    const exempt = lines.filter((l) => l.gst === 0).reduce((s, l) => s + l.qty * l.rate, 0);
    const taxable = lines.filter((l) => l.gst > 0).reduce((s, l) => s + l.qty * l.rate, 0);
    const tax = lines.reduce((s, l) => s + (l.qty * l.rate * l.gst) / 100, 0);
    return { exempt, taxable, tax, total: Math.max(0, exempt + taxable + tax - discount) };
  }, [lines, discount]);

  const modes: Mode[] = ["Cash", "UPI", "Card", "Split", ...(addons.tpa ? (["Insurance"] as Mode[]) : [])];

  return (
    <Page wide>
      <PageHead title="New bill" sub={patient ? `${patient.name} · ${patient.code}` : "Pick a patient from the queue or their record"}>
        {patient && <Link href={`/clinic/patients/${patient.id}`} className={btnLine}>Patient record</Link>}
      </PageHead>
      <SampleNote what="clinic bills" />

      <div className="flex flex-wrap gap-4 items-start">
        <section aria-label="Bill items" className={`${card} p-4 md:p-5 flex-[999_1_560px] min-w-0 flex flex-col gap-3`}>
          <label className="flex items-center gap-2 min-h-12 px-3 rounded-xl ring-1 ring-line">
            <Search size={16} className="text-muted" aria-hidden />
            <span className="sr-only">Add item</span>
            <input placeholder="Add service, procedure, package or medicine" className="flex-1 min-w-0 bg-transparent outline-none text-sm" onKeyDown={(e) => {
              const v = (e.target as HTMLInputElement).value.trim();
              if (e.key === "Enter" && v) {
                setLines([...lines, { id: crypto.randomUUID(), name: v, sub: "Added by hand", code: "999312", qty: 1, rate: 0, gst: 0 }]);
                (e.target as HTMLInputElement).value = "";
              }
            }} />
          </label>
          <div className="flex flex-wrap gap-1.5">
            <Pill cls="bg-[#E2EEEE] text-[#084F4F]">From today&apos;s consult: 3 items</Pill>
            <Pill>From prescription: 2 medicines</Pill>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-muted">
                  <th scope="col" className="py-2">Item</th><th scope="col" className="py-2">SAC / HSN</th><th scope="col" className="py-2 text-right">Qty</th><th scope="col" className="py-2 text-right">Rate</th><th scope="col" className="py-2">GST</th><th scope="col" className="py-2 text-right">Amount</th><th scope="col" />
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id} className="border-t border-line">
                    <td className="py-2.5"><div className="font-semibold">{l.name}</div><div className="text-xs text-muted">{l.sub}</div></td>
                    <td className="py-2.5 text-muted">{l.code}</td>
                    <td className="py-2.5 text-right">
                      <input aria-label={`Quantity of ${l.name}`} inputMode="numeric" value={l.qty} onChange={(e) => setLines(lines.map((x) => (x.id === l.id ? { ...x, qty: Number(e.target.value.replace(/\D/g, "")) || 0 } : x)))} className="w-14 min-h-9 rounded-lg border border-line text-right px-2" />
                    </td>
                    <td className="py-2.5 text-right">
                      <input aria-label={`Rate of ${l.name}`} inputMode="decimal" value={l.rate} onChange={(e) => setLines(lines.map((x) => (x.id === l.id ? { ...x, rate: Number(e.target.value.replace(/[^\d.]/g, "")) || 0 } : x)))} className="w-20 min-h-9 rounded-lg border border-line text-right px-2" />
                    </td>
                    <td className="py-2.5"><Pill cls={l.gst ? "bg-warn-soft text-warn-ink" : "bg-sand text-ink-2"}>{l.gst ? `${l.gst}%` : "Exempt"}</Pill></td>
                    <td className="py-2.5 text-right font-bold">{rupees(l.qty * l.rate)}</td>
                    <td className="py-2 text-right"><button aria-label={`Remove ${l.name}`} onClick={() => setLines(lines.filter((x) => x.id !== l.id))} className="size-9 grid place-items-center rounded-lg hover:bg-sand text-muted"><Trash2 size={15} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="rounded-xl bg-warn-soft text-warn-ink px-3 py-2.5 text-xs">
            Clinical services are usually GST-exempt; medicines and cosmetic work carry GST. Rates come from the services list — confirm them with the clinic&apos;s accountant.
          </p>
        </section>

        <aside className="flex-[1_1_360px] min-w-0 flex flex-col gap-4">
          <section aria-label="Totals" className={`${card} p-4 md:p-5 flex flex-col gap-2 text-sm`}>
            <Row k="Services (exempt)" v={rupees(t.exempt)} />
            <Row k="Medicines (taxable)" v={rupees(t.taxable)} />
            <Row k="CGST + SGST" v={rupees(t.tax)} />
            {can("discount") && (
              <label className="flex items-center justify-between gap-2">
                <span className="text-muted">Discount</span>
                <input inputMode="numeric" value={discount || ""} placeholder="0" onChange={(e) => setDiscount(Number(e.target.value.replace(/\D/g, "")) || 0)} className="w-24 min-h-9 rounded-lg border border-line text-right px-2" />
              </label>
            )}
            <div className="h-px bg-line my-1" />
            <div className="flex items-baseline justify-between"><span className="font-bold">Total</span><span className="font-display text-3xl font-extrabold">{rupees(t.total)}</span></div>
          </section>

          <section aria-label="Payment" className={`${card} p-4 md:p-5 flex flex-col gap-3`}>
            <h2 className="font-bold">Payment</h2>
            <div className="grid grid-cols-3 gap-2">
              {modes.map((m) => (
                <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m} className={`min-h-12 rounded-xl text-sm font-bold ring-2 ${mode === m ? "ring-brand bg-brand-soft" : "ring-line bg-white"}`}>{m}</button>
              ))}
            </div>
            {mode === "Split" && (
              <div className="grid grid-cols-2 gap-2">
                <label className={labelCls}>Cash<input inputMode="numeric" placeholder="₹" className={field} /></label>
                <label className={labelCls}>UPI<input inputMode="numeric" placeholder="₹" className={field} /></label>
              </div>
            )}
            {mode === "Insurance" && (
              <div className="flex flex-col gap-2">
                <label className={labelCls}>Insurer / TPA<input className={field} placeholder="Company name" /></label>
                <div className="grid grid-cols-2 gap-2">
                  <label className={labelCls}>Approval no.<input className={field} /></label>
                  <label className={labelCls}>Patient pays<input inputMode="numeric" placeholder="₹" className={field} /></label>
                </div>
              </div>
            )}
            {addons.whatsapp && (
              <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={wa} onChange={(e) => setWa(e.target.checked)} className="size-5 accent-brand" />Send bill &amp; Rx on WhatsApp</label>
            )}
            <div className="grid grid-cols-3 gap-2">
              <button onClick={() => toast("Bill held")} className={btnLine}>Hold</button>
              <button onClick={() => toast(`Collected ${rupees(t.total)} by ${mode}${wa ? " · sent on WhatsApp" : ""}`)} className={`${btnMain} col-span-2 min-h-12`}>Collect {rupees(t.total)} &amp; print</button>
            </div>
          </section>
        </aside>
      </div>
    </Page>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between"><span className="text-muted">{k}</span><span>{v}</span></div>;
}
