"use client";

import { useState } from "react";
import { UserPlus } from "lucide-react";
import { SAMPLE_DOCTORS } from "@/lib/clinic";
import { DoctorForm } from "@/components/clinic/DoctorForm";
import { DoctorAvatar, Page, PageHead, SampleNote, btnMain, card } from "@/components/clinic/ui";

export default function DoctorsPage() {
  const [adding, setAdding] = useState(false);
  return (
    <Page>
      <PageHead title="Doctors" sub="Each doctor gets a login, a token prefix, timings and a fee.">
        <button onClick={() => setAdding(true)} className={btnMain}><UserPlus size={17} aria-hidden /> Add doctor</button>
      </PageHead>
      <SampleNote what="doctors" />
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {SAMPLE_DOCTORS.map((d) => (
          <div key={d.id} className={`${card} p-4 flex flex-col gap-3`}>
            <div className="flex items-center gap-3">
              <DoctorAvatar d={d} size={44} />
              <div className="flex-1 min-w-0"><div className="font-bold truncate">{d.name}</div><div className="text-xs text-muted">{d.specialty} · {d.room}</div></div>
              <span className="font-display text-xl font-extrabold text-brand">{d.prefix}</span>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-sand p-2"><dt className="text-muted">Days</dt><dd className="font-bold">{d.days}</dd></div>
              <div className="rounded-xl bg-sand p-2"><dt className="text-muted">Fee</dt><dd className="font-bold">₹{d.fee}</dd></div>
              <div className="rounded-xl bg-sand p-2 col-span-2"><dt className="text-muted">Share</dt><dd className="font-bold">{d.share}</dd></div>
            </dl>
          </div>
        ))}
      </div>
      {adding && <DoctorForm onSaved={() => setAdding(false)} />}
    </Page>
  );
}
