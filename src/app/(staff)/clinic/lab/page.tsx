"use client";

import { useState } from "react";
import { FlaskConical, Plus } from "lucide-react";
import { useNotify } from "@/components/Notify";
import { SAMPLE_LAB, rupees, type LabOrder } from "@/lib/clinic";
import { Empty, Page, PageHead, Pill, SampleNote, Stat, Tabs, btnMain, card } from "@/components/clinic/ui";

const STATUS: Record<LabOrder["status"], { label: string; cls: string; next?: LabOrder["status"]; action?: string }> = {
  sent: { label: "Sent to lab", cls: "bg-sand text-ink-2", next: "received", action: "Mark received" },
  due: { label: "Due today", cls: "bg-warn-soft text-warn-ink", next: "received", action: "Mark received" },
  received: { label: "Received", cls: "bg-[#CFE7E6] text-[#084F4F]", next: "fitted", action: "Mark fitted" },
  fitted: { label: "Fitted", cls: "bg-emerald-100 text-emerald-800" },
};

export default function LabPage() {
  const { toast } = useNotify();
  const [orders, setOrders] = useState<LabOrder[]>(SAMPLE_LAB);
  const [tab, setTab] = useState<"open" | "done">("open");
  const shown = orders.filter((o) => (tab === "open" ? o.status !== "fitted" : o.status === "fitted"));

  return (
    <Page>
      <PageHead title="Lab orders" sub="Crowns, dentures, aligners and tests — what is out, what is due">
        <button onClick={() => toast("New lab order form opens here.", "info")} className={btnMain}><Plus size={17} aria-hidden /> New lab order</button>
      </PageHead>
      <SampleNote what="lab orders" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Out at labs" value={String(orders.filter((o) => o.status === "sent" || o.status === "due").length)} />
        <Stat label="Due today" value={String(orders.filter((o) => o.status === "due").length)} tone="text-warn-ink" note="Call the lab" />
        <Stat label="Ready to fit" value={String(orders.filter((o) => o.status === "received").length)} />
        <Stat label="Lab cost this month" value={rupees(orders.reduce((s, o) => s + o.cost, 0))} note="Deducted before doctor share" />
      </div>
      <Tabs label="Lab orders" value={tab} onChange={setTab} items={[["open", "Open"], ["done", "Fitted"]]} />
      <div className={`${card} overflow-x-auto`}>
        {shown.length === 0 ? (
          <Empty icon={FlaskConical} text="Nothing here." />
        ) : (
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted bg-sand/60">
                <th scope="col" className="px-4 py-2.5">Order</th><th scope="col" className="py-2.5">Patient</th><th scope="col" className="py-2.5">Work</th><th scope="col" className="py-2.5">Lab</th><th scope="col" className="py-2.5">Sent · due</th><th scope="col" className="py-2.5">Status</th><th scope="col" className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {shown.map((o) => {
                const s = STATUS[o.status];
                return (
                  <tr key={o.id} className="border-t border-line">
                    <td className="px-4 py-3 font-bold">{o.id}</td>
                    <td className="py-3">{o.patient}</td>
                    <td className="py-3">{o.work}{o.tooth && <span className="text-muted"> · {o.tooth}</span>}</td>
                    <td className="py-3 text-muted">{o.lab}</td>
                    <td className="py-3 text-muted">{o.sent} · {o.due}</td>
                    <td className="py-3"><Pill cls={s.cls}>{s.label}</Pill></td>
                    <td className="px-4 py-2 text-right">
                      {s.next && (
                        <button onClick={() => setOrders(orders.map((x) => (x.id === o.id ? { ...x, status: s.next! } : x)))} className="min-h-9 px-3 rounded-lg ring-1 ring-line text-xs font-bold hover:bg-sand">
                          {s.action}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </Page>
  );
}
