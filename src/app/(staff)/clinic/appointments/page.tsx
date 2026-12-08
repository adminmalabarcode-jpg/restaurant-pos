"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, MessageCircle, Plus, QrCode } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { clinicOf, SAMPLE_DOCTORS } from "@/lib/clinic";
import { DoctorAvatar, Page, PageHead, SampleNote, Tabs, btnLine, btnMain, card } from "@/components/clinic/ui";

type Kind = "online" | "desk" | "follow";
const KIND: Record<Kind, { label: string; cls: string }> = {
  online: { label: "Online", cls: "bg-[#E2F1F0] ring-[#0B6E6E] text-[#084F4F]" },
  desk: { label: "Phone / desk", cls: "bg-[#FDF0E1] ring-[#C26A12] text-[#8A4307]" },
  follow: { label: "Follow-up / treatment stage", cls: "bg-[#ECEAFB] ring-[#6B5BD2] text-[#3F338F]" },
};

/** start and length in 15-minute steps from 9:00 */
type Slot = { start: number; len: number; patient: string; what: string; kind: Kind };
const SAMPLE: Record<string, Slot[]> = {
  d1: [
    { start: 0, len: 1, patient: "Fathima Rasheed", what: "Braces review", kind: "follow" },
    { start: 1, len: 2, patient: "Neha Pillai", what: "Braces fitting", kind: "online" },
    { start: 4, len: 1, patient: "Anjana Krishnan", what: "Consultation", kind: "desk" },
    { start: 6, len: 2, patient: "Lakshmi Varma", what: "Scaling", kind: "online" },
    { start: 10, len: 2, patient: "Arjun Das", what: "Retainer", kind: "desk" },
    { start: 14, len: 1, patient: "Sreya Nambiar", what: "Follow-up", kind: "follow" },
  ],
  d2: [
    { start: 0, len: 3, patient: "Joseph Mathew", what: "RCT sitting 2 · 36", kind: "follow" },
    { start: 4, len: 2, patient: "Riya Thomas", what: "RCT sitting 1", kind: "follow" },
    { start: 8, len: 1, patient: "Abdul Salam", what: "Consultation", kind: "online" },
    { start: 12, len: 3, patient: "Neha Pillai", what: "Crown prep", kind: "desk" },
  ],
  d3: [
    { start: 0, len: 1, patient: "Arjun Das", what: "Check-up", kind: "online" },
    { start: 2, len: 1, patient: "Sreya Nambiar", what: "Filling · 26", kind: "desk" },
    { start: 3, len: 1, patient: "Mohammed Ashiq", what: "Extraction", kind: "desk" },
    { start: 7, len: 1, patient: "Kids check-up", what: "Walk-in", kind: "online" },
    { start: 9, len: 2, patient: "Lakshmi Varma", what: "Filling", kind: "follow" },
  ],
};
const ROW = 36; // px per 15 minutes
const STEPS = 18; // 9:00 – 13:30

function label(step: number) {
  const m = 9 * 60 + step * 15;
  const h = Math.floor(m / 60);
  return `${h > 12 ? h - 12 : h}:${String(m % 60).padStart(2, "0")}`;
}

export default function ClinicAppointmentsPage() {
  const { settings, restaurant } = useStaff();
  const { toast } = useNotify();
  const addons = clinicOf(settings).addons;
  const [view, setView] = useState<"day" | "week">("day");
  const [offset, setOffset] = useState(0);
  const day = new Date(Date.now() + offset * 86_400_000);

  return (
    <Page wide>
      <PageHead title="Appointments" sub="Every doctor's day in one place. Online bookings appear by themselves.">
        <div className="flex items-center rounded-xl bg-white ring-1 ring-line overflow-hidden">
          <button onClick={() => setOffset(offset - 1)} aria-label="Previous day" className="size-11 grid place-items-center hover:bg-sand"><ChevronLeft size={18} /></button>
          <span className="px-3 text-sm font-bold whitespace-nowrap">{day.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</span>
          <button onClick={() => setOffset(offset + 1)} aria-label="Next day" className="size-11 grid place-items-center hover:bg-sand"><ChevronRight size={18} /></button>
        </div>
        <Tabs label="Calendar view" value={view} onChange={setView} items={[["day", "Day"], ["week", "Week"]]} />
        <button onClick={() => toast("Booking form opens here.", "info")} className={btnMain}><Plus size={17} aria-hidden /> Book</button>
      </PageHead>

      <SampleNote what="appointments" />

      <div className="flex flex-wrap gap-4 text-xs text-ink-2">
        {(Object.keys(KIND) as Kind[]).map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5"><span className={`size-3 rounded ring-1 ${KIND[k].cls}`} />{KIND[k].label}</span>
        ))}
      </div>

      <div className="flex flex-wrap gap-4 items-start">
        <section aria-label="Day schedule" className={`${card} flex-[999_1_640px] min-w-0 overflow-x-auto`}>
          <div className="min-w-[720px] flex">
            <div className="w-16 shrink-0 border-r border-line">
              <div className="h-14" />
              {Array.from({ length: STEPS / 2 }, (_, i) => (
                <div key={i} style={{ height: ROW * 2 }} className="text-xs text-muted text-right pr-2 border-t border-line">{label(i * 2)}</div>
              ))}
            </div>
            {SAMPLE_DOCTORS.map((d) => (
              <div key={d.id} className="flex-1 min-w-[200px] border-r border-line last:border-r-0">
                <div className="h-14 flex items-center gap-2 px-3 border-b border-line">
                  <DoctorAvatar d={d} size={30} />
                  <div className="min-w-0">
                    <div className="text-sm font-bold truncate">{d.name}</div>
                    <div className="text-[11px] text-muted">{SAMPLE[d.id].length} booked</div>
                  </div>
                </div>
                <div className="relative" style={{ height: ROW * STEPS, backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${ROW * 2 - 1}px, var(--color-line) ${ROW * 2 - 1}px ${ROW * 2}px)` }}>
                  {SAMPLE[d.id].map((s, i) => (
                    <button
                      key={i}
                      onClick={() => toast(`${s.patient} · ${s.what}`, "info")}
                      style={{ top: s.start * ROW + 2, height: s.len * ROW - 4 }}
                      className={`absolute left-1.5 right-1.5 rounded-xl ring-1 px-2.5 py-1 text-left overflow-hidden ${KIND[s.kind].cls}`}
                    >
                      <span className="block text-[13px] font-bold truncate">{s.patient}</span>
                      <span className="block text-[11px] text-ink-2 truncate">{s.what}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        <aside className="flex-[1_1_300px] min-w-0 flex flex-col gap-4">
          {addons.booking && (
            <section aria-label="Online booking" className="rounded-[20px] bg-[#0E1B22] text-white p-4 flex gap-3 items-center">
              <span className="size-20 rounded-xl bg-white text-[#0E1B22] grid place-items-center shrink-0"><QrCode size={52} aria-hidden /></span>
              <div className="flex flex-col gap-1 min-w-0">
                <div className="font-bold">Online booking is on</div>
                <div className="text-xs text-[#A9BCC2] break-all">/visit/{restaurant.booking_slug ?? "your-clinic"}</div>
                <Link href={`/visit/${restaurant.booking_slug ?? "demo"}`} className="text-sm font-bold text-[#8FC9C7]">See patient&apos;s view →</Link>
              </div>
            </section>
          )}
          <section aria-label="Waitlist" className={`${card} p-4`}>
            <div className="flex items-baseline justify-between mb-1"><h2 className="font-bold">Waitlist</h2><span className="text-xs text-muted">Offered when a slot frees</span></div>
            {[["Abdul Salam", "Any doctor · before 12"], ["Riya Thomas", "Dr. Sana Kareem · evening"]].map(([n, w]) => (
              <div key={n} className="flex justify-between gap-2 py-2 border-t border-line text-sm"><span>{n}</span><span className="text-muted text-right">{w}</span></div>
            ))}
          </section>
          <section aria-label="Recall due" className={`${card} p-4`}>
            <div className="flex items-baseline justify-between mb-1"><h2 className="font-bold">Recall due this week</h2><span className="text-xs font-bold text-brand">14</span></div>
            {[["Lakshmi Varma", "6-month cleaning · due 10 Dec"], ["Fathima Rasheed", "Braces adjustment · overdue 3 days"], ["Joseph Mathew", "Post-RCT check · due 12 Dec"]].map(([n, w]) => (
              <div key={n} className="flex items-center justify-between gap-2 py-2 border-t border-line">
                <div className="min-w-0"><div className="text-sm">{n}</div><div className="text-xs text-muted">{w}</div></div>
                <button onClick={() => toast(`Reminder sent to ${n}`)} className="min-h-9 px-2.5 rounded-lg ring-1 ring-line text-xs font-bold inline-flex items-center gap-1"><MessageCircle size={14} aria-hidden /> WhatsApp</button>
              </div>
            ))}
            <button onClick={() => toast("Reminders queued for 14 patients")} className={`${btnLine} w-full mt-2`}>Send all reminders</button>
          </section>
        </aside>
      </div>
    </Page>
  );
}
