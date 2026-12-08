"use client";

import Link from "next/link";
import { ChevronsRight, Stethoscope } from "lucide-react";
import { SAMPLE_PATIENTS, SAMPLE_QUEUE } from "@/lib/clinic";
import { Page, SampleNote, StatusPill, card } from "@/components/clinic/ui";

/** A doctor's own queue, made for the phone. */
export default function DoctorQueuePage() {
  const mine = SAMPLE_QUEUE.filter((t) => t.doctorId === "d1");
  const next = mine.find((t) => t.status === "checked") ?? mine.find((t) => t.status === "waiting");
  const nextPatient = SAMPLE_PATIENTS.find((p) => p.id === next?.patientId);
  const upNext = mine.filter((t) => t !== next && t.status !== "in" && t.status !== "done");
  const hour = new Date().getHours();

  return (
    <Page>
      <div className="flex items-center justify-between gap-3 max-w-xl w-full mx-auto">
        <div>
          <div className="text-sm text-muted">{hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"}</div>
          <h1 className="font-display text-2xl font-extrabold">My patients</h1>
        </div>
      </div>

      <div className="max-w-xl w-full mx-auto flex flex-col gap-4">
        <SampleNote what="your queue" />
        <div className="grid grid-cols-3 gap-2">
          {[
            ["Waiting", String(mine.filter((t) => t.status === "waiting" || t.status === "checked").length)],
            ["Seen", "6"],
            ["Evening", "8"],
          ].map(([k, v]) => (
            <div key={k} className={`${card} px-3 py-2.5`}>
              <div className="text-xs font-bold text-muted">{k}</div>
              <div className="font-display text-2xl font-extrabold">{v}</div>
            </div>
          ))}
        </div>

        {next ? (
          <section aria-label="Next patient" className="rounded-[24px] bg-[#0E1B22] text-white p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#8FC9C7]">Next patient</span>
              <span className="font-display text-3xl font-extrabold text-[#F2B266]">{next.token}</span>
            </div>
            <div>
              <div className="text-lg font-bold">{next.patient}</div>
              <div className="text-sm text-[#A9BCC2]">
                {nextPatient ? `${nextPatient.sex} · ${nextPatient.age} yrs · ` : ""}{next.reason}{nextPatient ? ` · Visit ${nextPatient.visits}` : ""}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {nextPatient?.allergy && <span className="text-xs font-bold px-2 py-1 rounded-md bg-[#3A1D1D] text-[#FFC9C9]">Allergy: {nextPatient.allergy}</span>}
              {nextPatient?.alert && <span className="text-xs font-bold px-2 py-1 rounded-md bg-[#3A2A12] text-[#FCD9A0]">{nextPatient.alert}</span>}
            </div>
            <div className="flex gap-2">
              <Link href={`/clinic/consult?patient=${next.patientId}&token=${next.token}`} className="flex-1 min-h-12 rounded-2xl bg-[#2BB3AE] text-[#062626] font-extrabold grid place-items-center">
                <span className="inline-flex items-center gap-2"><Stethoscope size={18} aria-hidden /> Start consult</span>
              </Link>
              <button aria-label="Move to later" className="size-12 rounded-2xl ring-1 ring-white/25 grid place-items-center">
                <ChevronsRight size={20} aria-hidden />
              </button>
            </div>
          </section>
        ) : (
          <div className={`${card} p-6 text-center text-muted`}>No one is waiting for you.</div>
        )}

        <div className="flex items-center justify-between">
          <h2 className="font-bold">Up next</h2>
          <span className="text-xs text-muted">Your patients only</span>
        </div>
        <ul className="flex flex-col gap-2">
          {upNext.map((t) => (
            <li key={t.token} className={`${card} flex items-center gap-3 px-4 py-3`}>
              <span className="w-11 font-display font-bold text-brand">{t.token}</span>
              <span className="flex-1 min-w-0">
                <Link href={`/clinic/patients/${t.patientId}`} className="block font-semibold truncate hover:underline">{t.patient}</Link>
                <span className="block text-xs text-muted">{t.time === "Walk-in" ? "Walk-in" : t.time} · {t.reason}</span>
              </span>
              <StatusPill status={t.status} />
            </li>
          ))}
        </ul>
      </div>
    </Page>
  );
}
