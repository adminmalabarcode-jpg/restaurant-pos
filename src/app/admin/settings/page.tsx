"use client";

import { useEffect, useState } from "react";
import { ChangePasswordButton } from "@/components/auth/PasswordTools";
import { Headset, KeyRound, Link2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { useNotify } from "@/components/Notify";
import { Card, CardTitle, PageHeader, btnPrimary, inputCls } from "@/components/admin/ui";
import { SupportAlerts } from "@/components/admin/SupportAlerts";
import { useAdmin } from "@/components/admin/AdminContext";

export default function AdminSettings() {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const { role } = useAdmin();
  const [support, setSupport] = useState({ support_name: "", support_phone: "", support_email: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase
      .from("platform_settings")
      .select("support_name, support_phone, support_email")
      .maybeSingle()
      .then(({ data }: { data: { support_name: string | null; support_phone: string | null; support_email: string | null } | null }) => {
        if (data) setSupport({ support_name: data.support_name ?? "", support_phone: data.support_phone ?? "", support_email: data.support_email ?? "" });
      });
  }, [supabase]);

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

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="flex flex-col gap-5 max-w-4xl">
      <PageHeader title="Settings" subtitle="Your password, the support contact businesses see, and the sign-in addresses." />

      <Card>
        <div className="p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-semibold text-slate-900">Your password</div>
            <div className="text-sm text-slate-500">Change the password you use to open the Control Center and your business.</div>
          </div>
          <ChangePasswordButton className="min-h-11 px-5 rounded-full bg-[#161616] text-white font-bold flex items-center gap-2" />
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

      {role === "owner" && <SupportAlerts />}

      <Card className="p-5 flex flex-col gap-3">
        <div className="flex items-center gap-2 font-semibold text-slate-900">
          <KeyRound size={18} className="text-slate-400" aria-hidden /> Sign-in addresses
        </div>
        <div className="grid sm:grid-cols-2 gap-3 text-sm">
          <div className="rounded-2xl bg-sand p-3">
            <div className="text-xs text-slate-500">Control Center (only you)</div>
            <div className="font-mono text-slate-900 break-all flex items-center gap-1.5"><Link2 size={14} aria-hidden />{origin}/admin/login</div>
          </div>
          <div className="rounded-2xl bg-sand p-3">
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
