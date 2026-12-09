"use client";

import { useState } from "react";
import { PackagePlus, Pill as PillIcon } from "lucide-react";
import { useNotify } from "@/components/Notify";
import { SAMPLE_MEDICINES, SAMPLE_RX, rupees } from "@/lib/clinic";
import { Page, PageHead, Pill, SampleNote, Section, Stat, Tabs, btnLine, btnMain, card } from "@/components/clinic/ui";

export default function PharmacyPage() {
  const { toast } = useNotify();
  const [tab, setTab] = useState<"rx" | "stock">("rx");
  const low = SAMPLE_MEDICINES.filter((m) => m.stock <= m.low);
  const expiring = SAMPLE_MEDICINES.filter((m) => ["01/26", "03/26"].includes(m.expiry));

  return (
    <Page>
      <PageHead title="Pharmacy" sub="Dispense from prescriptions, track stock, batch and expiry">
        <button onClick={() => toast("Stock entry form opens here.", "info")} className={btnLine}><PackagePlus size={17} aria-hidden /> Add stock</button>
      </PageHead>
      <SampleNote what="the pharmacy" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Prescriptions waiting" value="2" />
        <Stat label="Low stock" value={String(low.length)} tone="text-warn-ink" note="Reorder" />
        <Stat label="Expiring in 3 months" value={String(expiring.length)} tone="text-warn-ink" />
        <Stat label="Medicines" value={String(SAMPLE_MEDICINES.length)} />
      </div>
      <Tabs label="Pharmacy" value={tab} onChange={setTab} items={[["rx", "To dispense"], ["stock", "Stock"]]} />

      {tab === "rx" ? (
        <div className="grid md:grid-cols-2 gap-4">
          {[["Joseph Mathew", "Dr. Sana Kareem", "E-04"], ["Arjun Das", "Dr. Arun Menon", "G-12"]].map(([p, d, t]) => (
            <Section key={p} title={p} right={<Pill>{t}</Pill>}>
              <div className="text-xs text-muted -mt-2">{d}</div>
              {SAMPLE_RX.map((r) => {
                const m = SAMPLE_MEDICINES.find((x) => r.drug.startsWith(x.name.split(" ")[0]));
                return (
                  <div key={r.drug} className="flex items-center gap-3 py-2 border-t border-line text-sm">
                    <PillIcon size={16} className="text-brand shrink-0" aria-hidden />
                    <span className="flex-1 min-w-0"><span className="block font-semibold truncate">{r.drug}</span><span className="block text-xs text-muted">{r.dose} · {r.days}{m ? ` · batch ${m.batch}` : ""}</span></span>
                    <span className={`text-xs font-bold ${m && m.stock > m.low ? "text-ok" : "text-warn-ink"}`}>{m ? `${m.stock} in stock` : "Not stocked"}</span>
                  </div>
                );
              })}
              <button onClick={() => toast(`Dispensed and added to ${p}'s bill`)} className={`${btnMain} w-full`}>Dispense &amp; add to bill</button>
            </Section>
          ))}
        </div>
      ) : (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[700px] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted bg-sand/60">
                <th scope="col" className="px-4 py-2.5">Medicine</th><th scope="col" className="py-2.5">Batch</th><th scope="col" className="py-2.5">Expiry</th><th scope="col" className="py-2.5 text-right">Stock</th><th scope="col" className="py-2.5 text-right">MRP / unit</th><th scope="col" className="px-4 py-2.5">GST</th>
              </tr>
            </thead>
            <tbody>
              {SAMPLE_MEDICINES.map((m) => (
                <tr key={m.id} className="border-t border-line">
                  <td className="px-4 py-3"><div className="font-semibold">{m.name}</div><div className="text-xs text-muted">{m.form}</div></td>
                  <td className="py-3 text-muted">{m.batch}</td>
                  <td className="py-3">{expiring.includes(m) ? <Pill cls="bg-warn-soft text-warn-ink">{m.expiry}</Pill> : m.expiry}</td>
                  <td className={`py-3 text-right font-bold ${m.stock <= m.low ? "text-warn-ink" : ""}`}>{m.stock}</td>
                  <td className="py-3 text-right">{rupees(m.price)}</td>
                  <td className="px-4 py-3">{m.gst}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
