"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft, BadgeCheck, CalendarClock, IndianRupee, MapPin, Minus, Package, Pause, Phone, Play, Plus,
  Receipt, SlidersHorizontal, Store, TrendingUp, UserRound, Users,
} from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { useAdmin } from "@/components/admin/AdminContext";
import { useNotify } from "@/components/Notify";
import { STATE_LABEL, useTypeFeatures } from "@/lib/features";
import { ActivityPanel, PeoplePanel } from "@/components/admin/PeoplePanel";
import { ClinicCard } from "@/components/admin/ClinicFields";
import { AddonsCard } from "@/components/admin/LoginAddonCard";
import { BizAvatar, Card, CardTitle, HealthPill, PlanBar, StatCard, Switch, TypeIcon, btnGhost, btnPrimary, featureIcon, inputCls } from "@/components/admin/ui";
import { FEATURES, TYPE_LABEL, cash, dateIn, endOfDay, healthOf, relTime, toggleFeature } from "@/lib/admin";
import type { BusinessType } from "@/lib/types";

export default function BusinessDetail() {
  const supabase = supabaseBrowser();
  const { id } = useParams<{ id: string }>();
  const { businesses, loading, reload } = useAdmin();
  const { toast, confirm } = useNotify();
  const b = businesses.find((x) => x.id === id);

  const [name, setName] = useState("");
  const [type, setType] = useState<BusinessType>("restaurant");
  const [maxStaff, setMaxStaff] = useState(5);
  const [country, setCountryPick] = useState<"IN" | "AE">("IN");
  const [plan, setPlan] = useState<"trial" | "active">("active");
  const [until, setUntil] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const tf = useTypeFeatures();
  const [tab, setTab] = useState<"summary" | "people" | "activity">(() =>
    typeof window !== "undefined" && window.location.hash === "#people" ? "people" : "summary",
  );

  // Fill the forms when the business loads or changes.
  useEffect(() => {
    if (!b) return;
    setName(b.name);
    setType(b.business_type);
    setMaxStaff(b.max_staff);
    setCountryPick(b.country ?? "IN");
    setPlan(b.status === "trial" ? "trial" : "active");
    setUntil(b.valid_until ? new Date(b.valid_until).toLocaleDateString("en-CA") : "");
  }, [b]);

  if (loading) return <div className="p-8 text-slate-500">Loading…</div>;
  if (!b)
    return (
      <div className="p-8 flex flex-col gap-3 items-start">
        <p className="text-slate-600">Business not found.</p>
        <Link href="/admin/businesses" className={btnGhost}>Back to businesses</Link>
      </div>
    );
  const biz = b;

  async function update(patch: Record<string, unknown>, msg: string, key: string) {
    setBusy(key);
    const { error } = await supabase.rpc("admin_update_business", { p_id: biz.id, p_patch: patch });
    setBusy(null);
    if (error) {
      toast(errorText(error), "error");
      return false;
    }
    toast(msg);
    await reload();
    return true;
  }

  async function savePlan() {
    await update({ status: biz.status === "suspended" ? "suspended" : plan, valid_until: endOfDay(until) ?? "" }, "Plan saved", "plan");
  }

  async function saveDetails() {
    if (!name.trim()) return toast("Enter the business name.", "error");
    if (type !== biz.business_type) {
      const ok = await confirm({
        title: `Change ${biz.name} to a ${TYPE_LABEL[type]}?`,
        body: "Words in their app change (Menu, Products, Services). Their items and bills stay. Check the features below after this.",
        confirmLabel: "Change type",
      });
      if (!ok) return;
    }
    if (country !== (biz.country ?? "IN")) {
      const ok = await confirm({
        title: `Move ${biz.name} to ${country === "AE" ? "the UAE" : "India"}?`,
        body:
          country === "AE"
            ? "Money shows in AED, time in Dubai, tax becomes 5% VAT with prices including VAT, and bills become UAE Tax Invoices (English and Arabic). The owner must then enter the TRN and emirate in Settings. Old bills keep their amounts."
            : "Money shows in ₹, time in India, tax becomes GST. Old bills keep their amounts.",
        confirmLabel: "Change country",
      });
      if (!ok) return;
      setBusy("details");
      const { error } = await supabase.rpc("admin_set_country", { p_id: biz.id, p_country: country });
      setBusy(null);
      if (error) return toast(errorText(error), "error");
    }
    await update({ name: name.trim(), business_type: type, max_staff: maxStaff }, "Details saved", "details");
  }

  async function pauseOrResume() {
    if (biz.status === "suspended") {
      await update({ status: plan === "trial" ? "trial" : "active" }, `${biz.name} is active again`, "pause");
      return;
    }
    const ok = await confirm({
      title: `Pause ${biz.name}?`,
      body: "Billing stops at once for everyone in this business. Their data stays and reports can still be read.",
      confirmLabel: "Pause business",
      danger: true,
    });
    if (ok) await update({ status: "suspended" }, `${biz.name} paused`, "pause");
  }

  const health = healthOf(biz);
  const detailsChanged = name.trim() !== biz.name || type !== biz.business_type || maxStaff !== biz.max_staff || country !== (biz.country ?? "IN");
  const planChanged =
    (biz.status !== "suspended" && plan !== biz.status) ||
    until !== (biz.valid_until ? new Date(biz.valid_until).toLocaleDateString("en-CA") : "");

  return (
    <div className="flex flex-col gap-5">
      <Link href="/admin/businesses" className="self-start inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft size={16} aria-hidden /> Businesses
      </Link>

      {/* Header */}
      <Card className="overflow-hidden">
        <div className="h-20" style={{ background: `linear-gradient(120deg, ${biz.brand_color}, ${biz.brand_color}99)` }} aria-hidden />
        <div className="px-5 pb-5 -mt-8 flex flex-wrap items-end gap-4">
          <div className="ring-4 ring-white rounded-2xl">
            <BizAvatar b={biz} size="lg" />
          </div>
          <div className="flex-1 min-w-[200px]">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-bold text-slate-900">{biz.name}</h1>
              <HealthPill b={biz} />
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-500 mt-1">
              <span className="inline-flex items-center gap-1.5"><TypeIcon type={biz.business_type} size={14} /> {TYPE_LABEL[biz.business_type]}</span>
              {biz.phone && <span className="inline-flex items-center gap-1.5"><Phone size={14} aria-hidden /> {biz.phone}</span>}
              {biz.address && <span className="inline-flex items-center gap-1.5 truncate max-w-xs"><MapPin size={14} aria-hidden /> {biz.address}</span>}
              <span className="inline-flex items-center gap-1.5"><CalendarClock size={14} aria-hidden /> Joined {new Date(biz.created_at).toLocaleDateString("en-IN")}</span>
            </div>
          </div>
          <button
            onClick={pauseOrResume}
            disabled={busy === "pause"}
            className={
              biz.status === "suspended"
                ? btnPrimary
                : "inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-xl ring-1 ring-rose-200 bg-rose-50 text-rose-700 font-semibold hover:bg-rose-100 disabled:opacity-60"
            }
          >
            {biz.status === "suspended" ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}
            {biz.status === "suspended" ? "Activate" : "Pause"}
          </button>
        </div>
      </Card>

      <div role="tablist" aria-label="Business sections" className="flex gap-1.5 overflow-x-auto">
        {(
          [
            ["summary", "Summary"],
            ["people", "People and rights"],
            ["activity", "Activity"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`h-10 px-4 rounded-full text-sm font-bold whitespace-nowrap ${tab === k ? "bg-[#161616] text-white" : "bg-white hover:bg-[#f7f7f5]"}`}
          >
            {l}
          </button>
        ))}
      </div>

      {tab === "people" && <PeoplePanel biz={biz} />}
      {tab === "activity" && <ActivityPanel rid={biz.id} />}
      {tab === "summary" && (<>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={IndianRupee} tone="emerald" label="Sales today" value={cash(biz.sales_today, biz.country)} sub={`${biz.bills_today} bills`} />
        <StatCard icon={TrendingUp} label="Last 30 days" value={cash(biz.sales_30d, biz.country)} sub={`${biz.bills_total} bills in total`} />
        <StatCard icon={Users} tone="sky" label="Staff logins" value={`${biz.staff_count} / ${biz.max_staff}`} sub="Owner not counted" />
        <StatCard icon={Receipt} tone="amber" label="Last bill" value={relTime(biz.last_bill_at)} sub={`${biz.item_count} items listed`} />
      </div>

      <div className="grid lg:grid-cols-5 gap-4">
        <div className="lg:col-span-3 flex flex-col gap-4">
          {/* Plan */}
          <Card>
            <CardTitle icon={BadgeCheck}>Plan</CardTitle>
            <div className="px-5 pb-5 flex flex-col gap-4">
              <PlanBar b={biz} />
              {health === "paused" && <p className="text-sm rounded-xl bg-slate-100 px-3 py-2 text-slate-700">This business is paused. Use Activate above to let them bill again.</p>}
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["active", "Paid"],
                    ["trial", "Free trial"],
                  ] as const
                ).map(([k, l]) => (
                  <button
                    key={k}
                    onClick={() => setPlan(k)}
                    className={`min-h-11 rounded-xl text-sm font-semibold ring-1 ${plan === k ? "bg-[#fff1e6] ring-2 ring-[#f97316] text-[#c2410c]" : "bg-white ring-slate-200 text-slate-600"}`}
                  >
                    {l}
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
                    ["+1 month", { months: 1 }],
                    ["+3 months", { months: 3 }],
                    ["+6 months", { months: 6 }],
                    ["+1 year", { months: 12 }],
                  ] as const
                ).map(([l, p]) => (
                  <button key={l} onClick={() => { setUntil(dateIn(p, biz.valid_until)); setPlan("active"); }} className={btnGhost}>
                    {l}
                  </button>
                ))}
                <button onClick={() => setUntil("")} className={btnGhost}>No end date</button>
              </div>
              <p className="text-xs text-slate-500">+ buttons add time after the current end date (or from today if it has passed) and switch to Paid.</p>
              {planChanged && (
                <button onClick={savePlan} disabled={busy === "plan"} className={btnPrimary + " self-start"}>
                  {busy === "plan" ? "Saving…" : "Save plan"}
                </button>
              )}
            </div>
          </Card>

          {biz.business_type === "clinic" && <ClinicCard id={biz.id} />}

          {/* Features */}
          <Card>
            <CardTitle icon={SlidersHorizontal}>Features</CardTitle>
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {(tf.loaded
                ? tf.forType(biz.business_type).filter((c) => FEATURES.some((x) => x.key === c.key)).map((c) => ({ key: c.key as (typeof FEATURES)[number]["key"], label: c.label, hint: c.hint, state: tf.stateOf(biz.business_type, c.key) }))
                : []
              ).map((f) => {
                const I = featureIcon(f.key);
                return (
                  <li key={f.key} className="flex items-center gap-3 px-5 py-3">
                    <span className={`size-9 rounded-xl grid place-items-center ${biz.allowed_modules[f.key] ? "bg-[#fff1e6] text-[#c2410c]" : "bg-slate-100 text-slate-400"}`}>
                      <I size={18} aria-hidden />
                    </span>
                    <span className="flex-1">
                      <span className="block text-sm font-semibold text-slate-900">
                        {f.label}
                        <span className="ml-2 text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-sand">{STATE_LABEL[f.state]}</span>
                      </span>
                      <span className="block text-xs text-slate-500">{f.hint}</span>
                    </span>
                    <Switch
                      on={biz.allowed_modules[f.key] === true}
                      disabled={busy === "features"}
                      label={f.label}
                      onChange={() => {
                        const next = toggleFeature(biz.allowed_modules, f.key);
                        update({ allowed_modules: next }, `${f.label} ${next[f.key] ? "turned on" : "turned off"} for ${biz.name}`, "features");
                      }}
                    />
                  </li>
                );
              })}
            </ul>
            <p className="px-5 py-3 text-xs text-slate-500 border-t border-slate-100">
              Changes apply at once. A feature you turn on is switched on in their app; one you turn off disappears for them.
            </p>
          </Card>

          <AddonsCard
            biz={biz}
            busy={busy === "addons"}
            onToggle={(on) => update({ allowed_modules: { ...biz.allowed_modules, own_login: on } }, `Own login page ${on ? "turned on" : "turned off"} for ${biz.name}`, "addons")}
          />
        </div>

        <div className="lg:col-span-2 flex flex-col gap-4">
          {/* Owner */}
          <Card>
            <CardTitle icon={UserRound}>Owner</CardTitle>
            <div className="px-5 pb-5 flex flex-col gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">{biz.owner_email ?? "No owner yet"}</div>
                <div className={`text-xs ${!biz.owner_email ? "text-rose-700" : biz.owner_pending ? "text-amber-700" : "text-emerald-700"}`}>
                  {!biz.owner_email ? "Add the owner in People and rights" : biz.owner_pending ? "Invite sent, not signed up yet" : "Has a login"}
                </div>
              </div>
              <button onClick={() => setTab("people")} className={btnGhost + " bg-sand"}>
                <Users size={15} aria-hidden /> People and rights
              </button>
            </div>
          </Card>

          {/* Details */}
          <Card>
            <CardTitle icon={Store}>Details</CardTitle>
            <div className="px-5 pb-5 flex flex-col gap-4">
              <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
                Name
                <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
              </label>
              <div className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
                Type
                <div className="grid grid-cols-3 gap-2">
                  {(["restaurant", "retail", "salon", "lodge", "clinic"] as BusinessType[]).map((t) => (
                    <button
                      key={t}
                      onClick={() => setType(t)}
                      className={`flex flex-col items-center gap-1 rounded-xl py-2.5 text-xs font-semibold ring-1 ${
                        type === t ? "bg-[#fff1e6] ring-2 ring-[#f97316] text-[#c2410c]" : "bg-white ring-slate-200 text-slate-600"
                      }`}
                    >
                      <TypeIcon type={t} size={18} />
                      {TYPE_LABEL[t]}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
                Country
                <div className="grid grid-cols-2 gap-2">
                  {(["IN", "AE"] as const).map((c) => (
                    <button
                      key={c}
                      onClick={() => setCountryPick(c)}
                      className={`flex flex-col items-center gap-0.5 rounded-xl py-2.5 text-xs font-semibold ring-1 ${
                        country === c ? "bg-[#fff1e6] ring-2 ring-[#f97316] text-[#c2410c]" : "bg-white ring-slate-200 text-slate-600"
                      }`}
                    >
                      <span className="text-base">{c === "IN" ? "🇮🇳" : "🇦🇪"}</span>
                      {c === "IN" ? "India · ₹ · GST" : "UAE · AED · VAT"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
                Staff logins allowed
                <div className="flex items-center gap-2">
                  <button aria-label="Fewer" onClick={() => setMaxStaff(Math.max(0, maxStaff - 1))} className="size-11 grid place-items-center rounded-xl ring-1 ring-[#e4e4df] bg-white">
                    <Minus size={16} />
                  </button>
                  <input
                    inputMode="numeric"
                    aria-label="Staff logins allowed"
                    value={maxStaff}
                    onChange={(e) => setMaxStaff(Math.min(500, Number(e.target.value.replace(/\D/g, "")) || 0))}
                    className={inputCls + " text-center font-semibold max-w-24"}
                  />
                  <button aria-label="More" onClick={() => setMaxStaff(Math.min(500, maxStaff + 1))} className="size-11 grid place-items-center rounded-xl ring-1 ring-[#e4e4df] bg-white">
                    <Plus size={16} />
                  </button>
                  <span className="text-xs text-slate-500">{biz.staff_count} in use</span>
                </div>
              </div>
              {detailsChanged && (
                <button onClick={saveDetails} disabled={busy === "details"} className={btnPrimary + " self-start"}>
                  {busy === "details" ? "Saving…" : "Save details"}
                </button>
              )}
            </div>
          </Card>

          <Card className="p-4 flex items-center gap-3">
            <Package size={18} className="text-slate-400" aria-hidden />
            <span className="text-sm text-slate-600 flex-1">Brand colour</span>
            <span className="size-6 rounded-md ring-1 ring-[#e4e4df]" style={{ background: biz.brand_color }} aria-hidden />
            <span className="text-xs font-mono text-slate-500">{biz.brand_color}</span>
          </Card>
        </div>
      </div>
      </>)}
    </div>
  );
}
