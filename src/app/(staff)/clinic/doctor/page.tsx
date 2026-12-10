"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BellRing, Stethoscope } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { TOKEN_LABEL, ageText, clock12, sortQueue, todayIn, useDoctors, useTokens, type TokenRow } from "@/lib/clinic-data";
import { Empty, Page, card, field } from "@/components/clinic/ui";
import { LabResultCard } from "@/components/clinic/LabBits";
import { LAB_SELECT, type LabOrder } from "@/lib/lab";

/** A doctor's own queue, made for the phone. */
export default function DoctorQueuePage() {
  const { restaurant, userId, can } = useStaff();
  const { toast } = useNotify();
  const supabase = supabaseBrowser();
  const today = todayIn(restaurant.time_zone);
  const { doctors } = useDoctors(restaurant.id);
  const mine = doctors?.find((d) => d.user_id === userId);
  const [picked, setPicked] = useState("");
  useEffect(() => {
    if (!picked && doctors?.length) setPicked((mine ?? doctors[0]).id);
  }, [doctors, mine, picked]);
  const doctor = doctors?.find((d) => d.id === picked);
  const { tokens, reload } = useTokens(restaurant.id, today, picked || "00000000-0000-0000-0000-000000000000");

  const [results, setResults] = useState<LabOrder[]>([]);
  useEffect(() => {
    if (!picked) return;
    const load = () =>
      supabase.from("lab_orders").select(LAB_SELECT).eq("doctor_id", picked).eq("status", "result").order("result_at", { ascending: false })
        .then(({ data }: { data: unknown }) => setResults((data ?? []) as LabOrder[]));
    load();
    const ch = supabase.channel(`labdoc-${picked}`).on("postgres_changes", { event: "*", schema: "public", table: "lab_orders", filter: `doctor_id=eq.${picked}` }, () => load()).subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [supabase, picked]);

  const list = sortQueue(tokens ?? []);
  const inRoom = list.find((t) => t.status === "in");
  const next = inRoom ?? list.find((t) => t.status === "checked" || t.status === "waiting");
  const upNext = list.filter((t) => t !== next && ["checked", "waiting", "booked"].includes(t.status));
  const hour = new Date().getHours();

  async function callNext() {
    const { data, error } = await supabase.rpc("clinic_call_next", { p_doctor: picked });
    if (error) return toast(errorText(error), "error");
    const t = data as TokenRow | null;
    if (t?.id) toast(`${t.token} called in`);
    else toast("No one is waiting.", "info");
    reload();
  }

  return (
    <Page>
      <div className="max-w-xl w-full mx-auto flex flex-col gap-4">
        <div>
          <div className="text-sm text-muted">{hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"}</div>
          <h1 className="font-display text-2xl font-extrabold">{doctor?.name ?? "My patients"}</h1>
        </div>

        {results.length > 0 && (
          <section aria-label="New results" className={`${card} p-4 flex flex-col gap-2`}>
            <h2 className="font-bold">New results · {results.length}</h2>
            {results.map((r) => (
              <LabResultCard key={r.id} r={r} canSee={can("clinical")} onSeen={() => setResults(results.filter((x) => x.id !== r.id))} />
            ))}
          </section>
        )}

        {doctors && doctors.length === 0 && <div className={card}><Empty icon={Stethoscope} text="No doctors added yet." /></div>}

        {doctors && doctors.length > 1 && !mine && (
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink-2">
            Viewing
            <select value={picked} onChange={(e) => setPicked(e.target.value)} className={field}>
              {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
        )}

        <div className="grid grid-cols-3 gap-2">
          {([
            ["Waiting", list.filter((t) => t.status === "waiting" || t.status === "checked").length],
            ["Booked", list.filter((t) => t.status === "booked").length],
            ["Seen", list.filter((t) => t.status === "done").length],
          ] as [string, number][]).map(([k, v]) => (
            <div key={k} className={`${card} px-3 py-2.5`}>
              <div className="text-xs font-bold text-muted">{k}</div>
              <div className="font-display text-2xl font-extrabold">{v}</div>
            </div>
          ))}
        </div>

        {next ? (
          <section aria-label="Next patient" className="rounded-[24px] bg-[#0E1B22] text-white p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#8FC9C7]">{next.status === "in" ? "In your room" : "Next patient"}</span>
              <span className="font-display text-3xl font-extrabold text-[#F2B266]">{next.token}</span>
            </div>
            <div>
              <div className="text-lg font-bold">{next.patient?.name}</div>
              <div className="text-sm text-[#A9BCC2]">{[next.patient ? ageText(next.patient) : "", next.reason, next.slot ? clock12(next.slot) : "Walk-in"].filter(Boolean).join(" · ")}</div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {next.patient?.allergy && <span className="text-xs font-bold px-2 py-1 rounded-md bg-[#3A1D1D] text-[#FFC9C9]">Allergy: {next.patient.allergy}</span>}
              {next.patient?.alert && <span className="text-xs font-bold px-2 py-1 rounded-md bg-[#3A2A12] text-[#FCD9A0]">{next.patient.alert}</span>}
            </div>
            <div className="flex gap-2">
              <Link href={`/clinic/consult?token=${next.id}`} className="flex-1 min-h-12 rounded-2xl bg-[#2BB3AE] text-[#062626] font-extrabold grid place-items-center">
                <span className="inline-flex items-center gap-2"><Stethoscope size={18} aria-hidden /> {next.status === "in" ? "Open consult" : "Start consult"}</span>
              </Link>
              <button onClick={callNext} className="min-h-12 px-4 rounded-2xl ring-1 ring-white/25 font-bold inline-flex items-center gap-2"><BellRing size={18} aria-hidden /> Call next</button>
            </div>
          </section>
        ) : doctors?.length ? (
          <div className={`${card} p-6 text-center text-muted`}>No one is waiting for you right now.</div>
        ) : null}

        {upNext.length > 0 && (
          <>
            <h2 className="font-bold">Up next</h2>
            <ul className="flex flex-col gap-2">
              {upNext.map((t) => (
                <li key={t.id} className={`${card} flex items-center gap-3 px-4 py-3`}>
                  <span className="w-12 font-display font-bold text-brand">{t.token}</span>
                  <span className="flex-1 min-w-0">
                    <Link href={`/clinic/patients/${t.patient_id}`} className="block font-semibold truncate hover:underline">{t.patient?.name}</Link>
                    <span className="block text-xs text-muted">{t.slot ? clock12(t.slot) : "Walk-in"}{t.reason ? ` · ${t.reason}` : ""}</span>
                  </span>
                  <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${TOKEN_LABEL[t.status].cls}`}>{TOKEN_LABEL[t.status].label}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Page>
  );
}
