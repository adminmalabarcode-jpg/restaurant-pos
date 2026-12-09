"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus, QrCode, Stethoscope } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { clinicOf } from "@/lib/clinic";
import { TOKEN_LABEL, badge, clock12, doctorSlots, niceDate, todayIn, useDoctors, useTokens, type TokenRow, type TokenStatus } from "@/lib/clinic-data";
import { Sheet } from "@/components/Sheet";
import { TokenSheet } from "@/components/clinic/TokenSheet";
import { DoctorAvatar, Empty, Page, PageHead, btnLine, btnMain, card } from "@/components/clinic/ui";

const ROW = 30; // px per 15 minutes
const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const KIND = (t: TokenRow) =>
  t.source === "online" ? "bg-[#E2F1F0] ring-[#0B6E6E] text-[#084F4F]" : t.source === "walkin" ? "bg-sand ring-line text-ink" : "bg-[#FDF0E1] ring-[#C26A12] text-[#8A4307]";

type Recall = { id: string; next_visit: string; next_note: string; patient: { name: string; phone: string | null } | null };

export default function ClinicAppointmentsPage() {
  const { settings, restaurant, can } = useStaff();
  const { toast } = useNotify();
  const supabase = supabaseBrowser();
  const addons = clinicOf(settings).addons;
  const [offset, setOffset] = useState(0);
  const today = todayIn(restaurant.time_zone);
  const day = todayIn(restaurant.time_zone, offset);
  const { doctors } = useDoctors(restaurant.id);
  const { tokens, reload } = useTokens(restaurant.id, day);
  const [book, setBook] = useState<{ doctor?: string; slot?: string } | null>(null);
  const [open, setOpen] = useState<TokenRow | null>(null);
  const [recalls, setRecalls] = useState<Recall[] | null>(null);

  const clinical = can("clinical") || can("prescribe");
  useEffect(() => {
    if (!clinical) return setRecalls(null);
    supabase
      .from("clinic_visits")
      .select("id, next_visit, next_note, patient:clinic_patients(name, phone)")
      .eq("restaurant_id", restaurant.id)
      .gte("next_visit", today)
      .lte("next_visit", todayIn(restaurant.time_zone, 7))
      .order("next_visit")
      .limit(20)
      .then(({ data }) => setRecalls((data ?? []) as unknown as Recall[]));
  }, [supabase, restaurant.id, restaurant.time_zone, today, clinical]);

  const range = useMemo(() => {
    let from = 24 * 60, to = 0;
    for (const d of doctors ?? []) for (const [a, b] of d.sessions ?? []) { from = Math.min(from, toMin(a)); to = Math.max(to, toMin(b)); }
    if (from >= to) { from = 9 * 60; to = 13 * 60; }
    from = Math.floor(from / 30) * 30;
    return { from, to, steps: Math.ceil((to - from) / 15) };
  }, [doctors]);
  const labels = Array.from({ length: Math.ceil(range.steps / 2) }, (_, i) => {
    const m = range.from + i * 30;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  });

  async function setStatus(t: TokenRow, status: TokenStatus) {
    const { error } = await supabase.from("clinic_tokens").update({ status }).eq("id", t.id);
    if (error) return toast(errorText(error), "error");
    setOpen(null);
    reload();
  }

  const all = tokens ?? [];
  return (
    <Page wide>
      <PageHead title="Appointments" sub="Every doctor's day. Online bookings appear by themselves.">
        <div className="flex items-center rounded-xl bg-white ring-1 ring-line overflow-hidden">
          <button onClick={() => setOffset(offset - 1)} aria-label="Previous day" className="size-11 grid place-items-center hover:bg-sand"><ChevronLeft size={18} /></button>
          <span className="px-3 text-sm font-bold whitespace-nowrap">{offset === 0 ? "Today" : niceDate(day)}</span>
          <button onClick={() => setOffset(offset + 1)} aria-label="Next day" className="size-11 grid place-items-center hover:bg-sand"><ChevronRight size={18} /></button>
        </div>
        {offset !== 0 && <button onClick={() => setOffset(0)} className={btnLine}>Today</button>}
        <button onClick={() => setBook({})} disabled={!doctors?.length || day < today} className={btnMain}><Plus size={17} aria-hidden /> Book</button>
      </PageHead>

      <div className="flex flex-wrap gap-4 text-xs text-ink-2">
        <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded ring-1 bg-[#E2F1F0] ring-[#0B6E6E]" />Online</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded ring-1 bg-[#FDF0E1] ring-[#C26A12]" />Phone / desk</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded ring-1 bg-sand ring-line" />Walk-in</span>
        <span className="text-muted">Tap an empty time to book it.</span>
      </div>

      {doctors && doctors.length === 0 ? (
        <div className={card}><Empty icon={Stethoscope} text="Add a doctor first." /><div className="pb-6 flex justify-center"><Link href="/clinic/doctors" className={btnMain}>Add doctor</Link></div></div>
      ) : (
        <div className="flex flex-wrap gap-4 items-start">
          <section aria-label="Day schedule" className={`${card} flex-[999_1_640px] min-w-0 overflow-x-auto`}>
            <div className="flex" style={{ minWidth: 64 + (doctors?.length ?? 1) * 200 }}>
              <div className="w-16 shrink-0 border-r border-line">
                <div className="h-14" />
                {labels.map((l) => <div key={l} style={{ height: ROW * 2 }} className="text-xs text-muted text-right pr-2 border-t border-line">{clock12(l).replace(":00", "")}</div>)}
              </div>
              {(doctors ?? []).map((d) => {
                const slots = new Set(doctorSlots(d, day));
                const mine = all.filter((t) => t.doctor_id === d.id && t.status !== "cancelled");
                const booked = new Set(mine.map((t) => t.slot));
                const walkins = mine.filter((t) => !t.slot);
                return (
                  <div key={d.id} className="flex-1 min-w-[200px] border-r border-line last:border-r-0">
                    <div className="h-14 flex items-center gap-2 px-3 border-b border-line">
                      <DoctorAvatar d={badge(d)} size={30} />
                      <div className="min-w-0"><div className="text-sm font-bold truncate">{d.name}</div><div className="text-[11px] text-muted">{mine.filter((t) => t.slot).length} booked · {walkins.length} walk-in</div></div>
                    </div>
                    <div className="relative" style={{ height: ROW * range.steps }}>
                      {Array.from({ length: range.steps }, (_, i) => {
                        const m = range.from + i * 15;
                        const hm = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
                        const free = slots.has(hm) && !booked.has(hm) && day >= today;
                        return (
                          <div key={hm} style={{ top: i * ROW, height: ROW }} className={`absolute inset-x-0 ${i % 2 === 0 ? "border-t border-line" : ""} ${slots.has(hm) ? "" : "bg-sand/70"}`}>
                            {free && <button onClick={() => setBook({ doctor: d.id, slot: hm })} aria-label={`Book ${d.name} at ${clock12(hm)}`} className="absolute inset-0.5 rounded-lg hover:bg-brand-soft" />}
                          </div>
                        );
                      })}
                      {mine.filter((t) => t.slot).map((t) => {
                        const top = ((toMin(t.slot!) - range.from) / 15) * ROW;
                        const h = Math.max(1, d.slot_minutes / 15) * ROW;
                        return (
                          <button key={t.id} onClick={() => setOpen(t)} style={{ top: top + 2, height: h - 4 }} className={`absolute left-1.5 right-1.5 rounded-xl ring-1 px-2.5 py-1 text-left overflow-hidden ${KIND(t)} ${t.status === "noshow" ? "opacity-50" : ""}`}>
                            <span className="block text-[13px] font-bold truncate">{t.token} · {t.patient?.name}</span>
                            <span className="block text-[11px] text-ink-2 truncate">{TOKEN_LABEL[t.status].label}{t.reason ? ` · ${t.reason}` : ""}</span>
                          </button>
                        );
                      })}
                    </div>
                    {walkins.length > 0 && (
                      <div className="border-t border-line p-2 flex flex-col gap-1">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-muted px-1">Walk-ins</div>
                        {walkins.map((t) => (
                          <button key={t.id} onClick={() => setOpen(t)} className="text-left text-xs rounded-lg bg-sand px-2 py-1.5"><b>{t.token}</b> · {t.patient?.name} · {TOKEN_LABEL[t.status].label}</button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <aside className="flex-[1_1_300px] min-w-0 flex flex-col gap-4">
            {addons.booking && (
              <section aria-label="Online booking" className="rounded-[20px] bg-[#0E1B22] text-white p-4 flex gap-3 items-center">
                <span className="size-16 rounded-xl bg-white text-[#0E1B22] grid place-items-center shrink-0"><QrCode size={40} aria-hidden /></span>
                <div className="flex flex-col gap-1 min-w-0">
                  {restaurant.booking_slug ? (
                    <>
                      <div className="font-bold">Online booking link</div>
                      <div className="text-xs text-[#A9BCC2] break-all">/visit/{restaurant.booking_slug}</div>
                      <Link href={`/visit/${restaurant.booking_slug}`} target="_blank" className="text-sm font-bold text-[#8FC9C7]">Open patient&apos;s page →</Link>
                    </>
                  ) : (
                    <>
                      <div className="font-bold">Online booking is off</div>
                      <Link href="/settings" className="text-sm font-bold text-[#8FC9C7]">Turn it on in Settings →</Link>
                    </>
                  )}
                </div>
              </section>
            )}
            {recalls && (
              <section aria-label="Recall due" className={`${card} p-4`}>
                <div className="flex items-baseline justify-between mb-1"><h2 className="font-bold">Next visits this week</h2><span className="text-xs font-bold text-brand">{recalls.length}</span></div>
                {recalls.length === 0 && <p className="text-sm text-muted py-2">None due.</p>}
                {recalls.map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-2 py-2 border-t border-line text-sm">
                    <div className="min-w-0"><div className="truncate">{r.patient?.name}</div><div className="text-xs text-muted">{niceDate(r.next_visit)}{r.next_note ? ` · ${r.next_note}` : ""}</div></div>
                    {r.patient?.phone && <a href={`https://wa.me/91${r.patient.phone}`} target="_blank" rel="noreferrer" className="min-h-9 px-2.5 rounded-lg ring-1 ring-line text-xs font-bold grid place-items-center">WhatsApp</a>}
                  </div>
                ))}
              </section>
            )}
          </aside>
        </div>
      )}

      {book && doctors && (
        <TokenSheet
          restaurantId={restaurant.id}
          doctors={doctors}
          day={day}
          today={today}
          mode="appointment"
          taken={all}
          presetDoctor={book.doctor}
          presetSlot={book.slot}
          onClose={() => setBook(null)}
          onDone={() => { setBook(null); reload(); }}
        />
      )}

      {open && (
        <Sheet title={`${open.token} · ${open.patient?.name ?? ""}`} onClose={() => setOpen(null)}>
          <p className="text-sm text-muted">{open.slot ? clock12(open.slot) : "Walk-in"} · {TOKEN_LABEL[open.status].label}{open.reason ? ` · ${open.reason}` : ""}</p>
          <div className="grid grid-cols-2 gap-2">
            {open.status === "booked" && <button onClick={() => setStatus(open, "checked")} className={btnMain}>Check in</button>}
            {["booked", "checked", "waiting"].includes(open.status) && <button onClick={() => setStatus(open, "noshow")} className={btnLine}>No-show</button>}
            {["booked", "checked", "waiting"].includes(open.status) && <button onClick={() => setStatus(open, "cancelled")} className={btnLine}>Cancel</button>}
            <Link href={`/clinic/patients/${open.patient_id}`} className={btnLine}>Patient record</Link>
          </div>
        </Sheet>
      )}
    </Page>
  );
}
