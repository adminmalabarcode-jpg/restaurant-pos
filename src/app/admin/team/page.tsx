"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { useAdmin } from "@/components/admin/AdminContext";
import { CredentialCard } from "@/components/admin/PeoplePanel";
import { Card, PageHeader, btnPrimary, btnSoft, inputCls } from "@/components/admin/ui";
import { ADMIN_ROLE_LABEL, relTime, tempPassword, type AdminRole } from "@/lib/admin";

interface Member {
  user_id: string;
  email: string;
  name: string | null;
  role: AdminRole;
  is_me: boolean;
  last_sign_in_at: string | null;
  created_at: string;
}

const ROLE_INFO: Record<AdminRole, { can: string[]; cannot: string[] }> = {
  owner: { can: ["Everything: businesses, plans, features, people, roles and this team"], cannot: [] },
  support: { can: ["See every business", "Add people, reset passwords, change their rights"], cannot: ["Create businesses", "Change plans or features", "Edit roles", "Manage this team"] },
  sales: { can: ["See every business", "Create businesses on a free trial", "Add people to businesses they created"], cannot: ["Paid plans", "Change features", "Edit roles", "Manage this team"] },
};
const ROLES: AdminRole[] = ["owner", "support", "sales"];

export default function TeamPage() {
  const supabase = supabaseBrowser();
  const { toast, confirm } = useNotify();
  const { may } = useAdmin();
  const [team, setTeam] = useState<Member[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [cred, setCred] = useState<{ login: string; password?: string } | null>(null);
  const canEdit = may("team");

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_team");
    if (error) return toast(errorText(error), "error");
    setTeam((data ?? []) as Member[]);
  }, [supabase, toast]);
  useEffect(() => {
    load();
  }, [load]);

  async function setRole(m: Member, role: AdminRole) {
    if (role === m.role) return;
    const { error } = await supabase.rpc("admin_set_team_role", { p_user: m.user_id, p_role: role });
    if (error) return toast(errorText(error), "error");
    toast(`${m.name || m.email} is now ${ADMIN_ROLE_LABEL[role]}`);
    load();
  }

  async function remove(m: Member) {
    const ok = await confirm({ title: `Remove ${m.name || m.email} from the admin team?`, body: "They can no longer open the Control Center. Any business login they have is not touched.", confirmLabel: "Remove", danger: true });
    if (!ok) return;
    const { error } = await supabase.rpc("admin_remove_admin", { p_user: m.user_id });
    if (error) return toast(errorText(error), "error");
    toast("Removed");
    load();
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Admin team"
        subtitle="People who can open this Control Center, and what each can do."
        action={
          canEdit && (
            <button onClick={() => setAdding(true)} className={btnPrimary}>
              <Plus size={16} aria-hidden /> Add to team
            </button>
          )
        }
      />
      <div className="grid md:grid-cols-3 gap-3">
        {ROLES.map((r) => (
          <Card key={r} className="p-5 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${r === "owner" ? "bg-[#161616] text-white" : "bg-[#fff1e6] text-[#c2410c]"}`}>{ADMIN_ROLE_LABEL[r]}</span>
              <span className="text-xs text-muted">{(team ?? []).filter((m) => m.role === r).length} people</span>
            </div>
            <ul className="text-sm flex flex-col gap-1">
              {ROLE_INFO[r].can.map((c) => <li key={c}>✓ {c}</li>)}
              {ROLE_INFO[r].cannot.map((c) => <li key={c} className="text-muted">✕ {c}</li>)}
            </ul>
          </Card>
        ))}
      </div>
      <Card>
        {team === null ? (
          <p className="p-5 text-sm text-muted">Loading…</p>
        ) : (
          <ul className="divide-y divide-[#f0f0ec]">
            {team.map((m) => (
              <li key={m.user_id} className="px-5 py-3.5 flex flex-wrap items-center gap-3">
                <span className="size-10 rounded-full bg-sand grid place-items-center font-bold uppercase" aria-hidden>{(m.name || m.email)[0]}</span>
                <div className="flex-1 min-w-[180px]">
                  <div className="font-semibold">
                    {m.name || m.email}
                    {m.is_me && <span className="ml-2 text-xs font-medium text-muted">(you)</span>}
                  </div>
                  <div className="text-xs text-muted truncate">
                    {m.name ? `${m.email} · ` : ""}
                    {m.last_sign_in_at ? `last sign-in ${relTime(m.last_sign_in_at)}` : "never signed in"}
                  </div>
                </div>
                {canEdit ? (
                  <div className="flex gap-1 bg-sand rounded-full p-1" role="group" aria-label={`Role for ${m.email}`}>
                    {ROLES.map((r) => (
                      <button key={r} aria-pressed={m.role === r} onClick={() => setRole(m, r)} className={`h-8 px-3 rounded-full text-xs font-bold ${m.role === r ? (r === "owner" ? "bg-[#161616] text-white" : "bg-[#f97316] text-[#161616]") : ""}`}>
                        {ADMIN_ROLE_LABEL[r]}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-sand">{ADMIN_ROLE_LABEL[m.role]}</span>
                )}
                {canEdit && !m.is_me && (
                  <button onClick={() => remove(m)} aria-label={`Remove ${m.email}`} className="size-10 grid place-items-center rounded-full bg-sand hover:bg-rose-100 hover:text-rose-700">
                    <Trash2 size={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {adding && (
        <AddMember
          onClose={() => setAdding(false)}
          onDone={(c) => {
            setAdding(false);
            if (c) setCred(c);
            load();
          }}
        />
      )}
      {cred && <CredentialCard biz={{ name: "the Control Center" }} path="/admin/login" login={cred.login} password={cred.password} onClose={() => setCred(null)} />}
    </div>
  );
}

function AddMember({ onClose, onDone }: { onClose: () => void; onDone: (c: { login: string; password?: string } | null) => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<AdminRole>("support");
  const [pw, setPw] = useState(tempPassword());
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return toast("Admin team members sign in with an email.", "error");
    setBusy(true);
    const { data, error } = await supabase.rpc("admin_add_team_member", { p_email: email.trim(), p_name: name.trim(), p_role: role, p_password: pw });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    const r = data as { new_login: boolean };
    toast(r.new_login ? "Login made" : "Added. They use their existing password.");
    onDone(r.new_login ? { login: email.trim().toLowerCase(), password: pw } : null);
  }

  return (
    <Sheet title="Add to admin team" onClose={onClose}>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Email
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
      </label>
      <div className="flex flex-col gap-1.5 text-sm font-semibold">
        Role
        <div className="grid grid-cols-3 gap-2">
          {ROLES.map((r) => (
            <button key={r} aria-pressed={role === r} onClick={() => setRole(r)} className={`h-11 rounded-full text-sm font-bold ${role === r ? "bg-[#f97316] text-[#161616]" : "bg-sand"}`}>
              {ADMIN_ROLE_LABEL[r]}
            </button>
          ))}
        </div>
        <span className="text-xs font-normal text-muted">{ROLE_INFO[role].can.join(" · ")}</span>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Temporary password (only used if this email has no login yet)
        <div className="flex gap-2">
          <input value={pw} onChange={(e) => setPw(e.target.value)} className={inputCls + " font-mono"} />
          <button onClick={() => setPw(tempPassword())} className={btnSoft + " shrink-0"}>New</button>
        </div>
      </label>
      <button disabled={busy} onClick={save} className={btnPrimary + " min-h-12"}>{busy ? "Adding…" : "Add to team"}</button>
    </Sheet>
  );
}
