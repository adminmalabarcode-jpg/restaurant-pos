"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { supabaseBrowser } from "@/lib/supabase/client";
import { clinicOf, clinicSummary } from "@/lib/clinic";
import { badge, daysText, useDoctors } from "@/lib/clinic-data";
import { DoctorForm } from "@/components/clinic/DoctorForm";
import { DoctorAvatar, Page, card } from "@/components/clinic/ui";

/** The clinic owner's first login: six steps to open the front desk. */
export default function ClinicSetupPage() {
  const { restaurant, settings } = useStaff();
  const supabase = supabaseBrowser();
  const { doctors, reload } = useDoctors(restaurant.id);
  const [counts, setCounts] = useState({ staff: 0, items: 0 });
  const cats = clinicOf(settings).categories;

  useEffect(() => {
    Promise.all([
      supabase.from("staff_members").select("user_id", { count: "exact", head: true }).eq("restaurant_id", restaurant.id),
      supabase.from("menu_items").select("id", { count: "exact", head: true }).eq("restaurant_id", restaurant.id),
    ]).then(([s, m]) => setCounts({ staff: s.count ?? 0, items: m.count ?? 0 }));
  }, [supabase, restaurant.id]);

  const steps = [
    { key: "profile", label: "Clinic profile & logo", hint: "Address, phone, logo", href: "/settings", done: Boolean(restaurant.address && restaurant.phone) },
    { key: "tax", label: "Invoice & GST", hint: "GSTIN, invoice footer", href: "/settings", done: Boolean(restaurant.gstin) },
    { key: "doctors", label: "Doctors", hint: "Timings, fees, share", href: "", done: (doctors?.length ?? 0) > 0 },
    { key: "staff", label: "Staff", hint: "Front desk, nurse, pharmacy", href: "/staff", done: counts.staff > 1 },
    { key: "services", label: "Services & price list", hint: "Procedures, packages, medicines", href: "/menu", done: counts.items > 0 },
    { key: "booking", label: "Online booking link", hint: "Booking page and QR poster", href: "/settings", done: Boolean(restaurant.booking_slug) },
  ];
  const done = steps.filter((s) => s.done).length;

  return (
    <Page>
      <div className="flex flex-wrap gap-5 items-start">
        <aside className="flex-[1_1_280px] max-w-[360px] rounded-[24px] bg-[#0E1B22] text-[#EAF2F2] p-5 flex flex-col gap-3">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#8FC9C7]">Welcome</div>
          <h1 className="font-display text-xl font-extrabold leading-tight">{restaurant.name} is ready. Finish these steps to open the front desk.</h1>
          <div className="text-xs text-[#A9BCC2]">{clinicSummary(cats)}</div>
          <div className="h-2 rounded-full bg-white/10 overflow-hidden"><div className="h-2 bg-[#2BB3AE]" style={{ width: `${(done / steps.length) * 100}%` }} /></div>
          <div className="text-sm text-[#A9BCC2]">{done} of {steps.length} done</div>
          <ol className="flex flex-col gap-1">
            {steps.map((s, i) => {
              const now = s.key === "doctors";
              const inner = (
                <>
                  <span className={`size-6 shrink-0 rounded-full grid place-items-center text-xs font-extrabold ${s.done ? "bg-[#2BB3AE] text-[#062626]" : now ? "bg-[#F2B266] text-[#3A2205]" : "bg-white/10 text-[#8FA6AD]"}`}>
                    {s.done ? <Check size={14} aria-hidden /> : i + 1}
                  </span>
                  <span><span className="block text-sm font-bold text-white">{s.label}</span><span className="block text-xs text-[#8FA6AD]">{s.hint}</span></span>
                </>
              );
              return (
                <li key={s.key}>
                  {s.href ? (
                    <Link href={s.href} className="flex gap-2.5 items-center px-3 py-2.5 rounded-xl hover:bg-white/5">{inner}</Link>
                  ) : (
                    <div className="flex gap-2.5 items-center px-3 py-2.5 rounded-xl bg-white/10">{inner}</div>
                  )}
                </li>
              );
            })}
          </ol>
          <Link href="/clinic/queue" className="mt-1 min-h-11 rounded-xl ring-1 ring-white/20 grid place-items-center text-sm font-bold">Go to the front desk →</Link>
        </aside>

        <main className="flex-[999_1_560px] min-w-0 flex flex-col gap-4">
          <div>
            <h2 className="font-display text-2xl font-extrabold">Add your doctors</h2>
            <p className="text-sm text-muted">Each doctor gets a token prefix (D-01, D-02…), timings and a fee. Link a login so they see their own queue.</p>
          </div>
          {(doctors?.length ?? 0) > 0 && (
            <div className="grid sm:grid-cols-2 gap-3">
              {doctors!.map((d) => (
                <div key={d.id} className={`${card} p-3.5 flex items-center gap-3`}>
                  <DoctorAvatar d={badge(d)} size={44} />
                  <div className="flex-1 min-w-0"><div className="font-bold truncate">{d.name}</div><div className="text-xs text-muted">{[d.specialty, daysText(d.days)].filter(Boolean).join(" · ")}</div></div>
                  <span className="font-display font-extrabold text-brand">{d.prefix}</span>
                </div>
              ))}
            </div>
          )}
          {doctors && <DoctorForm key={doctors.length} restaurantId={restaurant.id} taken={doctors} onSaved={reload} />}
        </main>
      </div>
    </Page>
  );
}
