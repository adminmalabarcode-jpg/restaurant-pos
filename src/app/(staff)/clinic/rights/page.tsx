"use client";

import { Fragment, useMemo, useState } from "react";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { ACCESS, CLINIC_ROLES, NEXT_ACCESS, clinicOf, clinicSummary, defaultRights, type Access, type RightRow } from "@/lib/clinic";
import { Page, PageHead, SampleNote, btnLine, btnMain, card } from "@/components/clinic/ui";

export default function RightsPage() {
  const { settings } = useStaff();
  const { toast } = useNotify();
  const cats = clinicOf(settings).categories;
  const defaults = useMemo(() => defaultRights(cats), [cats]);
  const [rows, setRows] = useState<RightRow[]>(defaults);

  function cycle(r: number, c: number) {
    setRows((all) =>
      all.map((row, i) => {
        if (i !== r) return row;
        const a = row.access.split("") as Access[];
        a[c] = NEXT_ACCESS[a[c]];
        return { ...row, access: a.join("") };
      }),
    );
  }

  return (
    <Page wide>
      <PageHead eyebrow={clinicSummary(cats)} title="Who can do what" sub="Defaults come from your clinic's categories. Tap any cell to change it.">
        <button onClick={() => setRows(defaults)} className={btnLine}>Reset to defaults</button>
        <button onClick={() => toast("Rights saved")} className={btnMain}>Save rights</button>
      </PageHead>
      <SampleNote what="rights" />

      <div className="flex flex-wrap gap-4 text-sm text-muted">
        {(Object.keys(ACCESS) as Access[]).map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className={`size-6 rounded-md ring-1 grid place-items-center text-[11px] font-extrabold ${ACCESS[k].cls}`}>{ACCESS[k].mark}</span>
            {ACCESS[k].label}
          </span>
        ))}
      </div>

      <div className={`${card} overflow-x-auto`}>
        <table className="w-full min-w-[880px] text-sm border-collapse">
          <thead>
            <tr className="bg-sand/60">
              <th scope="col" className="text-left px-4 py-3 text-xs uppercase tracking-wide text-muted w-[280px]">Permission</th>
              {CLINIC_ROLES.map((r) => <th key={r} scope="col" className="px-2 py-3 font-bold">{r}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => (
              <Fragment key={row.label}>
                {row.group && (
                  <tr>
                    <td colSpan={CLINIC_ROLES.length + 1} className="px-4 pt-4 pb-2 text-xs font-extrabold uppercase tracking-wider text-brand border-t border-line">{row.group}</td>
                  </tr>
                )}
                <tr className="border-t border-line/60">
                  <th scope="row" className="text-left px-4 py-2 font-medium">{row.label}</th>
                  {row.access.split("").map((a, ci) => {
                    const s = ACCESS[a as Access];
                    return (
                      <td key={ci} className="text-center px-1 py-1.5">
                        <button
                          onClick={() => cycle(ri, ci)}
                          disabled={ci === 0 && row.label.startsWith("Manage staff")}
                          aria-label={`${row.label} — ${CLINIC_ROLES[ci]}: ${s.label}`}
                          className={`w-11 h-9 rounded-lg ring-1 font-extrabold text-[13px] ${s.cls} disabled:opacity-70`}
                        >
                          {s.mark}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid md:grid-cols-2 gap-3">
        <p className="rounded-2xl bg-warn-soft text-warn-ink px-4 py-3 text-sm">
          <b>Category-aware:</b> an eye clinic gets refraction rows instead of the tooth chart; pediatrics adds the vaccination record. Only rows for your categories show.
        </p>
        <p className="rounded-2xl bg-brand-soft text-ink-2 px-4 py-3 text-sm">
          <b>Audit trail:</b> every open, edit and print of a medical record is logged with the person and time, and only the owner can read it.
        </p>
      </div>
    </Page>
  );
}
