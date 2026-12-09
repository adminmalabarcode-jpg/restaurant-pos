"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { useAdmin } from "@/components/admin/AdminContext";
import { useRoleTemplates } from "@/components/admin/PeoplePanel";
import { Card, PageHeader, TypeIcon, btnPrimary, inputCls } from "@/components/admin/ui";
import { TYPE_LABEL, type RoleTemplate } from "@/lib/admin";
import { permsFor } from "@/lib/permissions";
import type { BusinessType } from "@/lib/types";

const TYPES: BusinessType[] = ["restaurant", "retail", "salon", "lodge", "clinic"];
const same = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();

export default function RolesPage() {
  const supabase = supabaseBrowser();
  const { toast, confirm } = useNotify();
  const { may } = useAdmin();
  const [type, setType] = useState<BusinessType>("restaurant");
  const { templates, reloadTemplates } = useRoleTemplates(type);
  const [draft, setDraft] = useState<Record<string, string[]>>({});
  const [usage, setUsage] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const canEdit = may("roles");

  const loadUsage = useCallback(async () => {
    const { data } = await supabase.rpc("admin_role_usage");
    const u: Record<string, number> = {};
    ((data ?? []) as { business_type: string; key: string; people: number }[]).forEach((r) => (u[`${r.business_type}:${r.key}`] = Number(r.people)));
    setUsage(u);
  }, [supabase]);
  useEffect(() => {
    loadUsage();
  }, [loadUsage]);
  useEffect(() => setDraft({}), [type]);

  const permsOf = (t: RoleTemplate) => draft[t.key] ?? t.perms;
  const changed = useMemo(() => templates.filter((t) => draft[t.key] && !same(draft[t.key], t.perms)), [templates, draft]);

  function toggle(t: RoleTemplate, perm: string) {
    if (!canEdit) return;
    const cur = permsOf(t);
    setDraft({ ...draft, [t.key]: cur.includes(perm) ? cur.filter((x) => x !== perm) : [...cur, perm] });
  }

  async function save(t: RoleTemplate) {
    const n = usage[`${type}:${t.key}`] ?? 0;
    if (n > 0) {
      const ok = await confirm({
        title: `Change ${t.name} for every ${TYPE_LABEL[type].toLowerCase()}?`,
        body: `${n} ${n === 1 ? "person has" : "people have"} this role. Everyone who follows the role changes at once. People with their own ticks keep theirs.`,
        confirmLabel: "Save role",
      });
      if (!ok) return;
    }
    setBusy(t.key);
    const { data, error } = await supabase.rpc("admin_save_role_template", { p_type: type, p_key: t.key, p_name: t.name, p_perms: permsOf(t), p_sort: t.sort });
    setBusy(null);
    if (error) return toast(errorText(error), "error");
    toast(`${t.name} saved${Number(data) > 0 ? ` · ${data} people updated` : ""}`);
    const d = { ...draft };
    delete d[t.key];
    setDraft(d);
    reloadTemplates();
  }

  async function remove(t: RoleTemplate) {
    const ok = await confirm({ title: `Delete the ${t.name} role?`, body: "Only possible when nobody has it.", confirmLabel: "Delete", danger: true });
    if (!ok) return;
    const { error } = await supabase.rpc("admin_delete_role_template", { p_type: type, p_key: t.key });
    if (error) return toast(errorText(error), "error");
    toast(`${t.name} deleted`);
    reloadTemplates();
  }

  const perms = permsFor(type);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Roles and rights"
        subtitle="Ready-made roles for each kind of business. Every new person starts from one of these; a business can still give one person their own ticks."
        action={
          canEdit && (
            <button onClick={() => setAdding(true)} className={btnPrimary}>
              <Plus size={16} aria-hidden /> New role
            </button>
          )
        }
      />
      <div role="tablist" className="flex gap-1.5 overflow-x-auto">
        {TYPES.map((t) => (
          <button key={t} role="tab" aria-selected={type === t} onClick={() => setType(t)} className={`h-10 px-4 rounded-full text-sm font-bold whitespace-nowrap inline-flex items-center gap-2 ${type === t ? "bg-[#161616] text-white" : "bg-white"}`}>
            <TypeIcon type={t} size={15} /> {TYPE_LABEL[t]}
          </button>
        ))}
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm border-separate border-spacing-0 min-w-[640px]">
          <thead>
            <tr>
              <th className="text-left font-bold px-5 py-4 sticky left-0 bg-white z-10 min-w-[200px]">What they can do</th>
              <th className="px-2 py-4 text-center font-bold min-w-[84px]">Owner</th>
              {templates.map((t) => (
                <th key={t.key} className="px-2 py-4 text-center min-w-[96px] align-top">
                  <div className="font-bold">{t.name}</div>
                  <div className="text-[11px] font-semibold text-muted">{usage[`${type}:${t.key}`] ?? 0} people</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {perms.map((p) => (
              <tr key={p.key} className="[&>td]:border-t [&>td]:border-[#f0f0ec]">
                <td className="px-5 py-3 sticky left-0 bg-white z-10">
                  <div className="font-semibold">{p.label}</div>
                  <div className="text-xs text-muted">{p.hint}</div>
                </td>
                <td className="text-center">
                  <span className="inline-grid place-items-center size-8 rounded-full bg-[#161616] text-white" aria-label="Owner can">
                    <Check size={15} />
                  </span>
                </td>
                {templates.map((t) => {
                  const on = permsOf(t).includes(p.key);
                  const moved = on !== t.perms.includes(p.key);
                  return (
                    <td key={t.key} className="text-center">
                      <button
                        disabled={!canEdit}
                        role="checkbox"
                        aria-checked={on}
                        aria-label={`${t.name}: ${p.label}`}
                        onClick={() => toggle(t, p.key)}
                        className={`size-8 rounded-full inline-grid place-items-center ${on ? "bg-[#f97316] text-[#161616]" : "bg-sand text-transparent"} ${moved ? "ring-2 ring-offset-2 ring-[#161616]" : ""}`}
                      >
                        <Check size={15} />
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
            {canEdit && (
              <tr className="[&>td]:border-t [&>td]:border-[#f0f0ec]">
                <td className="px-5 py-3 sticky left-0 bg-white text-xs text-muted">Save a role after changing its ticks.</td>
                <td />
                {templates.map((t) => {
                  const dirty = changed.some((c) => c.key === t.key);
                  const n = usage[`${type}:${t.key}`] ?? 0;
                  return (
                    <td key={t.key} className="text-center py-3">
                      {dirty ? (
                        <button disabled={busy === t.key} onClick={() => save(t)} className="h-8 px-3 rounded-full bg-[#161616] text-white text-xs font-bold">
                          {busy === t.key ? "…" : "Save"}
                        </button>
                      ) : n === 0 ? (
                        <button onClick={() => remove(t)} aria-label={`Delete ${t.name}`} className="size-8 inline-grid place-items-center rounded-full text-muted hover:bg-rose-100 hover:text-rose-700">
                          <Trash2 size={14} />
                        </button>
                      ) : null}
                    </td>
                  );
                })}
              </tr>
            )}
          </tbody>
        </table>
      </Card>
      <p className="text-xs text-muted">
        Black ring = changed but not saved. Saving a role updates every person who follows it in all {TYPE_LABEL[type].toLowerCase()} businesses; people given their own ticks are left alone.
      </p>

      {adding && (
        <NewRole
          type={type}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            reloadTemplates();
          }}
        />
      )}
    </div>
  );
}

function NewRole({ type, onClose, onDone }: { type: BusinessType; onClose: () => void; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    const key = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "r$1").slice(0, 30);
    if (key.length < 2 || key === "owner") return toast("Give the role a name, e.g. Captain.", "error");
    setBusy(true);
    const { error } = await supabase.rpc("admin_save_role_template", { p_type: type, p_key: key, p_name: name.trim(), p_perms: ["billing"], p_sort: null });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast(`${name.trim()} added. Tick what it can do, then Save.`);
    onDone();
  }
  return (
    <Sheet title={`New ${TYPE_LABEL[type].toLowerCase()} role`} onClose={onClose}>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Role name
        <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g. Captain, Billing clerk" autoFocus />
      </label>
      <p className="text-xs text-muted">It starts with Make bills only. Tick more in the table.</p>
      <button disabled={busy} onClick={save} className={btnPrimary + " min-h-12"}>{busy ? "Adding…" : "Add role"}</button>
    </Sheet>
  );
}
