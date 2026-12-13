"use client";

import { useState } from "react";
import { Printer } from "lucide-react";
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
 * Paying online at the table needs the online payment add-on and the restaurant's own Razorpay keys (coming next).
 */
export function QrOrderingCard({ editable }: { editable: boolean }) {
  const { restaurant, settings, updateSettings } = useStaff();
  const { toast } = useNotify();
  const mods = restaurant.allowed_modules as unknown as Record<string, boolean> | undefined;
  const [qr, setQr] = useState<QrSettings>(qrSettingsOf(settings.qr));
  const [busy, setBusy] = useState(false);
  if (mods?.qr_order !== true || restaurant.business_type !== "restaurant") return null;
  const payAllowed = mods?.qr_pay === true;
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
          const locked = m.online && !payAllowed;
          return (
            <label key={m.id} className={`flex gap-3 rounded-2xl border px-4 py-3 ${qr.mode === m.id ? "border-brand bg-brand-soft" : "border-line"} ${locked ? "opacity-60" : "cursor-pointer"}`}>
              <input type="radio" name="qr-mode" className="mt-1 accent-[var(--color-brand)]" checked={qr.mode === m.id} disabled={locked} onChange={() => setQr({ ...qr, mode: m.id })} />
              <span className="flex flex-col">
                <span className="font-bold text-[15px]">{m.title}</span>
                <span className="text-sm text-muted">{m.text}</span>
                {locked && <span className="text-xs font-semibold text-brand mt-0.5">Needs the online payment add-on. Ask Malabar Code support.</span>}
                {m.online && !locked && <span className="text-xs font-semibold text-brand mt-0.5">Coming soon: until it is ready, guests pay at the counter.</span>}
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
            title="Waiter checks pay-at-counter orders first"
            text="Orders wait in Table orders until someone taps Accept. Turn off to send them straight to the kitchen."
          />
          <Toggle on={qr.call_waiter} disabled={!editable} onChange={(v) => setQr({ ...qr, call_waiter: v })} title="Call waiter button" text="Guests can call a waiter to their table." />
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
