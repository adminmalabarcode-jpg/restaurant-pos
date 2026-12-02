"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, LogOut, Pencil, Plus, Search, ShieldCheck, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, money, timeAgo } from "@/lib/format";
import { BUSINESS_TYPES } from "@/lib/business";
import type { AllowedModules, BusinessType } from "@/lib/types";
import { useNotify } from "@/components/Notify";

interface Biz {
  id: string;
  name: string;
  business_type: BusinessType;
  status: "trial" | "active" | "suspended";
  valid_until: string | null;
  allowed_modules: AllowedModules;
  max_staff: number;
  created_at: string;
  owner_email: string | null;
  owner_pending: boolean;
  staff_count: number;
  bills_today: number;
  sales_today: number;
  last_bill_at: string | null;
}

const FEATURES: { key: keyof AllowedModules; label: string }[] = [
  { key: "dine_in", label: "Dine-in" },
  { key: "tables", label: "Tables screen" },
  { key: "kot", label: "KOT" },
  { key: "kitchen", label: "Kitchen screen" },
  { key: "delivery", label: "Delivery" },
  { key: "customers", label: "Customers" },
  { key: "reports", label: "Reports" },
];

const DEFAULT_FEATURES: Record<BusinessType, AllowedModules> = {
  restaurant: { dine_in: true, tables: true, kot: true, kitchen: true, delivery: true, customers: true, reports: true },
  retail: { dine_in: false, tables: false, kot: false, kitchen: false, delivery: true, customers: true, reports: true },
  salon: { dine_in: false, tables: false, kot: false, kitchen: false, delivery: false, customers: true, reports: true },
};

type Filter = "all" | "trial" | "active" | "expiring" | "locked";

interface Draft {
  id?: string;
  name: string;
  business_type: BusinessType;
  owner_email: string;
  status: Biz["status"];
  until: string; // yyyy-mm-dd, "" = no end date
  allowed: AllowedModules;
  max_staff: string;
  sample: boolean;
}

/** yyyy-mm-dd for a date some days/months from today */
function dateIn({ days = 0, months = 0 }: { days?: number; months?: number }, from?: string | null) {
  const base = from && new Date(from).getTime() > Date.now() ? new Date(from) : new Date();
  base.setMonth(base.getMonth() + months);
  base.setDate(base.getDate() + days);
  return base.toLocaleDateString("en-CA");
}
/** End of the chosen day, in this browser's time zone. */
function endOfDay(d: string) {
  return d ? new Date(`${d}T23:59:59`).toISOString() : null;
}
function isLocked(b: Biz) {
  return b.status === "suspended" || (b.valid_until !== null && new Date(b.valid_until).getTime() <= Date.now());
}
function daysLeft(b: Biz) {
  return b.valid_until ? Math.ceil((new Date(b.valid_until).getTime() - Date.now()) / 86_400_000) : null;
}

export default function AdminPage() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const { toast, confirm } = useNotify();
  const [state, setState] = useState<"loading" | "denied" | "ready">("loading");
  const [list, setList] = useState<Biz[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [support, setSupport] = useState({ support_name: "", support_phone: "", support_email: "" });

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_list_businesses");
    if (error) {
      toast(errorText(error), "error");
      return;
    }
    setList(
      ((data ?? []) as Biz[]).map((b) => ({
        ...b,
        staff_count: Number(b.staff_count),
        bills_today: Number(b.bills_today),
        sales_today: Number(b.sales_today),
      })),
    );
  }, [supabase, toast]);

  useEffect(() => {
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return router.replace("/login");
      const { data: ok } = await supabase.rpc("is_platform_admin");
      if (!ok) return setState("denied");
      const { data: sup } = await supabase.from("platform_settings").select("support_name, support_phone, support_email").maybeSingle();
      if (sup) setSupport({ support_name: sup.support_name ?? "", support_phone: sup.support_phone ?? "", support_email: sup.support_email ?? "" });
      await load();
      setState("ready");
    })();
  }, [supabase, router, load]);

  const counts = useMemo(() => {
    const c = { all: list.length, trial: 0, active: 0, expiring: 0, locked: 0, sales: 0, bills: 0 };
    for (const b of list) {
      const d = daysLeft(b);
      if (isLocked(b)) c.locked++;
      else if (b.status === "trial") c.trial++;
      else c.active++;
      if (!isLocked(b) && d !== null && d <= 7) c.expiring++;
      c.sales += b.sales_today;
      c.bills += b.bills_today;
    }
    return c;
  }, [list]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list.filter((b) => {
      if (q && !b.name.toLowerCase().includes(q) && !(b.owner_email ?? "").includes(q)) return false;
      const d = daysLeft(b);
      if (filter === "trial") return b.status === "trial" && !isLocked(b);
      if (filter === "active") return b.status === "active" && !isLocked(b);
      if (filter === "expiring") return !isLocked(b) && d !== null && d <= 7;
      if (filter === "locked") return isLocked(b);
      return true;
    });
  }, [list, filter, search]);

  function newDraft() {
    setDraft({
      name: "",
      business_type: "restaurant",
      owner_email: "",
      status: "active",
      until: dateIn({ months: 1 }),
      allowed: DEFAULT_FEATURES.restaurant,
      max_staff: "5",
      sample: true,
    });
  }

  function editDraft(b: Biz) {
    setDraft({
      id: b.id,
      name: b.name,
      business_type: b.business_type,
      owner_email: b.owner_email ?? "",
      status: b.status,
      until: b.valid_until ? new Date(b.valid_until).toLocaleDateString("en-CA") : "",
      allowed: { ...DEFAULT_FEATURES[b.business_type], ...b.allowed_modules },
      max_staff: String(b.max_staff),
      sample: false,
    });
  }

  function toggleFeature(k: keyof AllowedModules) {
    if (!draft) return;
    const a = { ...draft.allowed, [k]: !draft.allowed[k] };
    // Tables need dine-in; the kitchen screen needs KOT.
    if (k === "dine_in" && !a.dine_in) a.tables = false;
    if (k === "tables" && a.tables) a.dine_in = true;
    if (k === "kot" && !a.kot) a.kitchen = false;
    if (k === "kitchen" && a.kitchen) a.kot = true;
    setDraft({ ...draft, allowed: a });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const max = Number(draft.max_staff);
    if (!draft.name.trim()) return toast("Enter the business name.", "error");
    if (!draft.id && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.owner_email.trim())) return toast("Enter the owner's email.", "error");
    if (!Number.isInteger(max) || max < 0 || max > 500) return toast("Staff logins must be a whole number from 0 to 500.", "error");
    setBusy(true);
    const { error } = draft.id
      ? await supabase.rpc("admin_update_business", {
          p_id: draft.id,
          p_patch: {
            name: draft.name.trim(),
            business_type: draft.business_type,
            status: draft.status,
            valid_until: endOfDay(draft.until) ?? "",
            allowed_modules: draft.allowed,
            max_staff: max,
          },
        })
      : await supabase.rpc("admin_create_business", {
          p_name: draft.name.trim(),
          p_business_type: draft.business_type,
          p_owner_email: draft.owner_email.trim(),
          p_status: draft.status,
          p_valid_until: endOfDay(draft.until),
          p_allowed: draft.allowed,
          p_max_staff: max,
          p_with_sample: draft.sample,
        });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(draft.id ? `${draft.name.trim()} updated` : `${draft.name.trim()} created. Ask the owner to sign up with ${draft.owner_email.trim().toLowerCase()}.`);
    setDraft(null);
    load();
  }

  async function quick(b: Biz, patch: Record<string, unknown>, msg: string, ask?: { title: string; body: string; label: string; danger?: boolean }) {
    if (ask && !(await confirm({ title: ask.title, body: ask.body, confirmLabel: ask.label, danger: ask.danger }))) return;
    const { error } = await supabase.rpc("admin_update_business", { p_id: b.id, p_patch: patch });
    if (error) return toast(errorText(error), "error");
    toast(msg);
    load();
  }

  async function saveSupport(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await supabase
      .from("platform_settings")
      .update({
        support_name: support.support_name.trim() || "Support",
        support_phone: support.support_phone.trim() || null,
        support_email: support.support_email.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1);
    if (error) toast(errorText(error), "error");
    else toast("Support contact saved");
  }

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  if (state === "loading") return <div className="min-h-screen grid place-items-center text-muted">Loading…</div>;
  if (state === "denied")
    return (
      <div className="min-h-screen grid place-items-center p-6 text-center">
        <div className="flex flex-col gap-3 items-center">
          <p className="text-muted">This page is only for the software provider.</p>
          <Link href="/pos" className="min-h-11 px-4 rounded-xl border border-ink font-semibold grid place-items-center">Back to POS</Link>
        </div>
      </div>
    );

  return (
    <div className="min-h-screen">
      <header className="bg-ink text-sand px-4 md:px-6 pt-[calc(12px+env(safe-area-inset-top))] pb-3 flex items-center gap-3">
        <ShieldCheck size={22} className="text-orange-300" aria-hidden />
        <h1 className="font-display text-xl font-bold flex-1">Super admin</h1>
        <Link href="/pos" className="flex items-center gap-1 text-sm min-h-10 px-3 rounded-lg hover:bg-white/10">
          <ArrowLeft size={16} aria-hidden /> My POS
        </Link>
        <button onClick={signOut} aria-label="Sign out" className="size-10 grid place-items-center rounded-lg hover:bg-white/10">
          <LogOut size={18} />
        </button>
      </header>

      <main className="p-4 md:p-6 flex flex-col gap-4 max-w-5xl mx-auto">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <Stat label="Businesses" value={String(counts.all)} />
          <Stat label="On free trial" value={String(counts.trial)} />
          <Stat label="Ending in 7 days" value={String(counts.expiring)} warn={counts.expiring > 0} />
          <Stat label="Sales today (all)" value={money(counts.sales)} sub={`${counts.bills} bills`} />
        </div>

        <div className="flex flex-wrap items-center gap-2 justify-between">
          <div className="flex gap-2 overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0">
            {(
              [
                ["all", `All ${counts.all}`],
                ["trial", `Trial ${counts.trial}`],
                ["active", `Paid ${counts.active}`],
                ["expiring", `Ending soon ${counts.expiring}`],
                ["locked", `Locked ${counts.locked}`],
              ] as [Filter, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setFilter(k)}
                className={`whitespace-nowrap px-4 min-h-10 rounded-full text-sm font-medium border ${
                  filter === k ? "bg-ink text-white border-ink" : "bg-white border-line text-ink-2"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button onClick={newDraft} className="flex items-center gap-2 min-h-11 px-4 rounded-xl bg-brand text-white font-semibold">
            <Plus size={18} /> New business
          </button>
        </div>

        <label className="flex items-center gap-2 bg-white border border-line rounded-xl px-3 min-h-11">
          <Search size={18} className="text-muted" aria-hidden />
          <span className="sr-only">Search businesses</span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or owner email" className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
        </label>

        {shown.length === 0 ? (
          <p className="text-muted text-center py-10">No businesses here.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {shown.map((b) => {
              const locked = isLocked(b);
              const d = daysLeft(b);
              const badge = b.status === "suspended"
                ? ["Paused", "bg-nonveg text-white"]
                : locked
                  ? ["Expired", "bg-nonveg text-white"]
                  : b.status === "trial"
                    ? [`Trial · ${d}d left`, "bg-amber-300 text-ink"]
                    : d !== null && d <= 7
                      ? [`Paid · ${d}d left`, "bg-amber-300 text-ink"]
                      : ["Paid", "bg-ok text-white"];
              return (
                <li key={b.id} className="bg-white border border-line rounded-2xl p-3 flex flex-col gap-2">
                  <div className="flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{b.name}</span>
                        <span className={`text-xs font-semibold rounded-full px-2 py-0.5 ${badge[1]}`}>{badge[0]}</span>
                      </div>
                      <div className="text-sm text-muted truncate">
                        {BUSINESS_TYPES.find((t) => t.value === b.business_type)?.label} · {b.owner_email ?? "no owner"}
                        {b.owner_pending && " (not signed up yet)"}
                      </div>
                      <div className="text-xs text-muted">
                        Staff {b.staff_count}/{b.max_staff} · Today {b.bills_today} bills, {money(b.sales_today)}
                        {b.last_bill_at ? ` · last bill ${timeAgo(b.last_bill_at)}` : " · no bills yet"}
                        {b.valid_until ? ` · until ${new Date(b.valid_until).toLocaleDateString("en-IN")}` : " · no end date"}
                      </div>
                    </div>
                    <button aria-label={`Edit ${b.name}`} onClick={() => editDraft(b)} className="size-10 grid place-items-center rounded-lg border border-line shrink-0">
                      <Pencil size={16} />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => quick(b, { status: "active", valid_until: endOfDay(dateIn({ months: 1 }, b.valid_until)) }, `${b.name}: +1 month`)}
                      className="min-h-9 px-3 rounded-lg border border-line text-sm font-semibold"
                    >
                      +1 month
                    </button>
                    <button
                      onClick={() => quick(b, { status: "active", valid_until: endOfDay(dateIn({ months: 12 }, b.valid_until)) }, `${b.name}: +1 year`)}
                      className="min-h-9 px-3 rounded-lg border border-line text-sm font-semibold"
                    >
                      +1 year
                    </button>
                    {b.status === "suspended" ? (
                      <button onClick={() => quick(b, { status: "active" }, `${b.name} is active again`)} className="min-h-9 px-3 rounded-lg border border-ok text-ok text-sm font-semibold">
                        Activate
                      </button>
                    ) : (
                      <button
                        onClick={() =>
                          quick(b, { status: "suspended" }, `${b.name} paused`, {
                            title: `Pause ${b.name}?`,
                            body: "Billing stops at once for everyone in this business. Their data stays and reports can still be read.",
                            label: "Pause",
                            danger: true,
                          })
                        }
                        className="min-h-9 px-3 rounded-lg border border-line text-nonveg text-sm font-semibold"
                      >
                        Pause
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <form onSubmit={saveSupport} className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-3">
          <h2 className="text-xs font-bold tracking-wider text-muted">YOUR CONTACT (SHOWN TO BUSINESSES WHEN A TRIAL OR PLAN ENDS)</h2>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Name" value={support.support_name} onChange={(v) => setSupport({ ...support, support_name: v })} />
            <Field label="Phone / WhatsApp" value={support.support_phone} onChange={(v) => setSupport({ ...support, support_phone: v })} />
            <Field label="Email" value={support.support_email} onChange={(v) => setSupport({ ...support, support_email: v })} />
          </div>
          <button className="self-start min-h-11 px-4 rounded-xl border border-ink font-semibold">Save contact</button>
        </form>
      </main>

      {draft && (
        <div className="fixed inset-0 z-40 bg-ink/50 flex items-end sm:items-center justify-center" role="dialog" aria-modal aria-label="Business details">
          <form onSubmit={save} className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(20px+env(safe-area-inset-bottom))] flex flex-col gap-3 max-h-[95vh] overflow-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold">{draft.id ? "Edit business" : "New business"}</h2>
              <button type="button" aria-label="Close" onClick={() => setDraft(null)} className="size-11 grid place-items-center rounded-xl border border-line">
                <X size={20} />
              </button>
            </div>

            <Field label="Business name" value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} />
            {draft.id ? (
              <p className="text-sm text-muted">Owner: {draft.owner_email || "none"}</p>
            ) : (
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Owner&apos;s email
                <input type="email" inputMode="email" value={draft.owner_email} onChange={(e) => setDraft({ ...draft, owner_email: e.target.value })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
                <span className="font-normal text-muted">They sign up with this email and land straight in their business.</span>
              </label>
            )}

            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-semibold mb-1">Type</legend>
              <div className="grid grid-cols-3 gap-2">
                {BUSINESS_TYPES.map((t) => (
                  <button
                    type="button"
                    key={t.value}
                    onClick={() => setDraft({ ...draft, business_type: t.value, allowed: draft.id ? draft.allowed : DEFAULT_FEATURES[t.value] })}
                    className={`min-h-11 rounded-xl border text-sm font-semibold ${draft.business_type === t.value ? "bg-ink text-white border-ink" : "border-line"}`}
                  >
                    {t.label.split(" /")[0]}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-semibold mb-1">Plan</legend>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ["trial", "Free trial"],
                    ["active", "Paid"],
                    ["suspended", "Paused"],
                  ] as [Biz["status"], string][]
                ).map(([k, l]) => (
                  <button
                    type="button"
                    key={k}
                    onClick={() => setDraft({ ...draft, status: k, until: k === "trial" && !draft.id ? dateIn({ days: 14 }) : draft.until })}
                    className={`min-h-11 rounded-xl border text-sm font-semibold ${draft.status === k ? "bg-ink text-white border-ink" : "border-line"}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Valid until
                <input type="date" value={draft.until} onChange={(e) => setDraft({ ...draft, until: e.target.value })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
              </label>
              <div className="flex flex-wrap gap-2">
                {[
                  ["14 days", { days: 14 }],
                  ["1 month", { months: 1 }],
                  ["3 months", { months: 3 }],
                  ["6 months", { months: 6 }],
                  ["1 year", { months: 12 }],
                ].map(([l, p]) => (
                  <button type="button" key={l as string} onClick={() => setDraft({ ...draft, until: dateIn(p as { days?: number; months?: number }) })} className="min-h-9 px-3 rounded-lg border border-line text-sm">
                    {l as string}
                  </button>
                ))}
                <button type="button" onClick={() => setDraft({ ...draft, until: "" })} className="min-h-9 px-3 rounded-lg border border-line text-sm">
                  No end date
                </button>
              </div>
            </fieldset>

            <fieldset className="flex flex-col">
              <legend className="text-sm font-semibold mb-1">Features this business gets</legend>
              <div className="grid grid-cols-2 gap-x-3">
                {FEATURES.map((f) => (
                  <label key={f.key} className="flex items-center gap-3 min-h-11 border-b border-line cursor-pointer text-sm">
                    <input type="checkbox" checked={Boolean(draft.allowed[f.key])} onChange={() => toggleFeature(f.key)} className="size-5 accent-brand" />
                    {f.label}
                  </label>
                ))}
              </div>
              <span className="text-xs text-muted mt-1">Billing, open bills, items, settings and cash shift are always included.</span>
            </fieldset>

            <label className="flex flex-col gap-1 text-sm font-semibold">
              Staff logins allowed (owner not counted)
              <input inputMode="numeric" value={draft.max_staff} onChange={(e) => setDraft({ ...draft, max_staff: e.target.value.replace(/\D/g, "") })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
            </label>

            {!draft.id && (
              <label className="flex items-center gap-3 text-sm">
                <input type="checkbox" checked={draft.sample} onChange={(e) => setDraft({ ...draft, sample: e.target.checked })} className="size-5 accent-brand" />
                Add sample items so they can try it straight away
              </label>
            )}

            <button disabled={busy} className="min-h-12 rounded-xl bg-brand text-white font-bold disabled:opacity-60">
              {busy ? "Saving…" : draft.id ? "Save changes" : "Create business"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div className={`rounded-2xl border p-3 ${warn ? "border-amber-400 bg-amber-50" : "border-line bg-white"}`}>
      <div className="text-xs text-muted">{label}</div>
      <div className="font-display text-xl font-bold">{value}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </div>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <input value={value} onChange={(e) => onChange(e.target.value)} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
    </label>
  );
}
