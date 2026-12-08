"use client";

import { useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { SAMPLE_DOCTORS, clinicOf, clinicSummary } from "@/lib/clinic";
import { DoctorForm } from "@/components/clinic/DoctorForm";
import { DoctorAvatar, Page, card } from "@/components/clinic/ui";

const STEPS = [
  { key: "profile", label: "Clinic profile & logo", hint: "Letterhead, timings, holidays", href: "/settings" },
  { key: "tax", label: "Invoice & GST", hint: "GSTIN, invoice prefix, SAC codes", href: "/settings" },
  { key: "doctors", label: "Doctors", hint: "Logins, timings, fees, share", href: "" },
  { key: "staff", label: "Staff", hint: "Front desk, nurse, pharmacy", href: "/staff" },
  { key: "services", label: "Services & price list", hint: "Procedures, packages, medicines", href: "/menu" },
  { key: "booking", label: "WhatsApp & booking link", hint: "Templates, QR poster", href: "/clinic/appointments" },
];

/** The clinic owner's first login: six steps to open the front desk. */
export default function ClinicSetupPage() {
  const { restaurant, settings } = useStaff();
  const [done] = useState(["profile", "tax"]);
  const cats = clinicOf(settings).categories;

  return (
    <Page>
      <div className="flex flex-wrap gap-5 items-start">
        <aside className="flex-[1_1_280px] max-w-[360px] rounded-[24px] bg-[#0E1B22] text-[#EAF2F2] p-5 flex flex-col gap-3">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#8FC9C7]">Welcome</div>
          <h1 className="font-display text-xl font-extrabold leading-tight">{restaurant.name} is ready. Finish 6 steps to open the front desk.</h1>
          <div className="text-xs text-[#A9BCC2]">{clinicSummary(cats)}</div>
          <div className="h-2 rounded-full bg-white/10 overflow-hidden"><div className="h-2 bg-[#2BB3AE]" style={{ width: `${(done.length / STEPS.length) * 100}%` }} /></div>
          <div className="text-sm text-[#A9BCC2]">{done.length} of {STEPS.length} done</div>
          <ol className="flex flex-col gap-1">
            {STEPS.map((s, i) => {
              const isDone = done.includes(s.key);
              const now = s.key === "doctors";
              const inner = (
                <>
                  <span className={`size-6 shrink-0 rounded-full grid place-items-center text-xs font-extrabold ${isDone ? "bg-[#2BB3AE] text-[#062626]" : now ? "bg-[#F2B266] text-[#3A2205]" : "bg-white/10 text-[#8FA6AD]"}`}>
                    {isDone ? <Check size={14} aria-hidden /> : i + 1}
                  </span>
                  <span><span className={`block text-sm font-bold ${isDone || now ? "text-white" : "text-[#C9D8DC]"}`}>{s.label}</span><span className="block text-xs text-[#8FA6AD]">{s.hint}</span></span>
                </>
              );
              return (
                <li key={s.key}>
                  {s.href ? (
                    <Link href={s.href} className={`flex gap-2.5 items-center px-3 py-2.5 rounded-xl hover:bg-white/5 ${now ? "bg-white/10" : ""}`}>{inner}</Link>
                  ) : (
                    <div className={`flex gap-2.5 items-center px-3 py-2.5 rounded-xl ${now ? "bg-white/10" : ""}`} aria-current="step">{inner}</div>
                  )}
                </li>
              );
            })}
          </ol>
          <Link href="/clinic/queue" className="mt-1 min-h-11 rounded-xl ring-1 ring-white/20 grid place-items-center text-sm font-bold">Skip for now → Front desk</Link>
        </aside>

        <main className="flex-[999_1_560px] min-w-0 flex flex-col gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-muted">Step 3 of 6</div>
            <h2 className="font-display text-2xl font-extrabold">Add your doctors</h2>
            <p className="text-sm text-muted">Each doctor gets a login, a token prefix, timings and a fee. Their share is worked out automatically.</p>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {SAMPLE_DOCTORS.slice(0, 2).map((d) => (
              <div key={d.id} className={`${card} p-3.5 flex items-center gap-3`}>
                <DoctorAvatar d={d} size={44} />
                <div className="flex-1 min-w-0"><div className="font-bold truncate">{d.name}</div><div className="text-xs text-muted">{d.specialty} · {d.days}</div></div>
                <span className="font-display font-extrabold text-brand">{d.prefix}</span>
              </div>
            ))}
          </div>
          <DoctorForm />
        </main>
      </div>
    </Page>
  );
}
