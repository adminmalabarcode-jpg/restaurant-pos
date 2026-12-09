"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { useAdmin } from "@/components/admin/AdminContext";
import { Card, PageHeader, TypeIcon, btnPrimary, inputCls } from "@/components/admin/ui";
import { TYPE_LABEL } from "@/lib/admin";
import { BUSINESS_TYPES_ORDER, STATE_LABEL, useTypeFeatures, type FeatureDef, type FeatureState } from "@/lib/features";

const LOOK: Record<FeatureState, string> = {
  on: "bg-[#f97316] text-[#161616]",
  opt: "bg-white text-[#161616] ring-2 ring-inset ring-[#161616]",
  no: "bg-[#ececE7] text-[#9a9a94]",
};

export default function FeaturesPage() {
  const supabase = supabaseBrowser();
  const { may } = useAdmin();
  const { catalog, stateOf, loaded, reload } = useTypeFeatures();
  const [usage, setUsage] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<FeatureDef | null>(null);
  const canEdit = may("roles");

  useEffect(() => {
    supabase.rpc("admin_feature_usage").then(({ data }: { data: unknown }) => {
      const u: Record<string, number> = {};
      ((data ?? []) as { business_type: string; key: string; businesses: number }[]).forEach((r) => (u[`${r.business_type}:${r.key}`] = Number(r.businesses)));
      setUsage(u);
    });
  }, [supabase, loaded]);

  const groups = Array.from(new Set(catalog.map((f) => f.grp)));

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Features per business type"
        subtitle="Which features each kind of business has. A business only sees its own type's features; switch a feature to — and it disappears for that type."
      />
      <div className="flex flex-wrap gap-2 text-xs font-semibold">
        {(["on", "opt", "no"] as FeatureState[]).map((s) => (
          <span key={s} className="inline-flex items-center gap-2 bg-white rounded-full px-3 py-2">
            <span className={`w-16 h-6 rounded-full grid place-items-center text-[10px] font-extrabold ${LOOK[s]}`}>{STATE_LABEL[s]}</span>
            {s === "on" ? "Included and switched on for new businesses" : s === "opt" ? "Owner can switch it on in Settings" : "Not for this type: hidden"}
          </span>
        ))}
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full text-sm border-separate border-spacing-0 min-w-[760px]">
          <thead>
            <tr>
              <th className="text-left font-bold px-5 py-4 sticky left-0 bg-white z-10 min-w-[240px]">Feature</th>
              {BUSINESS_TYPES_ORDER.map((t) => (
                <th key={t} className="px-2 py-4 text-center font-bold min-w-[104px]">
                  <span className="inline-flex flex-col items-center gap-1"><TypeIcon type={t} size={16} />{TYPE_LABEL[t]}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!loaded ? (
              <tr><td className="px-5 py-6 text-muted" colSpan={6}>Loading…</td></tr>
            ) : (
              groups.map((g) => [
                <tr key={`g-${g}`}><td colSpan={6} className="px-5 pt-4 pb-1 text-[11px] font-extrabold uppercase tracking-wider text-[#c2410c] border-t border-[#f0f0ec]">{g}</td></tr>,
                ...catalog.filter((f) => f.grp === g).map((f) => (
                  <tr key={f.key}>
                    <td className="px-5 py-2.5 sticky left-0 bg-white z-10">
                      <button disabled={!canEdit} onClick={() => setEditing(f)} className="text-left disabled:cursor-default">
                        <span className="block font-semibold hover:underline">{f.label}</span>
                        <span className="block text-xs text-muted">{f.hint}</span>
                      </button>
                    </td>
                    {BUSINESS_TYPES_ORDER.map((t) => {
                      const s = stateOf(t, f.key);
                      const n = usage[`${t}:${f.key}`] ?? 0;
                      return (
                        <td key={t} className="text-center py-2">
                          <button disabled={!canEdit} onClick={() => setEditing(f)} aria-label={`${TYPE_LABEL[t]}: ${f.label} ${STATE_LABEL[s]}`}
                            className={`w-[76px] h-8 rounded-full text-[11px] font-extrabold ${LOOK[s]}`}>
                            {STATE_LABEL[s]}
                          </button>
                          {s !== "no" && <div className="text-[10px] text-muted mt-0.5">{n} using</div>}
                        </td>
                      );
                    })}
                  </tr>
                )),
              ])
            )}
          </tbody>
        </table>
      </Card>
      <p className="text-xs text-muted">
        The new business form, each business page, the owner&apos;s Settings, menus and alerts all follow this table. A brand-new kind of feature still needs to be added in the software first.
      </p>
      {editing && (
        <EditFeature
          f={editing}
          stateOf={stateOf}
          usage={usage}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function EditFeature({ f, stateOf, usage, onClose, onDone }: { f: FeatureDef; stateOf: (t: string, k: string) => FeatureState; usage: Record<string, number>; onClose: () => void; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const { toast, confirm } = useNotify();
  const [label, setLabel] = useState(f.label);
  const [hint, setHint] = useState(f.hint);
  const [states, setStates] = useState<Record<string, FeatureState>>(() => Object.fromEntries(BUSINESS_TYPES_ORDER.map((t) => [t, stateOf(t, f.key)])));
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!label.trim()) return toast("Enter a name.", "error");
    const off = BUSINESS_TYPES_ORDER.filter((t) => states[t] === "no" && stateOf(t, f.key) !== "no" && (usage[`${t}:${f.key}`] ?? 0) > 0);
    if (off.length) {
      const n = off.reduce((a, t) => a + (usage[`${t}:${f.key}`] ?? 0), 0);
      const ok = await confirm({
        title: `Turn off ${f.label} for ${n} ${n === 1 ? "business" : "businesses"}?`,
        body: `${off.map((t) => TYPE_LABEL[t]).join(", ")} will no longer have it. Their old bills and data stay.`,
        confirmLabel: "Save and turn off",
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(true);
    const { data, error } = await supabase.rpc("admin_save_feature", { p_key: f.key, p_label: label.trim(), p_hint: hint.trim(), p_states: states });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(`${label.trim()} saved${Number(data) > 0 ? ` · turned off for ${data}` : ""}`);
    onDone();
  }

  return (
    <Sheet title={`Edit feature · ${f.label}`} onClose={onClose}>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Name owners see
        <input value={label} onChange={(e) => setLabel(e.target.value)} className={inputCls} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Short description
        <input value={hint} onChange={(e) => setHint(e.target.value)} className={inputCls} />
      </label>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">For each type</span>
        {BUSINESS_TYPES_ORDER.map((t) => (
          <div key={t} className="flex items-center gap-2">
            <span className="flex-1 text-sm flex items-center gap-2"><TypeIcon type={t} size={15} /> {TYPE_LABEL[t]}</span>
            <div className="flex gap-1 bg-sand rounded-full p-1" role="group" aria-label={TYPE_LABEL[t]}>
              {(["on", "opt", "no"] as FeatureState[]).map((s) => (
                <button key={s} aria-pressed={states[t] === s} onClick={() => setStates({ ...states, [t]: s })}
                  className={`h-8 px-3 rounded-full text-[11px] font-extrabold ${states[t] === s ? LOOK[s] : "text-muted"}`}>
                  {STATE_LABEL[s]}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted">ON and OPTION only change what new businesses start with and what owners may switch on. Setting “—” turns the feature off for every business of that type.</p>
      <button disabled={busy} onClick={save} className={btnPrimary + " min-h-12"}>{busy ? "Saving…" : "Save"}</button>
    </Sheet>
  );
}

