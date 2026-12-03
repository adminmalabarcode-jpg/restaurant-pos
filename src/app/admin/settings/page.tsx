"use client";

import { useCallback, useEffect, useState } from "react";
import { ChangePasswordButton } from "@/components/auth/PasswordTools";
import { Headset, KeyRound, Link2, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { useNotify } from "@/components/Notify";
import { Card, CardTitle, PageHeader, btnGhost, btnPrimary, inputCls } from "@/components/admin/ui";
import { relTime } from "@/lib/admin";

interface Admin {
  user_id: string;
  email: string;
  created_at: string;
  is_me: boolean;
}

export default function AdminSettings() {
  const supabase = supabaseBrowser();
  const { toast, confirm } = useNotify();
  const [support, setSupport] = useState({ support_name: "", support_phone: "", support_email: "" });
  const [admins, setAdmins] = useState<Admin[]>([]);
  const [newAdmin, setNewAdmin] = useState("");
  const [busy, setBusy] = useState(false);

  const loadAdmins = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_list_admins");
    if (error) toast(errorText(error), "error");
    setAdmins((data ?? []) as Admin[]);
  }, [supabase, toast]);

  useEffect(() => {
    supabase
      .from("platform_settings")
      .select("support_name, support_phone, support_email")
      .maybeSingle()
      .then(({ data }: { data: { support_name: string | null; support_phone: string | null; support_email: string | null } | null }) => {
        if (data) setSupport({ support_name: data.support_name ?? "", support_phone: data.support_phone ?? "", support_email: data.support_email ?? "" });
      });
    loadAdmins();
  }, [supabase, loadAdmins]);

  async function saveSupport(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase
      .from("platform_settings")
      .update({
        support_name: support.support_name.trim() || "Support",
        support_phone: support.support_phone.trim() || null,
        support_email: support.support_email.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1);
    setBusy(false);
    if (error) toast(errorText(error), "error");
    else toast("Support contact saved");
  }

  async function addAdmin(e: React.FormEvent) {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newAdmin.trim())) return toast("Enter a valid email.", "error");
    const ok = await confirm({
      title: `Make ${newAdmin.trim()} a super admin?`,
      body: "They will see and control every business, plan and feature.",
      confirmLabel: "Make super admin",
    });
    if (!ok) return;
    const { error } = await supabase.rpc("admin_add_admin", { p_email: newAdmin.trim() });
    if (error) return toast(errorText(error), "error");
    toast(`${newAdmin.trim()} is now a super admin`);
    setNewAdmin("");
    loadAdmins();
  }

  async function removeAdmin(a: Admin) {
    const ok = await confirm({ title: `Remove ${a.email} as super admin?`, body: "Their business account (if any) is not touched.", confirmLabel: "Remove", danger: true });
    if (!ok) return;
    const { error } = await supabase.rpc("admin_remove_admin", { p_user: a.user_id });
    if (error) return toast(errorText(error), "error");
    toast(`${a.email} removed`);
    loadAdmins();
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="p-4 md:p-8 flex flex-col gap-5 max-w-4xl mx-auto">
      <PageHeader title="Settings" subtitle="Your contact details and who can open the Control Center." />

      <Card>
        <div className="p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-semibold text-slate-900">Your password</div>
            <div className="text-sm text-slate-500">Change the password you use to open the Control Center and your business.</div>
          </div>
          <ChangePasswordButton className="min-h-11 px-4 rounded-xl bg-indigo-600 text-white font-semibold flex items-center gap-2" />
        </div>
      </Card>

      <Card>
        <CardTitle icon={Headset}>Support contact</CardTitle>
        <form onSubmit={saveSupport} className="px-5 pb-5 flex flex-col gap-4">
          <p className="text-sm text-slate-500 -mt-1">Businesses see this when their trial or plan is ending, has ended, or is paused.</p>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Name" value={support.support_name} onChange={(v) => setSupport({ ...support, support_name: v })} placeholder="Malabar Code" />
            <Field label="Phone / WhatsApp" value={support.support_phone} onChange={(v) => setSupport({ ...support, support_phone: v })} placeholder="+91 98xxx xxxxx" />
            <Field label="Email" value={support.support_email} onChange={(v) => setSupport({ ...support, support_email: v })} placeholder="support@…" />
          </div>
          <button disabled={busy} className={btnPrimary + " self-start"}>{busy ? "Saving…" : "Save contact"}</button>
        </form>
      </Card>

      <Card>
        <CardTitle icon={ShieldCheck}>Super admins</CardTitle>
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {admins.map((a) => (
            <li key={a.user_id} className="flex items-center gap-3 px-5 py-3">
              <span className="size-9 rounded-full bg-indigo-50 text-indigo-600 font-semibold grid place-items-center uppercase">{a.email.slice(0, 1)}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold truncate">
                  {a.email}
                  {a.is_me && <span className="ml-2 text-xs font-medium text-slate-500">(you)</span>}
                </span>
                <span className="block text-xs text-slate-500">Added {relTime(a.created_at)}</span>
              </span>
              {!a.is_me && (
                <button onClick={() => removeAdmin(a)} aria-label={`Remove ${a.email}`} className="size-9 grid place-items-center rounded-lg text-rose-600 hover:bg-rose-50">
                  <Trash2 size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
        <form onSubmit={addAdmin} className="px-5 py-4 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
          <input type="email" value={newAdmin} onChange={(e) => setNewAdmin(e.target.value)} placeholder="Email of an existing account" className={inputCls + " flex-1"} aria-label="New super admin email" />
          <button className={btnGhost + " min-h-11"}>
            <UserPlus size={16} aria-hidden /> Add super admin
          </button>
        </form>
        <p className="px-5 pb-4 text-xs text-slate-500">
          To use a separate admin login, create an account once at the normal login page with a new email, add it here, then remove the old one.
        </p>
      </Card>

      <Card className="p-5 flex flex-col gap-3">
        <div className="flex items-center gap-2 font-semibold text-slate-900">
          <KeyRound size={18} className="text-slate-400" aria-hidden /> Sign-in addresses
        </div>
        <div className="grid sm:grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-slate-50 ring-1 ring-slate-200 p-3">
            <div className="text-xs text-slate-500">Control Center (only you)</div>
            <div className="font-mono text-slate-900 break-all flex items-center gap-1.5"><Link2 size={14} aria-hidden />{origin}/admin/login</div>
          </div>
          <div className="rounded-xl bg-slate-50 ring-1 ring-slate-200 p-3">
            <div className="text-xs text-slate-500">Businesses and their staff</div>
            <div className="font-mono text-slate-900 break-all flex items-center gap-1.5"><Link2 size={14} aria-hidden />{origin}/login</div>
          </div>
        </div>
      </Card>
    </div>
  );
}

function Field({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
      {label}
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={inputCls} />
    </label>
  );
}
