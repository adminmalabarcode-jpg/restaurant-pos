"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BellRing, CalendarPlus, Search, Stethoscope, UserPlus } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { TOKEN_LABEL, badge, clock12, sortQueue, todayIn, useDoctors, useTokens, type TokenRow, type TokenStatus } from "@/lib/clinic-data";
import { TokenSheet } from "@/components/clinic/TokenSheet";
import { DoctorAvatar, Empty, Page, PageHead, Stat, btnLine, btnMain, card } from "@/components/clinic/ui";

export default function ClinicQueuePage() {
  const { restaurant, can } = useStaff();
  const { toast } = useNotify();
  const supabase = supabaseBrowser();
  const today = todayIn(restaurant.time_zone);
  const { doctors } = useDoctors(restaurant.id);
  const { tokens, reload } = useTokens(restaurant.id, today);
  const [q, setQ] = useState("");
  const [sheet, setSheet] = useState(false);
  const medical = can("clinical");

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const all = tokens ?? [];
    return s ? all.filter((t) => (t.patient?.name ?? "").toLowerCase().includes(s) || t.token.toLowerCase().includes(s) || (t.patient?.phone ?? "").includes(s)) : all;
  }, [tokens, q]);

  const all = tokens ?? [];
  const waiting = all.filter((t) => t.status === "waiting" || t.status === "checked").length;

  async function callNext(doctorId: string) {
    const { data, error } = await supabase.rpc("clinic_call_next", { p_doctor: doctorId });
    if (error) return toast(errorText(error), "error");
    const t = data as TokenRow | null;
    if (!t?.id) toast("No one is waiting for this doctor.", "info");
    else toast(`${t.token} — please come in`);
    reload();
  }

  async function setStatus(t: TokenRow, status: TokenStatus) {
    const { error } = await supabase.from("clinic_tokens").update({ status }).eq("id", t.id);
    if (error) return toast(errorText(error), "error");
    reload();
  }

  return (
    <Page wide>
      <PageHead title="Today's queue" sub={`${new Date(today + "T00:00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })} · ${doctors?.length ?? 0} doctors`}>
        <label className="flex items-center gap-2 min-h-11 px-3 rounded-xl bg-white ring-1 ring-line min-w-[220px]">
          <Search size={16} className="text-muted" aria-hidden />
          <span className="sr-only">Search the queue</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, mobile or token" className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
        </label>
        <Link href="/clinic/appointments" className={btnLine}><CalendarPlus size={17} aria-hidden /> Appointment</Link>
        <button onClick={() => setSheet(true)} disabled={!doctors?.length} className={btnMain}><UserPlus size={17} aria-hidden /> Walk-in token</button>
      </PageHead>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Tokens today" value={String(all.filter((t) => t.status !== "cancelled").length)} note={`${all.filter((t) => t.source === "walkin").length} walk-in · ${all.filter((t) => t.source === "online").length} online`} />
        <Stat label="Waiting now" value={String(waiting)} tone="text-warn-ink" note="Checked in or waiting" />
        <Stat label="In room" value={String(all.filter((t) => t.status === "in").length)} />
        <Stat label="Seen" value={String(all.filter((t) => t.status === "done").length)} />
      </div>

      {doctors && doctors.length === 0 && (
        <div className={card}>
          <Empty icon={Stethoscope} text="Add a doctor first, then give tokens here." />
          <div className="pb-6 flex justify-center"><Link href="/clinic/doctors" className={btnMain}>Add doctor</Link></div>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 items-start">
        {(doctors ?? []).map((d) => {
          const list = sortQueue(shown.filter((t) => t.doctor_id === d.id));
          const now = list.find((t) => t.status === "in");
          const rest = list.filter((t) => !["in", "done", "cancelled", "noshow"].includes(t.status));
          const seen = list.filter((t) => t.status === "done").length;
          return (
            <section key={d.id} aria-label={d.name} className={`${card} p-4 flex flex-col gap-3`}>
              <div className="flex items-center gap-3">
                <DoctorAvatar d={badge(d)} />
                <div className="flex-1 min-w-0">
                  <div className="font-bold truncate">{d.name}</div>
                  <div className="text-xs text-muted truncate">{[d.specialty, d.room].filter(Boolean).join(" · ")}</div>
                </div>
                <span className="text-xs font-bold px-2 py-1 rounded-full bg-sand text-muted">{seen} seen</span>
              </div>
              <div className="rounded-2xl bg-[#0E1B22] text-white px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#8FC9C7]">Now in room</div>
                  <div className="font-semibold truncate">{now ? `${now.patient?.name ?? "—"}${now.reason ? ` · ${now.reason}` : ""}` : "—"}</div>
                </div>
                <div className="font-display text-3xl font-extrabold text-[#F2B266]">{now?.token ?? "—"}</div>
              </div>
              <ul className="flex flex-col">
                {rest.length === 0 && <li className="text-sm text-muted py-2">No one waiting.</li>}
                {rest.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 py-2.5 border-b border-line last:border-0">
                    <span className="w-12 font-display font-bold text-brand">{t.token}</span>
                    <span className="flex-1 min-w-0">
                      {medical ? (
                        <Link href={`/clinic/patients/${t.patient_id}`} className="block text-sm font-semibold truncate hover:underline">{t.patient?.name}</Link>
                      ) : (
                        <span className="block text-sm font-semibold truncate">{t.patient?.name}</span>
                      )}
                      <span className="block text-xs text-muted truncate">
                        {t.slot ? clock12(t.slot) : "Walk-in"}{t.source === "online" ? " · Online" : ""}{t.reason ? ` · ${t.reason}` : ""}
                        {t.patient?.allergy ? " · Allergy" : ""}
                      </span>
                    </span>
                    {t.status === "booked" ? (
                      <>
                        <button onClick={() => setStatus(t, "checked")} className="min-h-9 px-2.5 rounded-lg bg-brand-soft text-brand text-xs font-bold">Check in</button>
                        <button onClick={() => setStatus(t, "noshow")} className="min-h-9 px-2 rounded-lg ring-1 ring-line text-xs font-bold text-muted" aria-label={`Mark ${t.token} no-show`}>No-show</button>
                      </>
                    ) : (
                      <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${TOKEN_LABEL[t.status].cls}`}>{TOKEN_LABEL[t.status].label}</span>
                    )}
                  </li>
                ))}
              </ul>
              {can("billing") && list.some((t) => t.status === "done") && (
                <details className="rounded-2xl bg-sand px-3 py-2 text-sm">
                  <summary className="cursor-pointer font-bold">Seen today · make bill</summary>
                  <ul className="mt-1">
                    {list.filter((t) => t.status === "done").map((t) => (
                      <li key={t.id} className="flex items-center gap-2 py-1.5">
                        <span className="w-12 font-bold text-muted">{t.token}</span>
                        <span className="flex-1 truncate">{t.patient?.name}</span>
                        <Link href={`/clinic/billing?patient=${t.patient_id}`} className="min-h-8 px-3 rounded-full bg-white text-xs font-bold grid place-items-center">Bill</Link>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <button onClick={() => callNext(d.id)} className={`${btnLine} w-full`}><BellRing size={16} aria-hidden /> {now ? "Finish & call next" : "Call next"}</button>
            </section>
          );
        })}
      </div>

      {sheet && doctors && (
        <TokenSheet
          restaurantId={restaurant.id}
          doctors={doctors}
          day={today}
          today={today}
          mode="walkin"
          taken={all}
          onClose={() => setSheet(false)}
          onDone={() => { setSheet(false); reload(); }}
        />
      )}
    </Page>
  );
}
