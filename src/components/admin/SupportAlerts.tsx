"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, CheckCircle2, ExternalLink, Mail, MessageCircle, XCircle } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, timeAgo } from "@/lib/format";
import { useNotify } from "@/components/Notify";
import { Card, CardTitle, btnPrimary, inputCls } from "@/components/admin/ui";

type Saved = {
  whatsapp_on: boolean;
  whatsapp_phone: string | null;
  whatsapp_key_set: boolean;
  email_on: boolean;
  email_to: string | null;
  email_from: string;
  resend_key_set: boolean;
  resend_key_hint: string | null;
  on_replies: boolean;
};
type LogRow = { at: string; channel: string; ticket_id: number | null; status: number | null; reply: string };

/** Owner only: where alerts about new support requests go. */
export function SupportAlerts() {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [saved, setSaved] = useState<Saved | null>(null);
  const [f, setF] = useState({ whatsapp_on: false, whatsapp_phone: "", whatsapp_key: "", email_on: false, email_to: "", email_from: "", resend_key: "", on_replies: true });
  const [log, setLog] = useState<LogRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [browser, setBrowser] = useState<NotificationPermission | "unsupported">("default");

  const load = useCallback(async () => {
    const [{ data, error }, l] = await Promise.all([supabase.rpc("admin_alert_settings"), supabase.rpc("admin_alert_log")]);
    if (error) return toast(errorText(error), "error");
    const s = data as Saved;
    setSaved(s);
    setF({ whatsapp_on: s.whatsapp_on, whatsapp_phone: s.whatsapp_phone ?? "", whatsapp_key: "", email_on: s.email_on, email_to: s.email_to ?? "", email_from: s.email_from, resend_key: "", on_replies: s.on_replies });
    setLog((l.data ?? []) as LogRow[]);
  }, [supabase, toast]);

  useEffect(() => {
    load();
    setBrowser(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.rpc("admin_save_alert_settings", {
      p_whatsapp_on: f.whatsapp_on,
      p_whatsapp_phone: f.whatsapp_phone,
      p_whatsapp_key: f.whatsapp_key,
      p_email_on: f.email_on,
      p_email_to: f.email_to,
      p_email_from: f.email_from,
      p_resend_key: f.resend_key,
      p_on_replies: f.on_replies,
    });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast("Alert settings saved");
    load();
  }

  async function test() {
    const { data, error } = await supabase.rpc("admin_test_alert");
    if (error) return toast(errorText(error), "error");
    if (!Number(data)) return toast("Turn on WhatsApp or email first, then save.", "error");
    toast("Test sent. Check your phone or inbox in a minute.");
    window.setTimeout(load, 6000);
  }

  async function askBrowser() {
    if (typeof Notification === "undefined") return;
    setBrowser(await Notification.requestPermission());
  }

  if (!saved) return null;

  return (
    <Card>
      <CardTitle icon={BellRing}>Support alerts</CardTitle>
      <form onSubmit={save} className="px-5 pb-5 flex flex-col gap-4">
        <p className="text-sm text-slate-500 -mt-1">Get a message when a business opens a request or replies, even when the Control Center is closed.</p>

        <section className="rounded-2xl bg-sand p-4 flex flex-col gap-3">
          <label className="flex items-center gap-3 font-semibold cursor-pointer">
            <input type="checkbox" checked={f.whatsapp_on} onChange={(e) => setF({ ...f, whatsapp_on: e.target.checked })} className="size-5 accent-[#16743A]" />
            <MessageCircle size={18} className="text-[#16743A]" aria-hidden /> WhatsApp to my number
          </label>
          <ol className="text-xs text-slate-600 list-decimal pl-5 flex flex-col gap-1">
            <li>Save <strong>+34 644 66 32 62</strong> in your phone as &quot;CallMeBot&quot;.</li>
            <li>From the WhatsApp number that should get the alerts, send it: <code className="bg-white rounded px-1">I allow callmebot to send me messages</code></li>
            <li>It replies with an API key. Paste the key below.</li>
          </ol>
          <a href="https://www.callmebot.com/blog/free-api-whatsapp-messages/" target="_blank" rel="noreferrer" className="text-xs font-semibold text-[#c2410c] inline-flex items-center gap-1 self-start">
            CallMeBot instructions <ExternalLink size={12} aria-hidden />
          </a>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-sm font-semibold">
              WhatsApp number
              <input value={f.whatsapp_phone} onChange={(e) => setF({ ...f, whatsapp_phone: e.target.value })} placeholder="+91 62825 59238" className={inputCls} inputMode="tel" />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              CallMeBot API key
              <input value={f.whatsapp_key} onChange={(e) => setF({ ...f, whatsapp_key: e.target.value })} placeholder={saved.whatsapp_key_set ? "Saved · type to replace" : "e.g. 1234567"} className={inputCls} autoComplete="off" />
            </label>
          </div>
        </section>

        <section className="rounded-2xl bg-sand p-4 flex flex-col gap-3">
          <label className="flex items-center gap-3 font-semibold cursor-pointer">
            <input type="checkbox" checked={f.email_on} onChange={(e) => setF({ ...f, email_on: e.target.checked })} className="size-5 accent-[#1A4DB3]" />
            <Mail size={18} className="text-[#1A4DB3]" aria-hidden /> Email
          </label>
          <p className="text-xs text-slate-600">
            Uses Resend (free for 3,000 emails a month). Create an account at resend.com, add the domain malabarcode.com, then create an API key and paste it here. Until the domain is added, use <code className="bg-white rounded px-1">onboarding@resend.dev</code> as the sender; it can only email the address you signed up to Resend with.
          </p>
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Send to
              <input value={f.email_to} onChange={(e) => setF({ ...f, email_to: e.target.value })} placeholder="you@gmail.com" className={inputCls} type="text" inputMode="email" />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Sender
              <input value={f.email_from} onChange={(e) => setF({ ...f, email_from: e.target.value })} className={inputCls} />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Resend API key
              <input value={f.resend_key} onChange={(e) => setF({ ...f, resend_key: e.target.value })} placeholder={saved.resend_key_set ? `Saved ${saved.resend_key_hint ?? ""} · type to replace` : "re_…"} className={inputCls} autoComplete="off" />
            </label>
          </div>
        </section>

        <label className="flex items-center gap-3 text-sm cursor-pointer">
          <input type="checkbox" checked={f.on_replies} onChange={(e) => setF({ ...f, on_replies: e.target.checked })} className="size-5" />
          Also alert me when a business replies on an open request (not only new requests)
        </label>

        <div className="flex flex-wrap gap-2">
          <button disabled={busy} className={btnPrimary}>{busy ? "Saving…" : "Save alerts"}</button>
          <button type="button" onClick={test} className="min-h-11 px-5 rounded-full bg-sand font-bold">Send a test</button>
        </div>

        <div className="rounded-2xl ring-1 ring-sand p-4 flex flex-wrap items-center gap-3 text-sm">
          <BellRing size={16} className="text-slate-400" aria-hidden />
          <span className="flex-1 min-w-48">
            <strong>This browser:</strong>{" "}
            {browser === "granted" ? "pop-up and sound for new requests while the Control Center is open." : browser === "denied" ? "notifications are blocked in this browser's site settings." : browser === "unsupported" ? "this browser cannot show notifications." : "also show a pop-up and sound here while the Control Center is open."}
          </span>
          {browser === "default" && (
            <button type="button" onClick={askBrowser} className="h-10 px-4 rounded-full bg-[#161616] text-white font-bold text-sm">
              Turn on
            </button>
          )}
        </div>

        {log.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer font-semibold">Last alerts sent</summary>
            <ul className="mt-2 flex flex-col divide-y divide-sand">
              {log.map((r, i) => {
                const ok = r.status !== null && r.status >= 200 && r.status < 300;
                return (
                  <li key={i} className="py-2 flex gap-2 items-start">
                    {ok ? <CheckCircle2 size={16} className="text-[#16743A] shrink-0 mt-0.5" aria-label="Sent" /> : <XCircle size={16} className="text-[#B42318] shrink-0 mt-0.5" aria-label="Problem" />}
                    <span className="flex-1 min-w-0">
                      <span className="font-semibold capitalize">{r.channel}</span>
                      <span className="text-slate-500"> · {r.ticket_id ? `#${r.ticket_id}` : "test"} · {timeAgo(r.at)} · {r.status ?? "waiting"}</span>
                      {!ok && r.reply && <span className="block text-xs text-slate-500 break-words">{r.reply}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </details>
        )}
      </form>
    </Card>
  );
}
