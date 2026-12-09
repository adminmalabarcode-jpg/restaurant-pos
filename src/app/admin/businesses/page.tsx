"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, ChevronRight, LayoutGrid, List, Plus, Search, Users, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { useAdmin } from "@/components/admin/AdminContext";
import { useNotify } from "@/components/Notify";
import { BizAvatar, Card, FeatureChips, HealthPill, PageHeader, PlanBar, Switch, TypeIcon, btnGhost, btnPrimary, featureIcon, inputCls } from "@/components/admin/ui";
import { DEFAULT_FEATURES, FEATURES, TYPE_LABEL, dateIn, endOfDay, healthOf, inr, relTime, toggleFeature, type Health, cash } from "@/lib/admin";
import type { AllowedModules, BusinessType, ClinicSettings } from "@/lib/types";
import { ClinicFields } from "@/components/admin/ClinicFields";
import { DEFAULT_CLINIC } from "@/lib/clinic";

type Filter = "all" | Health;

function BusinessesScreen() {
  const { businesses: list, loading } = useAdmin();
  const params = useSearchParams();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const [type, setType] = useState<BusinessType | "all">("all");
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");
  const creating = params.get("new") === "1";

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
    <div className="p-4 md:p-8 flex flex-col gap-5 max-w-7xl mx-auto">
      <PageHeader
        title="Businesses"
        subtitle="Every restaurant, shop, salon, hotel and clinic using your software."
        action={
          <button onClick={() => router.push("/admin/businesses?new=1")} className={btnPrimary}>
            <Plus size={18} aria-hidden /> New business
          </button>
        }
      />

      <Card className="p-3 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex-1 min-w-[220px] flex items-center gap-2 rounded-xl bg-slate-50 ring-1 ring-slate-200 focus-within:ring-2 focus-within:ring-indigo-500 px-3 min-h-11">
            <Search size={18} className="text-slate-400" aria-hidden />
            <span className="sr-only">Search</span>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, owner email or phone" className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
          </label>
          <select value={type} onChange={(e) => setType(e.target.value as BusinessType | "all")} aria-label="Type" className="min-h-11 rounded-xl bg-slate-50 ring-1 ring-slate-200 px-3 text-sm">
            <option value="all">All types</option>
            <option value="restaurant">Restaurants</option>
            <option value="retail">Shops</option>
            <option value="salon">Salons</option>
            <option value="lodge">Lodges / hotels</option>
            <option value="clinic">Clinics / hospitals</option>
          </select>
          <div className="hidden sm:flex rounded-xl ring-1 ring-slate-200 p-1 bg-slate-50" role="group" aria-label="View">
            <button onClick={() => setView("grid")} aria-pressed={view === "grid"} aria-label="Cards" className={`size-9 grid place-items-center rounded-lg ${view === "grid" ? "bg-white shadow-sm text-indigo-600" : "text-slate-500"}`}>
              <LayoutGrid size={16} />
            </button>
            <button onClick={() => setView("list")} aria-pressed={view === "list"} aria-label="List" className={`size-9 grid place-items-center rounded-lg ${view === "list" ? "bg-white shadow-sm text-indigo-600" : "text-slate-500"}`}>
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
              <Card className="p-4 h-full flex flex-col gap-4 transition-shadow group-hover:shadow-md group-hover:ring-indigo-200">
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

      {creating && <CreatePanel onClose={() => router.replace("/admin/businesses")} />}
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

function CreatePanel({ onClose }: { onClose: () => void }) {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const { reload } = useAdmin();
  const { toast } = useNotify();
  const [name, setName] = useState("");
  const [owner, setOwner] = useState("");
  const [type, setType] = useState<BusinessType>("restaurant");
  const [plan, setPlan] = useState<"trial" | "active">("active");
  const [until, setUntil] = useState(dateIn({ months: 1 }));
  const [allowed, setAllowed] = useState<AllowedModules>(DEFAULT_FEATURES.restaurant);
  const [maxStaff, setMaxStaff] = useState("5");
  const [sample, setSample] = useState(true);
  const [country, setCountryPick] = useState<"IN" | "AE">("IN");
  const [clinic, setClinic] = useState<ClinicSettings>(DEFAULT_CLINIC);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const max = Number(maxStaff);
    if (!name.trim()) return toast("Enter the business name.", "error");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner.trim())) return toast("Enter the owner's email.", "error");
    if (!Number.isInteger(max) || max < 0 || max > 500) return toast("Staff logins must be 0 to 500.", "error");
    if (type === "clinic" && clinic.categories.length === 0) return toast("Pick at least one clinic category.", "error");
    setBusy(true);
    const { data, error } = await supabase.rpc("admin_create_business", {
      p_name: name.trim(),
      p_business_type: type,
      p_owner_email: owner.trim(),
      p_status: plan,
      p_valid_until: endOfDay(until),
      p_allowed: allowed,
      p_max_staff: max,
      p_with_sample: sample,
    });
    if (!error && type === "clinic") {
      const { error: kErr } = await supabase.rpc("admin_set_clinic", { p_id: data as string, p_clinic: clinic });
      if (kErr) toast(errorText(kErr), "error");
    }
    if (!error && country === "AE") {
      const { error: cErr } = await supabase.rpc("admin_set_country", { p_id: data as string, p_country: "AE" });
      if (cErr) toast(errorText(cErr), "error");
    }
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(`${name.trim()} created. The owner signs up with ${owner.trim().toLowerCase()}.`);
    await reload();
    router.replace(`/admin/businesses/${data as string}`);
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal aria-label="New business">
      <button aria-label="Close" onClick={onClose} className="absolute inset-0 bg-slate-950/40 backdrop-blur-[2px]" />
      <form onSubmit={create} className="relative w-full sm:max-w-lg h-full bg-slate-50 shadow-2xl flex flex-col">
        <div className="flex items-center gap-3 px-5 h-16 bg-white border-b border-slate-200 pt-[env(safe-area-inset-top)] box-content">
          <h2 className="font-display text-lg font-bold flex-1">New business</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="size-10 grid place-items-center rounded-xl hover:bg-slate-100">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-5">
          <Section title="Business">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g. Kerala Hardware" />
            </label>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Country">
              {(["IN", "AE"] as const).map((c) => (
                <button
                  type="button"
                  key={c}
                  aria-pressed={country === c}
                  onClick={() => setCountryPick(c)}
                  className={`rounded-2xl p-3 text-sm font-semibold ring-1 ${country === c ? "bg-indigo-50 ring-2 ring-indigo-500 text-indigo-700" : "bg-white ring-slate-200 text-slate-600"}`}
                >
                  {c === "IN" ? "🇮🇳 India · ₹ · GST" : "🇦🇪 UAE · AED · VAT"}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(["restaurant", "retail", "salon", "lodge", "clinic"] as BusinessType[]).map((t) => (
                <button
                  type="button"
                  key={t}
                  onClick={() => {
                    setType(t);
                    setAllowed(DEFAULT_FEATURES[t]);
                  }}
                  className={`flex flex-col items-center gap-1.5 rounded-2xl p-3 text-sm font-semibold ring-1 ${
                    type === t ? "bg-indigo-50 ring-2 ring-indigo-500 text-indigo-700" : "bg-white ring-slate-200 text-slate-600"
                  }`}
                >
                  <TypeIcon type={t} size={22} />
                  {TYPE_LABEL[t]}
                </button>
              ))}
            </div>
          </Section>

          {type === "clinic" && (
            <Section title="Clinic">
              <ClinicFields value={clinic} onChange={setClinic} />
            </Section>
          )}

          <Section title="Owner">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
              Owner&apos;s email
              <input type="email" inputMode="email" value={owner} onChange={(e) => setOwner(e.target.value)} className={inputCls} placeholder="owner@example.com" />
              <span className="text-xs font-normal text-slate-500">They sign up at the normal login with this email and land straight in this business.</span>
            </label>
          </Section>

          <Section title="Plan">
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["active", "Paid", "Billing works until the date below"],
                  ["trial", "Free trial", "Shows a trial countdown"],
                ] as const
              ).map(([k, l, h]) => (
                <button
                  type="button"
                  key={k}
                  onClick={() => {
                    setPlan(k);
                    setUntil(k === "trial" ? dateIn({ days: 14 }) : dateIn({ months: 1 }));
                  }}
                  className={`text-left rounded-2xl p-3 ring-1 ${plan === k ? "bg-indigo-50 ring-2 ring-indigo-500" : "bg-white ring-slate-200"}`}
                >
                  <div className="font-semibold text-sm">{l}</div>
                  <div className="text-xs text-slate-500">{h}</div>
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
              Valid until
              <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className={inputCls} />
            </label>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["14 days", { days: 14 }],
                  ["1 month", { months: 1 }],
                  ["3 months", { months: 3 }],
                  ["6 months", { months: 6 }],
                  ["1 year", { months: 12 }],
                ] as const
              ).map(([l, p]) => (
                <button type="button" key={l} onClick={() => setUntil(dateIn(p))} className={btnGhost}>
                  {l}
                </button>
              ))}
              <button type="button" onClick={() => setUntil("")} className={btnGhost}>
                No end date
              </button>
            </div>
          </Section>

          <Section title="Features">
            <ul className="bg-white rounded-2xl ring-1 ring-slate-200 divide-y divide-slate-100">
              {FEATURES.map((f) => {
                const I = featureIcon(f.key);
                return (
                  <li key={f.key} className="flex items-center gap-3 px-3 py-2.5">
                    <span className="size-8 rounded-lg bg-slate-100 text-slate-600 grid place-items-center">
                      <I size={16} aria-hidden />
                    </span>
                    <span className="flex-1">
                      <span className="block text-sm font-medium">{f.label}</span>
                      <span className="block text-xs text-slate-500">{f.hint}</span>
                    </span>
                    <Switch on={allowed[f.key]} onChange={() => setAllowed(toggleFeature(allowed, f.key))} label={f.label} />
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-slate-500">Billing, open bills, items, settings and cash shift are always included.</p>
          </Section>

          <Section title="Limits">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
              Staff logins (owner not counted)
              <input inputMode="numeric" value={maxStaff} onChange={(e) => setMaxStaff(e.target.value.replace(/\D/g, ""))} className={inputCls} />
            </label>
            <label className="flex items-center gap-3 text-sm text-slate-700">
              <input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} className="size-5 accent-indigo-600" />
              Add sample items so they can try it straight away
            </label>
          </Section>
        </div>

        <div className="p-4 bg-white border-t border-slate-200 pb-[calc(16px+env(safe-area-inset-bottom))] grid grid-cols-2 gap-2">
          <button type="button" onClick={onClose} className={btnGhost + " min-h-12"}>
            Cancel
          </button>
          <button disabled={busy} className={btnPrimary + " min-h-12"}>
            {busy ? "Creating…" : "Create business"}
          </button>
        </div>
      </form>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

export default function BusinessesPage() {
  return (
    <Suspense>
      <BusinessesScreen />
    </Suspense>
  );
}
