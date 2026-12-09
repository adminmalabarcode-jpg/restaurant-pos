"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Search, UserPlus, Users } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { supabaseBrowser } from "@/lib/supabase/client";
import { ageText, type PatientRow } from "@/lib/clinic-data";
import { Sheet } from "@/components/Sheet";
import { NewPatientForm } from "@/components/clinic/PatientPicker";
import { Empty, Page, PageHead, Pill, Tabs, btnLine, btnMain, card } from "@/components/clinic/ui";

type Filter = "recent" | "alerts";
const PAGE = 50;

function like(s: string) {
  return `%${s.replace(/[%_\\,()."':*]/g, " ").trim().replace(/\s+/g, "%")}%`;
}

export default function PatientsPage() {
  const { restaurant } = useStaff();
  const supabase = supabaseBrowser();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("recent");
  const [list, setList] = useState<PatientRow[] | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      let query = supabase.from("clinic_patients").select("*").eq("restaurant_id", restaurant.id).order("created_at", { ascending: false }).limit(limit + 1);
      const s = q.trim();
      if (s) {
        const digits = s.replace(/\D/g, "");
        const parts = [`name.ilike.${like(s)}`, `code.ilike.${like(s)}`];
        if (digits.length >= 3) parts.push(`phone.ilike.${like(digits)}`);
        query = query.or(parts.join(","));
      }
      if (filter === "alerts") query = query.or("allergy.neq.,alert.neq.");
      const { data } = await query;
      if (alive) setList((data ?? []) as PatientRow[]);
    }, 200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [supabase, restaurant.id, q, filter, limit]);

  const shown = (list ?? []).slice(0, limit);
  return (
    <Page>
      <PageHead title="Patients" sub="Records, visits and alerts">
        <button onClick={() => setAdding(true)} className={btnMain}><UserPlus size={17} aria-hidden /> New patient</button>
      </PageHead>
      <div className={`${card} p-3 flex flex-col gap-3`}>
        <label className="flex items-center gap-2 min-h-11 px-3 rounded-xl bg-sand">
          <Search size={16} className="text-muted" aria-hidden />
          <span className="sr-only">Search patients</span>
          <input value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} placeholder="Name, mobile or patient no." className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
        </label>
        <Tabs label="Filter" value={filter} onChange={setFilter} items={[["recent", "All"], ["alerts", "Allergy / alert"]]} />
      </div>
      <div className={`${card} overflow-hidden`}>
        {list && shown.length === 0 ? (
          <Empty icon={Users} text={q ? "No patients match." : "No patients yet. They are added when you give a token or book."} />
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((p) => (
              <li key={p.id}>
                <Link href={`/clinic/patients/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-sand">
                  <span className="size-10 rounded-full bg-brand-soft text-brand grid place-items-center font-extrabold text-sm shrink-0">
                    {p.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold truncate">{p.name}</span>
                    <span className="block text-xs text-muted truncate">{[p.code, ageText(p), p.phone].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="hidden sm:flex gap-1.5">
                    {p.allergy && <Pill cls="bg-rose-100 text-rose-800">Allergy</Pill>}
                    {p.alert && <Pill cls="bg-warn-soft text-warn-ink">Alert</Pill>}
                  </span>
                  <ChevronRight size={16} className="text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      {(list?.length ?? 0) > limit && <button onClick={() => setLimit(limit + PAGE)} className={`${btnLine} self-center`}>Show more</button>}

      {adding && (
        <Sheet title="New patient" onClose={() => setAdding(false)}>
          <NewPatientForm restaurantId={restaurant.id} onSaved={(p) => router.push(`/clinic/patients/${p.id}`)} />
        </Sheet>
      )}
    </Page>
  );
}
