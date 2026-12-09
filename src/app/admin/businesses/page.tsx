"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, ChevronRight, LayoutGrid, List, Plus, Search, Users } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminContext";
import { BizAvatar, Card, FeatureChips, HealthPill, PageHeader, PlanBar, TypeIcon, btnPrimary } from "@/components/admin/ui";
import { TYPE_LABEL, healthOf, relTime, type Health, cash } from "@/lib/admin";
import type { BusinessType } from "@/lib/types";

type Filter = "all" | Health;

function BusinessesScreen() {
  const { businesses: list, loading, may } = useAdmin();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const [type, setType] = useState<BusinessType | "all">("all");
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: list.length, paid: 0, trial: 0, ending: 0, expired: 0, paused: 0 };
    list.forEach((b) => c[healthOf(b)]++);
    return c;
  }, [list]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list.filter(
      (b) =>
        (filter === "all" || healthOf(b) === filter) &&
        (type === "all" || b.business_type === type) &&
        (!q || b.name.toLowerCase().includes(q) || (b.owner_email ?? "").includes(q) || (b.phone ?? "").includes(q)),
    );
  }, [list, filter, type, search]);

  const chips: [Filter, string][] = [
    ["all", "All"],
    ["paid", "Paid"],
    ["trial", "Trial"],
    ["ending", "Ending soon"],
    ["expired", "Expired"],
    ["paused", "Paused"],
  ];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Businesses"
        subtitle="Every restaurant, shop, salon, hotel and clinic using your software."
        action={
          may("create") && (<button onClick={() => router.push("/admin/businesses/new")} className={btnPrimary}>
            <Plus size={18} aria-hidden /> New business
          </button>)
        }
      />

      <Card className="p-3 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex-1 min-w-[220px] flex items-center gap-2 rounded-xl bg-sand focus-within:ring-2 focus-within:ring-[#f97316] px-3 min-h-11">
            <Search size={18} className="text-slate-400" aria-hidden />
            <span className="sr-only">Search</span>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, owner email or phone" className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
          </label>
          <select value={type} onChange={(e) => setType(e.target.value as BusinessType | "all")} aria-label="Type" className="min-h-11 rounded-xl bg-sand px-3 text-sm">
            <option value="all">All types</option>
            <option value="restaurant">Restaurants</option>
            <option value="retail">Shops</option>
            <option value="salon">Salons</option>
            <option value="lodge">Lodges / hotels</option>
            <option value="clinic">Clinics / hospitals</option>
          </select>
          <div className="hidden sm:flex rounded-xl ring-1 ring-[#e4e4df] p-1 bg-slate-50" role="group" aria-label="View">
            <button onClick={() => setView("grid")} aria-pressed={view === "grid"} aria-label="Cards" className={`size-9 grid place-items-center rounded-lg ${view === "grid" ? "bg-white shadow-sm text-[#c2410c]" : "text-slate-500"}`}>
              <LayoutGrid size={16} />
            </button>
            <button onClick={() => setView("list")} aria-pressed={view === "list"} aria-label="List" className={`size-9 grid place-items-center rounded-lg ${view === "list" ? "bg-white shadow-sm text-[#c2410c]" : "text-slate-500"}`}>
              <List size={16} />
            </button>
          </div>
        </div>
        <div className="flex gap-2 overflow-x-auto -mx-3 px-3 pb-0.5">
          {chips.map(([k, l]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`whitespace-nowrap inline-flex items-center gap-1.5 px-3 min-h-9 rounded-full text-sm font-medium ${
                filter === k ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {l}
              <span className={`text-xs ${filter === k ? "text-white/70" : "text-slate-400"}`}>{counts[k]}</span>
            </button>
          ))}
        </div>
      </Card>

      {loading ? (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="h-52 animate-pulse bg-slate-100/60">
              <span className="sr-only">Loading</span>
            </Card>
          ))}
        </div>
      ) : shown.length === 0 ? (
        <Card className="p-10 flex flex-col items-center text-center gap-3">
          <span className="size-12 rounded-2xl bg-slate-100 grid place-items-center text-slate-400">
            <Building2 size={24} aria-hidden />
          </span>
          <p className="text-slate-600">{list.length === 0 ? "No businesses yet. Create the first one." : "Nothing matches these filters."}</p>
        </Card>
      ) : view === "grid" ? (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {shown.map((b) => (
            <Link key={b.id} href={`/admin/businesses/${b.id}`} className="group">
              <Card className="p-4 h-full flex flex-col gap-4 transition-shadow group-hover:shadow-md group-hover:ring-[#fdba74]">
                <div className="flex items-start gap-3">
                  <BizAvatar b={b} />
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{b.name}</div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500">
                      <TypeIcon type={b.business_type} size={13} /> {TYPE_LABEL[b.business_type]}{b.country === "AE" ? " · 🇦🇪 UAE" : ""}
                    </div>
                  </div>
                  <HealthPill b={b} />
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <Mini label="Today" value={cash(b.sales_today, b.country)} />
                  <Mini label="Bills" value={String(b.bills_today)} />
                  <Mini label="Staff" value={`${b.staff_count}/${b.max_staff}`} />
                </div>
                <PlanBar b={b} />
                <FeatureChips allowed={b.allowed_modules} />
                <div className="mt-auto pt-3 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
                  <Users size={13} aria-hidden />
                  <span className="truncate flex-1">
                    {b.owner_email ?? "No owner"}
                    {b.owner_pending && <span className="text-amber-600"> · not joined</span>}
                  </span>
                  <span className="whitespace-nowrap">Last bill {relTime(b.last_bill_at)}</span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-slate-100">
            {shown.map((b) => (
              <li key={b.id}>
                <Link href={`/admin/businesses/${b.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                  <BizAvatar b={b} />
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold text-slate-900 truncate">{b.name}</span>
                    <span className="block text-xs text-slate-500 truncate">
                      {TYPE_LABEL[b.business_type]}{b.country === "AE" ? " · UAE" : ""} · {b.owner_email ?? "no owner"}
                    </span>
                  </span>
                  <span className="hidden md:block w-28 text-right text-sm font-semibold">{cash(b.sales_today, b.country)}</span>
                  <span className="hidden md:block w-20 text-right text-sm text-slate-500">{b.staff_count}/{b.max_staff}</span>
                  <HealthPill b={b} />
                  <ChevronRight size={16} className="text-slate-300" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 py-2">
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className="text-sm font-semibold text-slate-900 truncate px-1">{value}</div>
    </div>
  );
}

export default function BusinessesPage() {
  return (
    <Suspense>
      <BusinessesScreen />
    </Suspense>
  );
}
