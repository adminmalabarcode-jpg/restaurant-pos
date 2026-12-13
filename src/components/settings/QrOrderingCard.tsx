"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Printer } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText } from "@/lib/format";
import { qrSettingsOf } from "@/lib/qr";
import type { QrSettings } from "@/lib/types";

const MODES: { id: QrSettings["mode"]; title: string; text: string; online?: boolean }[] = [
  { id: "off", title: "Off", text: "Table codes show nothing. Waiters take every order." },
  { id: "counter", title: "Order now, pay at the counter", text: "Guests order from the phone and pay after the meal, like today." },
  { id: "first", title: "Pay first online", text: "Guests pay by UPI or card before the kitchen starts.", online: true },
  { id: "choice", title: "Guest chooses", text: "Pay now online, or pay at the counter later.", online: true },
];

/**
 * Owner Settings → QR table ordering. Shown only when the Control Center allows it for this business.
 * Paying online at the table needs the online payment add-on and the restaurant's own Razorpay keys: money goes
 * straight to the restaurant's account, never through Malabar Code.
 */
export function QrOrderingCard({ editable }: { editable: boolean }) {
  const { restaurant, settings, updateSettings, isOwner } = useStaff();
  const { toast } = useNotify();
  const supabase = supabaseBrowser();
  const [keys, setKeys] = useState<{ key_id: string; test: boolean } | null | undefined>(undefined);
  const [keyId, setKeyId] = useState("");
  const [keySecret, setKeySecret] = useState("");
  const [savingKeys, setSavingKeys] = useState(false);
  const loadKeys = useCallback(async () => {
    const { data } = await supabase.rpc("qr_pay_keys_info", { p_rid: restaurant.id });
    setKeys((data as { key_id: string; test: boolean } | null) ?? null);
  }, [supabase, restaurant.id]);
  useEffect(() => {
    loadKeys();
  }, [loadKeys]);
  const mods = restaurant.allowed_modules as unknown as Record<string, boolean> | undefined;
  const [qr, setQr] = useState<QrSettings>(qrSettingsOf(settings.qr));
  const [busy, setBusy] = useState(false);
  if (mods?.qr_order !== true || restaurant.business_type !== "restaurant") return null;
  const payAllowed = mods?.qr_pay === true;
  const payReady = payAllowed && Boolean(keys);

  async function saveKeys(remove = false) {
    setSavingKeys(true);
    try {
      const { data: auth } = await supabase.auth.getSession();
      const res = await fetch("/api/qr/pay/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth.session?.access_token ?? ""}` },
        body: JSON.stringify({ restaurantId: restaurant.id, keyId: remove ? "" : keyId, keySecret: remove ? "" : keySecret }),
      }).then((x) => x.json());
      if (res.error) throw new Error(res.error);
      setKeyId("");
      setKeySecret("");
      toast(remove ? "Payment keys removed. Guests pay at the counter." : res.test ? "Keys work. Test mode: no real money yet." : "Keys work. Guests can pay online now.");
      await loadKeys();
      if (remove && (qr.mode === "first" || qr.mode === "choice")) setQr({ ...qr, mode: "counter" });
    } catch (err) {
      toast(errorText(err), "error");
    } finally {
      setSavingKeys(false);
    }
  }
  const changed = JSON.stringify(qr) !== JSON.stringify(qrSettingsOf(settings.qr));

  async function save() {
    setBusy(true);
    try {
      await updateSettings({ qr });
      toast("QR ordering saved");
    } catch (err) {
      toast(errorText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="qr" className="bg-white rounded-[24px] p-5 flex flex-col gap-4 scroll-mt-20">
      <div>
        <h2 className="text-lg font-bold">QR table ordering</h2>
        <p className="text-sm text-muted">Each table gets a code. Guests scan it, see your menu and order from their phone.</p>
      </div>

      <fieldset className="flex flex-col gap-2" disabled={!editable}>
        <legend className="text-sm font-semibold mb-1">How guests order and pay</legend>
        {MODES.map((m) => {
          const locked = m.online && !payReady;
          return (
            <label key={m.id} className={`flex gap-3 rounded-2xl border px-4 py-3 ${qr.mode === m.id ? "border-brand bg-brand-soft" : "border-line"} ${locked ? "opacity-60" : "cursor-pointer"}`}>
              <input type="radio" name="qr-mode" className="mt-1 accent-[var(--color-brand)]" checked={qr.mode === m.id} disabled={locked} onChange={() => setQr({ ...qr, mode: m.id })} />
              <span className="flex flex-col">
                <span className="font-bold text-[15px]">{m.title}</span>
                <span className="text-sm text-muted">{m.text}</span>
                {locked && (
                  <span className="text-xs font-semibold text-brand mt-0.5">
                    {payAllowed ? "Add your Razorpay keys below first." : "Needs the online payment add-on. Ask Malabar Code support."}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </fieldset>

      {qr.mode !== "off" && (
        <div className="flex flex-col gap-2">
          <Toggle
            on={qr.confirm}
            disabled={!editable}
            onChange={(v) => setQr({ ...qr, confirm: v })}
            title={qr.mode === "first" ? "Waiter checks orders first" : "Waiter checks pay-at-counter orders first"}
            text="Orders wait in Table orders until someone taps Accept. Turn off to send them straight to the kitchen."
          />
          <Toggle on={qr.call_waiter} disabled={!editable} onChange={(v) => setQr({ ...qr, call_waiter: v })} title="Call waiter button" text="Guests can call a waiter to their table." />
        </div>
      )}

      {payAllowed && (
        <div className="rounded-2xl border border-line p-4 flex flex-col gap-3">
          <div>
            <h3 className="font-bold">Online payment: your Razorpay account</h3>
            <p className="text-sm text-muted">Guests&apos; money goes straight to your own Razorpay account and bank. Malabar Code never holds it.</p>
          </div>
          {keys === undefined ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : keys ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl bg-sand px-3 py-2.5">
              <CheckCircle2 size={18} className="text-ok" aria-hidden />
              <span className="flex-1 text-sm">
                Connected: <span className="font-mono">{keys.key_id}</span>
                {keys.test && <span className="ml-2 text-xs font-bold text-brand">TEST MODE · no real money</span>}
              </span>
              {isOwner && (
                <button type="button" onClick={() => saveKeys(true)} disabled={savingKeys} className="min-h-10 px-3 rounded-full border border-line bg-white text-sm font-semibold">
                  Remove
                </button>
              )}
            </div>
          ) : (
            <p className="text-sm">Not connected yet.</p>
          )}
          {isOwner && (
            <div className="flex flex-col gap-2">
              <p className="text-xs text-muted">In Razorpay: Account &amp; Settings → API Keys → Generate. Start with Test Mode keys (rzp_test_…) to try it; switch to Live keys after Razorpay approves your account.</p>
              <input value={keyId} onChange={(e) => setKeyId(e.target.value.trim())} placeholder="Key ID (rzp_test_… or rzp_live_…)" autoComplete="off" className="min-h-12 border border-line rounded-2xl px-4 font-mono text-sm" />
              <input value={keySecret} onChange={(e) => setKeySecret(e.target.value.trim())} placeholder="Key Secret" type="password" autoComplete="new-password" className="min-h-12 border border-line rounded-2xl px-4 font-mono text-sm" />
              <button type="button" onClick={() => saveKeys()} disabled={savingKeys || !keyId || !keySecret} className="self-end min-h-11 px-5 rounded-full bg-ink text-white font-bold text-sm disabled:opacity-50">
                {savingKeys ? "Checking with Razorpay…" : keys ? "Replace keys" : "Check and save"}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2 justify-end">
        <a href="/print/qr-tables" target="_blank" rel="noopener noreferrer" className="min-h-11 px-4 rounded-full border border-line text-sm font-bold inline-flex items-center gap-1.5">
          <Printer size={15} aria-hidden /> Print table codes
        </a>
        {editable && (
          <button type="button" onClick={save} disabled={!changed || busy} className="min-h-11 px-5 rounded-full bg-brand text-white font-bold text-sm disabled:opacity-50">
            {busy ? "Saving…" : "Save"}
          </button>
        )}
      </div>
      <p className="text-xs text-muted">Add or rename tables under Tables below. A new table gets its own code; print its card again.</p>
    </section>
  );
}

function Toggle({ on, onChange, title, text, disabled }: { on: boolean; onChange: (v: boolean) => void; title: string; text: string; disabled?: boolean }) {
  return (
    <label className="flex items-center gap-3 rounded-2xl bg-sand px-4 py-3 cursor-pointer">
      <span className="flex-1 flex flex-col">
        <span className="font-bold text-[15px]">{title}</span>
        <span className="text-sm text-muted">{text}</span>
      </span>
      <input type="checkbox" role="switch" className="size-5 accent-[var(--color-brand)]" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
