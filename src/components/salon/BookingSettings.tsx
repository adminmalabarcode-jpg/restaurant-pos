"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Globe, Plus, QrCode, Share2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText } from "@/lib/format";
import { WEEKDAYS, slugify } from "@/lib/salon";
import type { BookingSettings, Stylist } from "@/lib/types";
import { StylistAvatar } from "@/components/salon/StylistAvatar";

/** Settings → stylists and the public booking page. Shown when Appointments is on. */
export function BookingSettingsCard({ editable }: { editable: boolean }) {
  const supabase = supabaseBrowser();
  const { restaurant, settings, updateSettings, reloadRestaurant } = useStaff();
  const { toast } = useNotify();
  const [stylists, setStylists] = useState<Stylist[]>([]);
  const [newName, setNewName] = useState("");
  const [b, setB] = useState<BookingSettings>(settings.booking);
  const [slug, setSlug] = useState(restaurant.booking_slug ?? slugify(restaurant.name));
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.from("stylists").select("*").eq("restaurant_id", restaurant.id).order("sort").order("name");
    setStylists((data ?? []) as Stylist[]);
  }, [supabase, restaurant.id]);
  useEffect(() => {
    load();
  }, [load]);

  async function addStylist() {
    const name = newName.trim();
    if (!name) return;
    const { error } = await supabase.from("stylists").insert({ restaurant_id: restaurant.id, name, sort: stylists.length + 1 });
    if (error) return toast(errorText(error), "error");
    setNewName("");
    load();
  }
  async function patchStylist(s: Stylist, patch: Partial<Stylist>) {
    setStylists((l) => l.map((x) => (x.id === s.id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from("stylists").update(patch).eq("id", s.id);
    if (error) {
      toast(errorText(error), "error");
      load();
    }
  }

  async function uploadPhoto(s: Stylist, file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast("Choose a photo.", "error");
    if (file.size > 5 * 1024 * 1024) return toast("Photo is too big. Use one under 5 MB.", "error");
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    const path = `${restaurant.id}/stylists/${s.id}-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("menu-images").upload(path, file, { upsert: false, contentType: file.type });
    if (error) return toast(errorText(error), "error");
    const url = supabase.storage.from("menu-images").getPublicUrl(path).data.publicUrl;
    await patchStylist(s, { photo_url: url });
    toast(`Photo added for ${s.name}`);
  }

  const link = typeof window !== "undefined" && restaurant.booking_slug ? `${window.location.origin}/book/${restaurant.booking_slug}` : "";

  async function save() {
    const s = slugify(slug);
    if (s.length < 3) return toast("The link name needs at least 3 letters.", "error");
    if (b.close <= b.open) return toast("Closing time must be after opening time.", "error");
    setBusy(true);
    try {
      if (s !== restaurant.booking_slug) {
        const { error } = await supabase.from("restaurants").update({ booking_slug: s }).eq("id", restaurant.id);
        if (error) throw error.code === "23505" ? new Error("That link name is taken. Try another.") : error;
        await reloadRestaurant();
      }
      await updateSettings({ booking: b });
      setSlug(s);
      toast(b.online ? "Booking page is on" : "Booking settings saved");
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      toast("Link copied");
    } catch {
      toast(link, "info");
    }
  }

  const input = "min-h-11 rounded-xl border border-line px-3 font-normal bg-white disabled:bg-sand";

  return (
    <>
      <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-3">
        <h2 className="text-xs font-bold tracking-wider text-muted">STYLISTS</h2>
        <p className="text-sm text-muted -mt-2">Each stylist gets a column on the calendar. Tap the circle to add a photo; clients see it when they book. Stylists do not need a login.</p>
        <ul className="flex flex-col divide-y divide-line">
          {stylists.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 py-2">
              <label className={`relative ${editable ? "cursor-pointer" : ""}`} title={editable ? "Change photo" : undefined}>
                <StylistAvatar name={s.name} photo={s.photo_url} size={44} />
                {editable && (
                  <>
                    <span className="absolute -bottom-1 -right-1 size-5 rounded-full bg-ink text-white grid place-items-center text-[11px] font-bold" aria-hidden>+</span>
                    <input type="file" accept="image/*" className="sr-only" aria-label={`Photo of ${s.name}`} onChange={(e) => uploadPhoto(s, e.target.files?.[0])} />
                  </>
                )}
              </label>
              <input
                aria-label="Stylist name"
                defaultValue={s.name}
                disabled={!editable}
                onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== s.name && patchStylist(s, { name: e.target.value.trim() })}
                className={`${input} flex-1 min-w-32 ${s.active ? "" : "text-muted line-through"}`}
              />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" disabled={!editable || !s.active} checked={s.online && s.active} onChange={(e) => patchStylist(s, { online: e.target.checked })} className="size-5 accent-brand" />
                Online
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" disabled={!editable} checked={s.active} onChange={(e) => patchStylist(s, { active: e.target.checked })} className="size-5 accent-brand" />
                Working
              </label>
            </li>
          ))}
        </ul>
        {editable && (
          <div className="flex gap-2">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addStylist()} placeholder="New stylist name" className={`${input} flex-1`} />
            <button onClick={addStylist} className="min-h-11 px-4 rounded-xl bg-ink text-white font-semibold flex items-center gap-1.5">
              <Plus size={16} aria-hidden /> Add
            </button>
          </div>
        )}
      </section>

      <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xs font-bold tracking-wider text-muted">ONLINE BOOKING</h2>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" disabled={!editable} checked={b.online} onChange={(e) => setB({ ...b, online: e.target.checked })} className="size-5 accent-brand" />
            Clients can book online
          </label>
        </div>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Your booking link
          <span className="flex items-center rounded-xl border border-line overflow-hidden">
            <span className="px-3 text-muted font-normal text-sm whitespace-nowrap">…/book/</span>
            <input value={slug} disabled={!editable} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} className="flex-1 min-w-0 min-h-11 pr-3 font-normal outline-none" />
          </span>
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Opens
            <input type="time" value={b.open} disabled={!editable} onChange={(e) => setB({ ...b, open: e.target.value })} className={input} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Closes
            <input type="time" value={b.close} disabled={!editable} onChange={(e) => setB({ ...b, close: e.target.value })} className={input} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Time steps
            <select value={b.slot} disabled={!editable} onChange={(e) => setB({ ...b, slot: Number(e.target.value) })} className={input}>
              {[10, 15, 20, 30, 60].map((m) => <option key={m} value={m}>Every {m} min</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Book at least
            <select value={b.lead_min} disabled={!editable} onChange={(e) => setB({ ...b, lead_min: Number(e.target.value) })} className={input}>
              {[[0, "Any time"], [30, "30 min ahead"], [60, "1 hour ahead"], [120, "2 hours ahead"], [240, "4 hours ahead"], [1440, "1 day ahead"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">Closed on</span>
          <div className="flex flex-wrap gap-2">
            {WEEKDAYS.map((d, i) => {
              const off = b.days_off.includes(i);
              return (
                <button key={d} type="button" disabled={!editable} aria-pressed={off} onClick={() => setB({ ...b, days_off: off ? b.days_off.filter((x) => x !== i) : [...b.days_off, i] })} className={`min-h-10 px-3.5 rounded-full text-sm font-bold ${off ? "bg-ink text-white" : "bg-track"}`}>
                  {d}
                </button>
              );
            })}
          </div>
        </div>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Note on the booking page (optional)
          <input value={b.note ?? ""} disabled={!editable} maxLength={160} placeholder="e.g. Please come 5 minutes early" onChange={(e) => setB({ ...b, note: e.target.value || null })} className={input} />
        </label>
        {editable && (
          <button disabled={busy} onClick={save} className="min-h-11 rounded-xl bg-brand text-white font-semibold disabled:opacity-50">
            {busy ? "Saving…" : "Save booking settings"}
          </button>
        )}
        {link && settings.booking.online && (
          <div className="rounded-2xl bg-brand-soft p-3 flex flex-wrap items-center gap-2">
            <Globe size={18} className="text-brand" aria-hidden />
            <a href={link} target="_blank" rel="noreferrer" className="flex-1 min-w-0 truncate text-sm font-semibold text-brand underline">{link}</a>
            <button onClick={copy} className="min-h-10 px-3 rounded-xl bg-white font-bold text-sm flex items-center gap-1.5">
              <Copy size={15} aria-hidden /> Copy
            </button>
            <a href="/print/poster" target="_blank" rel="noreferrer" className="min-h-10 px-3 rounded-xl bg-white font-bold text-sm flex items-center gap-1.5">
              <QrCode size={15} aria-hidden /> QR poster
            </a>
            <a href={`https://wa.me/?text=${encodeURIComponent(`Book your visit at ${restaurant.name}: ${link}`)}`} target="_blank" rel="noreferrer" className="min-h-10 px-3 rounded-xl bg-white font-bold text-sm flex items-center gap-1.5">
              <Share2 size={15} aria-hidden /> Share
            </a>
          </div>
        )}
        <p className="text-xs text-muted">Only services with a time (Services page) and stylists marked Online show on the booking page.</p>
      </section>
    </>
  );
}
