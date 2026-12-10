"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Plus, Trash2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { useAdmin } from "@/components/admin/AdminContext";
import { useNotify } from "@/components/Notify";
import { Card, Switch, TypeIcon, btnAccent, btnGhost, btnPrimary, btnSoft, featureIcon, inputCls } from "@/components/admin/ui";
import { ClinicFields } from "@/components/admin/ClinicFields";
import { CredentialCard, PersonFields, addPerson, checkPerson, emptyPerson, useRoleTemplates, type NewPerson } from "@/components/admin/PeoplePanel";
import { DEFAULT_FEATURES, FEATURES, TYPE_LABEL, dateIn, endOfDay, toggleFeature } from "@/lib/admin";
import { DEFAULT_CLINIC } from "@/lib/clinic";
import { STATE_LABEL, useTypeFeatures } from "@/lib/features";
import type { AllowedModules, BusinessType, ClinicSettings } from "@/lib/types";

const STEPS = ["Type", "Business", "Plan", "Owner", "Staff"] as const;
const TYPES: BusinessType[] = ["restaurant", "retail", "salon", "lodge", "clinic"];
const TYPE_HINT: Record<BusinessType, string> = {
  restaurant: "Tables, KOT, kitchen, delivery",
  retail: "Products, barcode, stock, purchases",
  salon: "Services, bookings, stylists",
  lodge: "Rooms, check-in, channel manager",
  clinic: "Patients, consults, prescriptions",
};

interface Made {
  id: string;
  creds: { login: string; password?: string; who: string }[];
  failed: string[];
}

export default function NewBusiness() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const { toast } = useNotify();
  const { reload, may, role } = useAdmin();
  const [step, setStep] = useState(0);
  const [type, setType] = useState<BusinessType>("restaurant");
  const [country, setCountry] = useState<"IN" | "AE">("IN");
  const [name, setName] = useState("");
  const [clinic, setClinic] = useState<ClinicSettings>(DEFAULT_CLINIC);
  const [plan, setPlan] = useState<"trial" | "active">(role === "sales" ? "trial" : "active");
  const [until, setUntil] = useState(dateIn(role === "sales" ? { days: 14 } : { months: 1 }));
  const [allowed, setAllowed] = useState<AllowedModules>(DEFAULT_FEATURES.restaurant);
  const [maxStaff, setMaxStaff] = useState(5);
  const [sample, setSample] = useState(true);
  const [owner, setOwner] = useState<NewPerson>(() => emptyPerson("owner"));
  const [staff, setStaff] = useState<NewPerson[]>([]);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Made | null>(null);
  const [showCred, setShowCred] = useState<number | null>(null);
  const { templates } = useRoleTemplates(type);
  const tf = useTypeFeatures();
  // Start each type from its feature table: ON and OPTION allowed, "—" not offered.
  useEffect(() => {
    if (!tf.loaded) return;
    setAllowed((a) => {
      const next = { ...a };
      for (const f of FEATURES) next[f.key] = tf.stateOf(type, f.key) !== "no";
      return next;
    });
  }, [tf.loaded, tf.stateOf, type]);
  const shownFeatures = tf.loaded
    ? tf.forType(type).filter((c) => FEATURES.some((x) => x.key === c.key)).map((c) => ({ key: c.key as keyof AllowedModules, label: c.label, hint: c.hint, state: tf.stateOf(type, c.key) }))
    : [];

  useEffect(() => {
    if (role === "sales") setPlan("trial");
  }, [role]);

  if (!may("create")) {
    return (
      <Card className="p-6">
        <p className="text-muted">Your admin role cannot create businesses. Ask an owner of the Control Center.</p>
      </Card>
    );
  }

  function pickType(t: BusinessType) {
    setType(t);
    setAllowed(DEFAULT_FEATURES[t]);
    setStaff([]);
  }

  function check(s: number): string | null {
    if (s === 1) {
      if (!name.trim()) return "Enter the business name.";
      if (type === "clinic" && clinic.categories.length === 0) return "Pick at least one clinic category.";
    }
    if (s === 2 && (maxStaff < 0 || maxStaff > 500)) return "Staff logins must be 0 to 500.";
    if (s === 3) return checkPerson(owner);
    if (s === 4) {
      if (staff.length > maxStaff) return `The plan allows ${maxStaff} staff logins. Remove some or raise the limit in Plan.`;
      for (const p of staff) {
        const bad = checkPerson(p);
        if (bad) return `${p.name || p.login || "A staff member"}: ${bad}`;
      }
      const logins = [owner, ...staff].map((p) => p.login.trim().toLowerCase().replace(/\s/g, ""));
      if (new Set(logins).size !== logins.length) return "The same mobile or email is used twice.";
    }
    return null;
  }

  function next() {
    const bad = check(step);
    if (bad) return toast(bad, "error");
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  }

  async function create() {
    for (let s = 1; s < STEPS.length; s++) {
      const bad = check(s);
      if (bad) {
        setStep(s);
        return toast(bad, "error");
      }
    }
    setBusy(true);
    const { data, error } = await supabase.rpc("admin_create_business", {
      p_name: name.trim(),
      p_business_type: type,
      p_owner_email: "",
      p_status: plan,
      p_valid_until: endOfDay(until),
      p_allowed: allowed,
      p_max_staff: maxStaff,
      p_with_sample: sample,
    });
    if (error) {
      setBusy(false);
      return toast(errorText(error), "error");
    }
    const id = data as string;
    if (type === "clinic") {
      const { error: e } = await supabase.rpc("admin_set_clinic", { p_id: id, p_clinic: clinic });
      if (e) toast(errorText(e), "error");
    }
    if (country === "AE") {
      const { error: e } = await supabase.rpc("admin_set_country", { p_id: id, p_country: "AE" });
      if (e) toast(errorText(e), "error");
    }
    const result: Made = { id, creds: [], failed: [] };
    for (const p of [owner, ...staff]) {
      const who = p.name.trim() || p.login.trim();
      const { data: r, error: e } = await addPerson(id, p);
      if (e) {
        result.failed.push(`${who}: ${errorText(e)}`);
        continue;
      }
      const res = r as { kind: string; login: string; new_login?: boolean };
      result.creds.push({ who, login: res.login, password: res.kind === "member" && res.new_login ? p.password : undefined });
    }
    setBusy(false);
    await reload();
    setMade(result);
  }

  if (made) {
    const c = showCred === null ? null : made.creds[showCred];
    return (
      <div className="flex flex-col gap-5 max-w-2xl mx-auto">
        <Card className="p-6 flex flex-col gap-4">
          <span className="size-12 rounded-full bg-[#f97316] text-[#161616] grid place-items-center" aria-hidden>
            <Check size={24} />
          </span>
          <div>
            <h1 className="font-display">{name.trim()} is ready</h1>
            <p className="text-sm text-muted mt-1">Send each person their login. Temporary passwords are shown only on this screen.</p>
          </div>
          <ul className="flex flex-col gap-2">
            {made.creds.map((x, i) => (
              <li key={x.login} className="flex items-center gap-3 bg-sand rounded-2xl px-4 py-3">
                <div className="flex-1 min-w-0">
                  <div className="font-semibold truncate">{x.who}</div>
                  <div className="text-xs text-muted truncate">{x.login} · {x.password ? "temporary password" : "invite / existing login"}</div>
                </div>
                <button onClick={() => setShowCred(i)} className={btnAccent}>Send login</button>
              </li>
            ))}
          </ul>
          {made.failed.length > 0 && (
            <div role="alert" className="rounded-2xl bg-rose-50 text-rose-800 p-4 text-sm">
              <strong>Not added:</strong>
              <ul className="list-disc pl-5 mt-1">{made.failed.map((f) => <li key={f}>{f}</li>)}</ul>
              Add them again from People and rights.
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button onClick={() => router.push(`/admin/businesses/${made.id}#people`)} className={btnPrimary}>Open the business</button>
            <button onClick={() => window.location.reload()} className={btnSoft}>Create another</button>
          </div>
        </Card>
        {c && <CredentialCard biz={{ name: name.trim() }} login={c.login} password={c.password} onClose={() => setShowCred(null)} />}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 max-w-3xl mx-auto">
      <Link href="/admin/businesses" className="self-start inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft size={16} aria-hidden /> Businesses
      </Link>
      <div>
        <h1 className="font-display">New business</h1>
        <p className="text-sm text-muted mt-1">Five short steps. Nothing is saved until you tap Create.</p>
      </div>

      <ol className="grid grid-cols-5 gap-1.5" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button
              onClick={() => (i < step || !check(step) ? setStep(i) : toast(check(step)!, "error"))}
              aria-current={i === step ? "step" : undefined}
              className="w-full flex flex-col gap-1.5 text-left"
            >
              <span className={`h-1.5 rounded-full ${i <= step ? "bg-[#f97316]" : "bg-[#e4e4df]"}`} />
              <span className={`text-xs font-bold ${i === step ? "text-ink" : "text-muted"}`}>
                {i + 1}. {s}
              </span>
            </button>
          </li>
        ))}
      </ol>

      <Card className="p-5 md:p-6 flex flex-col gap-5">
        {step === 0 && (
          <>
            <h2 className="text-lg font-bold">What kind of business?</h2>
            <div className="grid sm:grid-cols-2 gap-2">
              {TYPES.map((t) => (
                <button key={t} aria-pressed={type === t} onClick={() => pickType(t)} className={`flex items-center gap-3 text-left rounded-2xl p-4 ${type === t ? "bg-[#fff1e6] ring-2 ring-[#f97316]" : "bg-sand"}`}>
                  <span className="size-11 rounded-full bg-white grid place-items-center shrink-0">
                    <TypeIcon type={t} size={20} />
                  </span>
                  <span>
                    <span className="block font-bold">{TYPE_LABEL[t]}</span>
                    <span className="block text-xs text-muted">{TYPE_HINT[t]}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-bold">Country</h3>
              <div className="grid grid-cols-2 gap-2">
                {(["IN", "AE"] as const).map((c) => (
                  <button key={c} aria-pressed={country === c} onClick={() => setCountry(c)} className={`rounded-2xl p-3 text-sm font-bold ${country === c ? "bg-[#fff1e6] ring-2 ring-[#f97316]" : "bg-sand"}`}>
                    {c === "IN" ? "🇮🇳 India · ₹ · GST" : "🇦🇪 UAE · AED · VAT"}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <h2 className="text-lg font-bold">About the {TYPE_LABEL[type].toLowerCase()}</h2>
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              Business name
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g. Kerala Hardware" autoFocus />
            </label>
            {type === "clinic" && <ClinicFields value={clinic} onChange={setClinic} />}
            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} className="size-5 accent-[#f97316]" />
              Add sample items so they can try it straight away
            </label>
          </>
        )}

        {step === 2 && (
          <>
            <h2 className="text-lg font-bold">Plan and features</h2>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["active", "Paid", "Works until the date below"],
                  ["trial", "Free trial", "Shows a trial countdown"],
                ] as const
              ).map(([k, l, h]) => (
                <button
                  key={k}
                  disabled={role === "sales" && k === "active"}
                  aria-pressed={plan === k}
                  onClick={() => {
                    setPlan(k);
                    setUntil(k === "trial" ? dateIn({ days: 14 }) : dateIn({ months: 1 }));
                  }}
                  className={`text-left rounded-2xl p-3 disabled:opacity-40 ${plan === k ? "bg-[#fff1e6] ring-2 ring-[#f97316]" : "bg-sand"}`}
                >
                  <div className="font-bold text-sm">{l}</div>
                  <div className="text-xs text-muted">{role === "sales" && k === "active" ? "Owners only" : h}</div>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1.5 text-sm font-semibold">
                Valid until
                <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className={inputCls + " w-auto"} />
              </label>
              {(
                [
                  ["14 days", { days: 14 }],
                  ["1 month", { months: 1 }],
                  ["3 months", { months: 3 }],
                  ["1 year", { months: 12 }],
                ] as const
              ).map(([l, p]) => (
                <button key={l} onClick={() => setUntil(dateIn(p))} className={btnSoft}>
                  {l}
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              Staff logins (owner not counted)
              <input inputMode="numeric" value={maxStaff} onChange={(e) => setMaxStaff(Math.min(500, Number(e.target.value.replace(/\D/g, "")) || 0))} className={inputCls + " max-w-32"} />
            </label>
            <ul className="bg-sand rounded-2xl divide-y divide-white">
              {shownFeatures.map((f) => {
                const I = featureIcon(f.key);
                return (
                  <li key={f.key} className="flex items-center gap-3 px-3.5 py-2.5">
                    <span className="size-8 rounded-full bg-white grid place-items-center shrink-0">
                      <I size={15} aria-hidden />
                    </span>
                    <span className="flex-1">
                      <span className="block text-sm font-semibold">
                        {f.label}
                        <span className={`ml-2 text-[10px] font-extrabold px-1.5 py-0.5 rounded-full ${f.state === "on" ? "bg-[#f97316] text-[#161616]" : "ring-1 ring-[#161616]"}`}>{STATE_LABEL[f.state]}</span>
                      </span>
                      <span className="block text-xs text-muted">{f.hint}</span>
                    </span>
                    <Switch on={allowed[f.key] === true} onChange={() => setAllowed(toggleFeature(allowed, f.key))} label={f.label} />
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-muted">Switched off here = not in this plan. ON features start switched on; OPTION ones the owner can switch on in Settings. Change the defaults in Features.</p>
          </>
        )}

        {step === 3 && (
          <>
            <div>
              <h2 className="text-lg font-bold">Owner</h2>
              <p className="text-sm text-muted">The owner can do everything and add their own staff later.</p>
            </div>
            <PersonFields type={type} templates={[]} value={owner} onChange={(v) => setOwner({ ...v, roleKey: "owner" })} allowOwner />
          </>
        )}

        {step === 4 && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex-1">
                <h2 className="text-lg font-bold">Staff (optional)</h2>
                <p className="text-sm text-muted">
                  {staff.length} of {maxStaff} staff logins. You or the owner can add more later.
                </p>
              </div>
              <button disabled={staff.length >= maxStaff || templates.length === 0} onClick={() => setStaff([...staff, emptyPerson(templates[0]?.key ?? "")])} className={btnSoft}>
                <Plus size={16} aria-hidden /> Add staff
              </button>
            </div>
            {staff.map((p, i) => (
              <div key={i} className="rounded-2xl ring-1 ring-[#ececE7] p-4 flex flex-col gap-3">
                <div className="flex items-center">
                  <strong className="flex-1">Staff {i + 1}</strong>
                  <button onClick={() => setStaff(staff.filter((_, j) => j !== i))} aria-label={`Remove staff ${i + 1}`} className="size-10 grid place-items-center rounded-full bg-sand">
                    <Trash2 size={16} />
                  </button>
                </div>
                <PersonFields type={type} templates={templates} value={p} onChange={(v) => setStaff(staff.map((x, j) => (j === i ? v : x)))} allowOwner={false} />
              </div>
            ))}
          </>
        )}
      </Card>

      <div className="flex gap-2 sticky bottom-3">
        {step > 0 && (
          <button onClick={() => setStep(step - 1)} className={btnGhost + " min-h-12 flex-1 sm:flex-none"}>
            Back
          </button>
        )}
        <div className="flex-1 hidden sm:block" />
        {step < STEPS.length - 1 ? (
          <button onClick={next} className={btnPrimary + " min-h-12 flex-1 sm:flex-none"}>
            Next: {STEPS[step + 1]}
          </button>
        ) : (
          <button disabled={busy} onClick={create} className={btnAccent + " min-h-12 flex-1 sm:flex-none"}>
            {busy ? "Creating…" : `Create ${name.trim() || "business"}`}
          </button>
        )}
      </div>
    </div>
  );
}
