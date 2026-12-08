"use client";

import { useState } from "react";
import { Copy, Globe } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText } from "@/lib/format";
import { slugify } from "@/lib/salon";
import { clinicOf } from "@/lib/clinic";

/** Settings → the clinic's public booking page. Doctors' timings come from Doctors. */
export function ClinicBookingCard({ editable }: { editable: boolean }) {
  const { restaurant, settings, updateSettings, reloadRestaurant } = useStaff();
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [online, setOnline] = useState(Boolean(settings.booking?.online));
  const [maxDays, setMaxDays] = useState(String(settings.booking?.max_days ?? 14));
  const [slug, setSlug] = useState(restaurant.booking_slug ?? slugify(restaurant.name));
  const [busy, setBusy] = useState(false);
  const allowed = Boolean(clinicOf(settings).addons.booking);
  const link = typeof window !== "undefined" && restaurant.booking_slug ? `${window.location.origin}/visit/${restaurant.booking_slug}` : "";

  async function save() {
    const s = slugify(slug);
    if (s.length < 3) return toast("The link name needs at least 3 letters.", "error");
    const days = Number(maxDays);
    if (!Number.isInteger(days) || days < 1 || days > 60) return toast("Days ahead must be 1 to 60.", "error");
    setBusy(true);
    try {
      if (s !== restaurant.booking_slug) {
        const { error } = await supabase.from("restaurants").update({ booking_slug: s }).eq("id", restaurant.id);
        if (error) throw error.code === "23505" ? new Error("That link name is taken. Try another.") : error;
        await reloadRestaurant();
      }
      await updateSettings({ booking: { ...settings.booking, online, max_days: days } });
      setSlug(s);
      toast(online ? "Booking page is on" : "Booking settings saved");
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="bg-white rounded-[24px] p-4 flex flex-col gap-3">
      <h2 className="text-xs font-bold tracking-wider text-muted">ONLINE BOOKING</h2>
      {!allowed ? (
        <p className="text-sm text-muted">Online booking is not part of your plan yet. Ask your software provider to switch it on.</p>
      ) : (
        <>
          <label className="flex items-center justify-between gap-3 text-sm font-semibold">
            Patients can book online
            <input type="checkbox" checked={online} disabled={!editable} onChange={(e) => setOnline(e.target.checked)} className="size-5 accent-brand" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-sm font-semibold">Link name<input value={slug} disabled={!editable} onChange={(e) => setSlug(e.target.value)} className="min-h-11 rounded-xl border border-line px-3 font-normal" /></label>
            <label className="flex flex-col gap-1 text-sm font-semibold">Days ahead<input value={maxDays} disabled={!editable} inputMode="numeric" onChange={(e) => setMaxDays(e.target.value)} className="min-h-11 rounded-xl border border-line px-3 font-normal" /></label>
          </div>
          <p className="text-xs text-muted">Timings and which doctors show come from Doctors.</p>
          {link && (
            <div className="flex items-center gap-2 rounded-xl bg-sand px-3 py-2 text-sm">
              <Globe size={16} className="text-muted shrink-0" aria-hidden />
              <a href={link} target="_blank" rel="noreferrer" className="flex-1 truncate font-semibold text-brand">{link}</a>
              <button aria-label="Copy link" onClick={() => navigator.clipboard?.writeText(link).then(() => toast("Link copied"))} className="size-9 grid place-items-center rounded-lg hover:bg-white"><Copy size={16} /></button>
            </div>
          )}
          {editable && <button onClick={save} disabled={busy} className="min-h-11 rounded-xl bg-brand text-white font-bold disabled:opacity-60">{busy ? "Saving…" : "Save"}</button>}
        </>
      )}
    </section>
  );
}
