"use client";

import { useState } from "react";
import { Copy, MessageCircle } from "lucide-react";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText } from "@/lib/format";

/**
 * Owner Settings → Your login page. Shown only when the Control Center has switched on
 * the own-login-page add-on for this business. Logo and colour come from "Colours and logo".
 */
export function LoginPageCard({ editable }: { editable: boolean }) {
  const { restaurant, settings, updateSettings } = useStaff();
  const { toast } = useNotify();
  const [welcome, setWelcome] = useState(settings.login_welcome ?? "");
  const [busy, setBusy] = useState(false);
  const slug = restaurant.booking_slug;
  if (restaurant.allowed_modules?.own_login !== true || !slug) return null;

  const link = typeof window !== "undefined" ? `${window.location.origin}/${slug}` : `/${slug}`;
  const share = `https://wa.me/?text=${encodeURIComponent(`Sign in to ${restaurant.name} here: ${link}`)}`;
  const changed = welcome.trim() !== (settings.login_welcome ?? "").trim();

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      toast("Link copied");
    } catch {
      toast("Could not copy. Select the link and copy it.", "error");
    }
  }

  async function save() {
    setBusy(true);
    try {
      await updateSettings({ login_welcome: welcome.trim() || null });
      toast("Login page saved");
    } catch (err) {
      toast(errorText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="bg-white rounded-[24px] p-5 flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-bold">Your login page</h2>
        <p className="text-sm text-muted">Your staff sign in on a page with your name, logo and colour.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-sand px-3 py-2.5">
        <span className="font-mono text-sm break-all flex-1 min-w-[200px]">{link}</span>
        <button type="button" onClick={copy} className="min-h-10 px-4 rounded-full border border-line bg-white text-sm font-bold inline-flex items-center gap-1.5">
          <Copy size={15} aria-hidden /> Copy link
        </button>
        <a href={share} target="_blank" rel="noopener noreferrer" className="min-h-10 px-4 rounded-full bg-[#25603f] text-white text-sm font-bold inline-flex items-center gap-1.5">
          <MessageCircle size={15} aria-hidden /> Share on WhatsApp
        </a>
      </div>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Welcome line
        <input
          value={welcome}
          onChange={(e) => setWelcome(e.target.value.slice(0, 80))}
          maxLength={80}
          disabled={!editable}
          placeholder="Good to see you. Sign in to start billing."
          className="min-h-12 border border-line rounded-2xl px-4 font-normal text-base"
        />
        <span className="text-xs font-normal text-muted">Up to 80 characters. Shown under your name.</span>
      </label>
      <p className="text-xs text-muted">The logo and colour are the ones in Colours and logo above, so your app and your login page match. You are signed in, so the link opens your app here; open it on a staff phone to see the page.</p>
      <div className="flex flex-wrap gap-2 justify-end">
        {editable && (
          <button type="button" onClick={save} disabled={!changed || busy} className="min-h-11 px-5 rounded-full bg-brand text-white font-bold text-sm disabled:opacity-50">
            {busy ? "Saving…" : "Save"}
          </button>
        )}
      </div>
    </section>
  );
}
