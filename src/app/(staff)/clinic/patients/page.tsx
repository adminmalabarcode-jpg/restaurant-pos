"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, Search, UserPlus, Users } from "lucide-react";
import { useNotify } from "@/components/Notify";
import { SAMPLE_PATIENTS, rupees } from "@/lib/clinic";
import { Empty, Page, PageHead, Pill, SampleNote, Tabs, btnMain, card } from "@/components/clinic/ui";

type Filter = "all" | "today" | "dues" | "alerts";

export default function PatientsPage() {
  const { toast } = useNotify();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return SAMPLE_PATIENTS.filter(
      (p) =>
        (!s || p.name.toLowerCase().includes(s) || p.phone.replace(/\s/g, "").includes(s.replace(/\s/g, "")) || p.code.toLowerCase().includes(s)) &&
        (filter === "all" || (filter === "today" && p.lastVisit === "Today") || (filter === "dues" && p.balance > 0) || (filter === "alerts" && (p.allergy || p.alert))),
    );
  }, [q, filter]);

  return (
    <Page>
      <PageHead title="Patients" sub="Records, visits, files and balances">
        <button onClick={() => toast("New patient form opens here.", "info")} className={btnMain}><UserPlus size={17} aria-hidden /> New patient</button>
      </PageHead>
      <SampleNote what="patients" />
      <div className={`${card} p-3 flex flex-col gap-3`}>
        <label className="flex items-center gap-2 min-h-11 px-3 rounded-xl bg-sand">
          <Search size={16} className="text-muted" aria-hidden />
          <span className="sr-only">Search patients</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone or patient ID" className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
        </label>
        <Tabs label="Filter" value={filter} onChange={setFilter} items={[["all", "All"], ["today", "Seen today"], ["dues", "Balance due"], ["alerts", "Allergy / alert"]]} />
      </div>
      <div className={`${card} overflow-hidden`}>
        {shown.length === 0 ? (
          <Empty icon={Users} text="No patients match." />
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((p) => (
              <li key={p.id}>
                <Link href={`/clinic/patients/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-sand">
                  <span className="size-10 rounded-full bg-brand-soft text-brand grid place-items-center font-extrabold text-sm shrink-0">
                    {p.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold truncate">{p.name}</span>
                    <span className="block text-xs text-muted truncate">{p.sex} · {p.age} yrs · {p.code} · {p.phone}</span>
                  </span>
                  <span className="hidden sm:flex gap-1.5">
                    {p.allergy && <Pill cls="bg-rose-100 text-rose-800">Allergy</Pill>}
                    {p.balance > 0 && <Pill cls="bg-warn-soft text-warn-ink">Due {rupees(p.balance)}</Pill>}
                  </span>
                  <span className="hidden md:block w-24 text-right text-xs text-muted">Last: {p.lastVisit}</span>
                  <ChevronRight size={16} className="text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Page>
  );
}
