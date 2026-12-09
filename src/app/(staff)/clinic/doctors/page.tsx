"use client";

import { useState } from "react";
import { Pencil, Stethoscope, UserPlus } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { badge, clock12, daysText, shareText, useDoctors, type DoctorRow } from "@/lib/clinic-data";
import { DoctorForm } from "@/components/clinic/DoctorForm";
import { DoctorAvatar, Empty, Page, PageHead, Pill, btnMain, card } from "@/components/clinic/ui";

export default function DoctorsPage() {
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const supabase = supabaseBrowser();
  const { doctors, reload } = useDoctors(restaurant.id, true);
  const [editing, setEditing] = useState<DoctorRow | "new" | null>(null);
  const active = (doctors ?? []).filter((d) => d.active);

  async function toggle(d: DoctorRow) {
    const { error } = await supabase.from("clinic_doctors").update({ active: !d.active }).eq("id", d.id);
    if (error) return toast(errorText(error), "error");
    toast(d.active ? `${d.name} hidden from the queue` : `${d.name} is back`);
    reload();
  }

  return (
    <Page>
      <PageHead title="Doctors" sub="Each doctor gets a token prefix, timings, a fee and, if you like, a login.">
        <button onClick={() => setEditing("new")} className={btnMain}><UserPlus size={17} aria-hidden /> Add doctor</button>
      </PageHead>

      {editing && (
        <DoctorForm
          key={editing === "new" ? "new" : editing.id}
          restaurantId={restaurant.id}
          doctor={editing === "new" ? undefined : editing}
          taken={active}
          onSaved={() => { setEditing(null); reload(); }}
          onCancel={() => setEditing(null)}
        />
      )}

      {doctors && doctors.length === 0 && !editing && (
        <div className={card}><Empty icon={Stethoscope} text="No doctors yet. Add the first one to start giving tokens." /></div>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {(doctors ?? []).map((d) => (
          <div key={d.id} className={`${card} p-4 flex flex-col gap-3 ${d.active ? "" : "opacity-60"}`}>
            <div className="flex items-center gap-3">
              <DoctorAvatar d={badge(d)} size={44} />
              <div className="flex-1 min-w-0">
                <div className="font-bold truncate">{d.name}</div>
                <div className="text-xs text-muted truncate">{[d.specialty, d.room].filter(Boolean).join(" · ") || "—"}</div>
              </div>
              <span className="font-display text-xl font-extrabold text-brand">{d.prefix}</span>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-sand p-2"><dt className="text-muted">Days</dt><dd className="font-bold">{daysText(d.days)}</dd></div>
              <div className="rounded-xl bg-sand p-2"><dt className="text-muted">Fee</dt><dd className="font-bold">₹{d.fee}</dd></div>
              <div className="rounded-xl bg-sand p-2 col-span-2"><dt className="text-muted">Timings</dt><dd className="font-bold">{d.sessions.map(([a, b]) => `${clock12(a)} – ${clock12(b)}`).join(", ")}</dd></div>
              <div className="rounded-xl bg-sand p-2 col-span-2"><dt className="text-muted">Share</dt><dd className="font-bold">{shareText(d)}</dd></div>
            </dl>
            <div className="flex flex-wrap gap-1.5">
              {d.user_id ? <Pill cls="bg-brand-soft text-brand">Has login</Pill> : <Pill>No login</Pill>}
              {d.online && <Pill>Online booking</Pill>}
              {!d.active && <Pill cls="bg-warn-soft text-warn-ink">Hidden</Pill>}
            </div>
            <div className="flex gap-2">
              <button onClick={() => setEditing(d)} className="flex-1 min-h-10 rounded-xl ring-1 ring-line text-sm font-bold inline-flex items-center justify-center gap-1.5 hover:bg-sand"><Pencil size={14} aria-hidden /> Edit</button>
              <button onClick={() => toggle(d)} className="flex-1 min-h-10 rounded-xl ring-1 ring-line text-sm font-bold hover:bg-sand">{d.active ? "Hide" : "Show again"}</button>
            </div>
          </div>
        ))}
      </div>
    </Page>
  );
}
