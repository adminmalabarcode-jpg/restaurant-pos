"use client";

import { useEffect, useState } from "react";
import { Check, Stethoscope } from "lucide-react";
import { Card, CardTitle, Switch, btnPrimary } from "@/components/admin/ui";
import { CLINIC_ADDONS, CLINIC_CATEGORIES, clinicOf, clinicSummary } from "@/lib/clinic";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { useNotify } from "@/components/Notify";
import type { ClinicSettings } from "@/lib/types";

/** Super admin: a clinic's categories (one or many) and its add-ons. */
export function ClinicFields({ value, onChange }: { value: ClinicSettings; onChange: (v: ClinicSettings) => void }) {
  const toggleCat = (k: string) => {
    const on = value.categories.includes(k);
    onChange({ ...value, categories: on ? value.categories.filter((c) => c !== k) : [...value.categories, k] });
  };
  const picked = CLINIC_CATEGORIES.filter((c) => value.categories.includes(c.key));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-medium text-slate-700">Category</span>
          <span className="text-xs font-semibold text-indigo-700">{clinicSummary(value.categories)}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {CLINIC_CATEGORIES.map((c) => {
            const on = value.categories.includes(c.key);
            return (
              <button
                type="button"
                key={c.key}
                aria-pressed={on}
                onClick={() => toggleCat(c.key)}
                className={`text-left rounded-2xl p-3 ring-1 flex gap-2.5 items-start ${on ? "bg-indigo-50 ring-2 ring-indigo-500" : "bg-white ring-slate-200"}`}
              >
                <span className={`size-8 shrink-0 rounded-lg grid place-items-center text-[11px] font-extrabold ${on ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"}`}>
                  {on ? <Check size={15} aria-hidden /> : c.code}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900">{c.label}</span>
                  <span className="block text-xs text-slate-500">{c.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
        {picked.length > 0 && (
          <p className="text-xs text-slate-500">
            Adds: {picked.flatMap((c) => c.tools).join(", ")}. Pick more than one for a multi-specialty hospital.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-slate-700">Clinic add-ons</span>
        <ul className="bg-white rounded-2xl ring-1 ring-slate-200 divide-y divide-slate-100">
          {CLINIC_ADDONS.map((a) => (
            <li key={a.key} className="flex items-center gap-3 px-3 py-2.5">
              <span className="flex-1">
                <span className="block text-sm font-medium">{a.label}</span>
                <span className="block text-xs text-slate-500">{a.hint}</span>
              </span>
              <Switch on={Boolean(value.addons[a.key])} onChange={() => onChange({ ...value, addons: { ...value.addons, [a.key]: !value.addons[a.key] } })} label={a.label} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Super admin business page: load, change and save a clinic's categories and add-ons. */
export function ClinicCard({ id }: { id: string }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [value, setValue] = useState<ClinicSettings | null>(null);
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    supabase.rpc("admin_get_clinic", { p_id: id }).then(({ data, error }) => {
      if (!alive) return;
      if (error) toast(errorText(error), "error");
      const v = clinicOf({ clinic: (data ?? undefined) as ClinicSettings | undefined });
      setValue(v);
      setSaved(JSON.stringify(v));
    });
    return () => {
      alive = false;
    };
  }, [supabase, id, toast]);

  async function save() {
    if (!value) return;
    if (value.categories.length === 0) return toast("Pick at least one category.", "error");
    setBusy(true);
    const { error } = await supabase.rpc("admin_set_clinic", { p_id: id, p_clinic: value });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    setSaved(JSON.stringify(value));
    toast("Clinic setup saved");
  }

  return (
    <Card>
      <CardTitle icon={Stethoscope}>Clinic</CardTitle>
      <div className="px-5 pb-5 flex flex-col gap-4">
        {value ? <ClinicFields value={value} onChange={setValue} /> : <p className="text-sm text-slate-500">Loading…</p>}
        <button onClick={save} disabled={busy || !value || JSON.stringify(value) === saved} className={btnPrimary + " self-start"}>
          {busy ? "Saving…" : "Save clinic setup"}
        </button>
      </div>
    </Card>
  );
}
