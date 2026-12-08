"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BellRing, CalendarPlus, Search, UserPlus } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { SAMPLE_DOCTORS, SAMPLE_QUEUE, type Token } from "@/lib/clinic";
import { DoctorAvatar, Page, PageHead, SampleNote, Stat, StatusPill, btnLine, btnMain, card } from "@/components/clinic/ui";

export default function ClinicQueuePage() {
  const { can } = useStaff();
  const { toast } = useNotify();
  const [queue, setQueue] = useState<Token[]>(SAMPLE_QUEUE);
  const [q, setQ] = useState("");
  const medical = can("clinical");

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? queue.filter((t) => t.patient.toLowerCase().includes(s) || t.token.toLowerCase().includes(s)) : queue;
  }, [queue, q]);

  const waiting = queue.filter((t) => t.status === "waiting" || t.status === "checked").length;
  const walkins = queue.filter((t) => t.source === "walkin").length;

  function callNext(doctorId: string) {
    const list = queue.filter((t) => t.doctorId === doctorId);
    const next = list.find((t) => t.status === "checked") ?? list.find((t) => t.status === "waiting");
    if (!next) return toast("No one is waiting for this doctor.", "info");
    setQueue((all) =>
      all.map((t) => (t.doctorId !== doctorId ? t : t.status === "in" ? { ...t, status: "done" } : t.token === next.token ? { ...t, status: "in" } : t)),
    );
    toast(`${next.token} · ${next.patient} — please come in`);
  }

  function checkIn(token: string) {
    setQueue((all) => all.map((t) => (t.token === token ? { ...t, status: "checked" } : t)));
  }

  return (
    <Page wide>
      <PageHead title="Today's queue" sub={`${SAMPLE_DOCTORS.length} doctors in · OPD 9:00 – 1:00, 4:00 – 8:00`}>
        <label className="flex items-center gap-2 min-h-11 px-3 rounded-xl bg-white ring-1 ring-line min-w-[240px]">
          <Search size={16} className="text-muted" aria-hidden />
          <span className="sr-only">Search the queue</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or token" className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
        </label>
        <Link href="/clinic/appointments" className={btnLine}>
          <CalendarPlus size={17} aria-hidden /> Appointment
        </Link>
        <button onClick={() => toast("Walk-in token form opens here.", "info")} className={btnMain}>
          <UserPlus size={17} aria-hidden /> Walk-in token
        </button>
      </PageHead>

      <SampleNote what="tokens" />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Tokens today" value={String(queue.length)} note={`${walkins} walk-in`} />
        <Stat label="Waiting now" value={String(waiting)} note="Avg wait 14 min" tone="text-warn-ink" />
        <Stat label="Seen" value={String(queue.filter((t) => t.status === "done").length)} note="Since 9:00" />
        <Stat label="Bills pending" value="3" note="Ready for billing" />
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 items-start">
        {SAMPLE_DOCTORS.map((d) => {
          const list = shown.filter((t) => t.doctorId === d.id);
          const now = list.find((t) => t.status === "in");
          const rest = list.filter((t) => t.status !== "in" && t.status !== "done");
          return (
            <section key={d.id} aria-label={d.name} className={`${card} p-4 flex flex-col gap-3`}>
              <div className="flex items-center gap-3">
                <DoctorAvatar d={d} />
                <div className="flex-1 min-w-0">
                  <div className="font-bold truncate">{d.name}</div>
                  <div className="text-xs text-muted">{d.specialty} · {d.room}</div>
                </div>
                <span className={`text-xs font-bold px-2 py-1 rounded-full ${d.status === "consult" ? "bg-[#CFE7E6] text-[#084F4F]" : "bg-sand text-muted"}`}>
                  {d.status === "consult" ? "In consult" : "On break"}
                </span>
              </div>
              <div className="rounded-2xl bg-[#0E1B22] text-white px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#8FC9C7]">Now in room</div>
                  <div className="font-semibold truncate">{now ? `${now.patient} · ${now.reason}` : "—"}</div>
                </div>
                <div className="font-display text-3xl font-extrabold text-[#F2B266]">{now?.token ?? "—"}</div>
              </div>
              <ul className="flex flex-col">
                {rest.length === 0 && <li className="text-sm text-muted py-2">No one waiting.</li>}
                {rest.map((t) => (
                  <li key={t.token} className="flex items-center gap-3 py-2.5 border-b border-line last:border-0">
                    <span className="w-11 font-display font-bold text-brand">{t.token}</span>
                    <span className="flex-1 min-w-0">
                      {medical ? (
                        <Link href={`/clinic/patients/${t.patientId}`} className="block text-sm font-semibold truncate hover:underline">{t.patient}</Link>
                      ) : (
                        <span className="block text-sm font-semibold truncate">{t.patient}</span>
                      )}
                      <span className="block text-xs text-muted truncate">
                        {t.time === "Walk-in" ? "Walk-in" : `${t.source === "online" ? "Online" : "Booked"} ${t.time}`} · {t.reason}
                      </span>
                    </span>
                    {t.status === "booked" || t.status === "late" ? (
                      <button onClick={() => checkIn(t.token)} className="min-h-9 px-2.5 rounded-lg ring-1 ring-line text-xs font-bold hover:bg-sand">Check in</button>
                    ) : (
                      <StatusPill status={t.status} />
                    )}
                  </li>
                ))}
              </ul>
              <button onClick={() => callNext(d.id)} className={`${btnLine} w-full`}>
                <BellRing size={16} aria-hidden /> Call next
              </button>
            </section>
          );
        })}
      </div>

      <section className={`${card} p-4 md:p-5`} aria-label="Ready for billing">
        <div className="flex items-center justify-between mb-2">
          <h2 className="font-bold">Ready for billing</h2>
          <Link href="/clinic/billing" className="text-sm font-bold text-brand">Open billing</Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted">
                <th scope="col" className="py-2 font-semibold">Patient</th>
                <th scope="col" className="py-2 font-semibold">Doctor</th>
                <th scope="col" className="py-2 font-semibold">Items</th>
                <th scope="col" className="py-2" />
              </tr>
            </thead>
            <tbody>
              {[
                ["Fathima Rasheed", "Dr. Rahul Nair", "Consultation, wire change"],
                ["Joseph Mathew", "Dr. Sana Kareem", "RCT stage 2 of 4"],
                ["Arjun Das", "Dr. Arun Menon", "Check-up, scaling, medicines"],
              ].map(([p, d, i]) => (
                <tr key={p} className="border-t border-line">
                  <td className="py-2.5 font-semibold">{p}</td>
                  <td className="py-2.5 text-muted">{d}</td>
                  <td className="py-2.5 text-muted">{i}</td>
                  <td className="py-2 text-right">
                    <Link href="/clinic/billing" className="inline-flex items-center min-h-9 px-3 rounded-lg bg-brand-soft text-brand font-bold text-xs">Bill</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </Page>
  );
}
