"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText } from "@/lib/format";

const on = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
import { waLink } from "@/lib/reminders";

/** Staff: give a client a PIN to see their points and bookings online. */
export function ClientLoginCard({ customerId, name, phone }: { customerId: string; name: string | null; phone: string | null }) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const { toast, confirm } = useNotify();
  const [status, setStatus] = useState<{ set_at: string; last_login: string | null; locked: boolean | null } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("client_pin_status", { p_customer: customerId });
    setStatus((data as typeof status) ?? null);
  }, [supabase, customerId]);
  useEffect(() => {
    load();
  }, [load]);

  if (!restaurant.booking_slug) {
    return (
      <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-1">
        <h2 className="text-xs font-bold tracking-wider text-muted">CLIENT LOGIN</h2>
        <p className="text-sm text-muted">Set your booking link in Settings first. Clients sign in on that site.</p>
      </section>
    );
  }

  async function makePin() {
    if (!phone) return toast("Add a phone number for this client first.", "error");
    if (status && !(await confirm({ title: "Make a new PIN?", body: "The old PIN will stop working and the client is signed out.", confirmLabel: "New PIN" }))) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("set_client_pin", { p_customer: customerId });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    const pin = String(data);
    const url = `${window.location.origin}/book/${restaurant.booking_slug}/me`;
    const first = (name ?? "").trim().split(/\s+/)[0] || "there";
    const text = `Hi ${first}, you can now see your points, packages and bookings at ${restaurant.name}.\n\nOpen: ${url}\nMobile: ${phone}\nPIN: ${pin}\n\nPlease keep this PIN to yourself.`;
    window.open(waLink(phone, text), "_blank");
    toast(`PIN ${pin} made. WhatsApp opened to send it.`, "info");
    load();
  }

  return (
    <section className="bg-white border border-line rounded-2xl p-4 flex items-center gap-3">
      <span className="size-10 rounded-full bg-brand-soft text-brand grid place-items-center shrink-0">
        <KeyRound size={18} aria-hidden />
      </span>
      <span className="flex-1 min-w-0 text-sm">
        <span className="block font-semibold">Client login</span>
        <span className="block text-muted">
          {status === undefined
            ? "…"
            : status
              ? `PIN sent ${on(status.set_at)}${status.last_login ? ` · last signed in ${on(status.last_login)}` : " · not signed in yet"}${status.locked ? " · locked for 15 min" : ""}`
              : "Lets them see their points and bookings"}
        </span>
      </span>
      <button disabled={busy} onClick={makePin} className="min-h-10 px-3 rounded-xl bg-[#1FA855] text-white font-bold text-sm disabled:opacity-50">
        {status ? "New PIN" : "Send PIN"}
      </button>
    </section>
  );
}
