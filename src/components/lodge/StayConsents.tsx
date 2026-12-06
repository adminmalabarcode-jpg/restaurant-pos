"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Circle, Copy, MessageCircle, TabletSmartphone } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText, timeAgo } from "@/lib/format";
import { intlPhone } from "@/lib/locale";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import type { ConsentForm, Stay, StayConsent } from "@/lib/types";

/** Which forms this guest has signed, and three ways to get the rest signed. */
export function StayConsents({ stay, hotel, onPending }: { stay: Stay; hotel: string; onPending: (titles: string[]) => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [forms, setForms] = useState<ConsentForm[]>([]);
  const [signed, setSigned] = useState<StayConsent[]>([]);
  const [view, setView] = useState<StayConsent | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [f, s] = await Promise.all([
      supabase.from("consent_forms").select("*").eq("restaurant_id", stay.restaurant_id).eq("active", true).order("sort"),
      supabase.from("stay_consents").select("*").eq("stay_id", stay.id),
    ]);
    const fs = (f.data ?? []) as ConsentForm[];
    const ss = (s.data ?? []) as StayConsent[];
    setForms(fs);
    setSigned(ss);
    onPending(fs.filter((x) => x.required && !ss.some((y) => y.form_id === x.id)).map((x) => x.title));
  }, [supabase, stay.restaurant_id, stay.id, onPending]);

  useEffect(() => {
    load();
    const ch = supabase
      .channel(`consent-${stay.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "stay_consents", filter: `stay_id=eq.${stay.id}` }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [load, supabase, stay.id]);

  if (forms.length === 0 && signed.length === 0) return null;
  const open = stay.status === "booked" || stay.status === "in_house";
  const allDone = forms.every((f) => signed.some((s) => s.form_id === f.id));

  async function link() {
    setBusy(true);
    const { data, error } = await supabase.rpc("consent_link", { p_stay: stay.id });
    setBusy(false);
    if (error) {
      toast(errorText(error), "error");
      return null;
    }
    return `${window.location.origin}/consent/${data as string}`;
  }

  async function whatsapp() {
    const w = window.open("about:blank", "_blank");
    const url = await link();
    if (!url) return w?.close();
    const text = `Hello ${stay.guest_name}, welcome to ${hotel}. Please read and sign these forms before you check in: ${url}`;
    const to = stay.guest_phone ? intlPhone(stay.guest_phone) : "";
    if (w) w.location.href = `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
    load();
  }

  return (
    <section aria-label="Consent forms" className="bg-white rounded-2xl p-4 flex flex-col gap-3 shadow-[var(--shadow-card)]">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">Consent forms</h2>
        <span className={`text-xs font-extrabold ${allDone ? "text-ok" : "text-warn-ink"}`}>{signed.length} of {forms.length} signed</span>
      </div>
      <ul className="flex flex-col gap-1">
        {forms.map((f) => {
          const s = signed.find((x) => x.form_id === f.id);
          return (
            <li key={f.id}>
              <button disabled={!s} onClick={() => s && setView(s)} className="w-full min-h-11 flex items-center gap-3 text-left text-sm disabled:cursor-default">
                {s ? <CheckCircle2 size={20} className="text-ok shrink-0" aria-hidden /> : <Circle size={20} className="text-muted shrink-0" aria-hidden />}
                <span className="flex-1 min-w-0">
                  <span className="font-semibold block truncate">{f.title}{!f.required && <span className="text-muted font-normal"> · optional</span>}</span>
                  {s && <span className="text-xs text-muted">Signed by {s.signed_name} · {timeAgo(s.signed_at)}</span>}
                </span>
                {s && <span className="text-xs font-bold text-brand">View</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {open && !allDone && (
        <>
          {stay.consent_sent_at && <p className="text-xs text-muted">Link sent {timeAgo(stay.consent_sent_at)}. Ticks appear here as the guest signs.</p>}
          <div className="grid grid-cols-3 gap-2">
            <button disabled={busy} onClick={whatsapp} className="min-h-12 rounded-xl bg-[#1FA855] text-white font-bold text-sm flex flex-col items-center justify-center gap-0.5 disabled:opacity-50">
              <MessageCircle size={17} aria-hidden /> WhatsApp
            </button>
            <button disabled={busy} onClick={async () => { const u = await link(); if (u) { await navigator.clipboard?.writeText(u); toast("Link copied", "ok"); load(); } }}
              className="min-h-12 rounded-xl border border-line font-bold text-sm flex flex-col items-center justify-center gap-0.5 disabled:opacity-50">
              <Copy size={17} aria-hidden /> Copy link
            </button>
            <button disabled={busy} onClick={async () => { const w = window.open("about:blank", "_blank"); const u = await link(); if (u && w) w.location.href = u; else w?.close(); }}
              className="min-h-12 rounded-xl border border-line font-bold text-sm flex flex-col items-center justify-center gap-0.5 disabled:opacity-50">
              <TabletSmartphone size={17} aria-hidden /> Sign here
            </button>
          </div>
        </>
      )}
      {view && (
        <Sheet title={view.title} onClose={() => setView(null)}>
          <div className="text-sm whitespace-pre-wrap text-ink-2 max-h-[40vh] overflow-auto rounded-xl bg-sand p-3">{view.body}</div>
          {view.signature && <img src={view.signature} alt={`Signature of ${view.signed_name}`} className="w-full rounded-xl border border-line bg-white" />}
          <p className="text-sm">Agreed and signed by <strong>{view.signed_name}</strong> on {new Date(view.signed_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>
          <button onClick={() => window.print()} className="min-h-12 rounded-2xl border border-line font-bold">Print</button>
        </Sheet>
      )}
    </section>
  );
}
