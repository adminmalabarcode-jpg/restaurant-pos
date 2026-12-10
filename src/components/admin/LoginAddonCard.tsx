"use client";

import { Copy, ExternalLink, Puzzle } from "lucide-react";
import { useNotify } from "@/components/Notify";
import { Card, CardTitle, Switch, featureIcon } from "@/components/admin/ui";
import { useLoginPath } from "@/components/admin/PeoplePanel";
import type { Biz } from "@/lib/admin";

/**
 * Control Center → one business → Add-ons. Extras switched on one business at a time;
 * the owner never sees an add-on that is off.
 */
export function AddonsCard({ biz, busy, onToggle }: { biz: Biz; busy: boolean; onToggle: (on: boolean) => void }) {
  const { toast } = useNotify();
  const on = biz.allowed_modules.own_login === true;
  const path = useLoginPath(biz.id, on);
  const link = typeof window !== "undefined" && path !== "/login" ? `${window.location.origin}${path}` : "";
  const I = featureIcon("own_login");

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      toast("Link copied");
    } catch {
      toast("Could not copy. Select the link and copy it.", "error");
    }
  }

  return (
    <Card>
      <CardTitle icon={Puzzle}>Add-ons</CardTitle>
      <ul className="divide-y divide-slate-100 border-t border-slate-100">
        <li className="flex flex-col gap-3 px-5 py-3">
          <div className="flex items-center gap-3">
            <span className={`size-9 rounded-xl grid place-items-center ${on ? "bg-[#fff1e6] text-[#c2410c]" : "bg-slate-100 text-slate-400"}`}>
              <I size={18} aria-hidden />
            </span>
            <span className="flex-1">
              <span className="block text-sm font-semibold text-slate-900">Own login page</span>
              <span className="block text-xs text-slate-500">The business&apos;s name, logo and colour on its own sign-in link</span>
            </span>
            <Switch on={on} disabled={busy} label="Own login page" onChange={() => onToggle(!on)} />
          </div>
          {on && link && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[#f7f7f5] px-3 py-2.5">
              <span className="font-mono text-[13px] text-slate-900 break-all flex-1 min-w-[200px]">{link}</span>
              <button type="button" onClick={copy} className="min-h-9 px-3 rounded-full border border-slate-200 bg-white text-xs font-bold inline-flex items-center gap-1.5">
                <Copy size={14} aria-hidden /> Copy
              </button>
              <a href={link} target="_blank" rel="noopener noreferrer" className="min-h-9 px-3 rounded-full bg-[#161616] text-white text-xs font-bold inline-flex items-center gap-1.5">
                <ExternalLink size={14} aria-hidden /> Preview
              </a>
            </div>
          )}
        </li>
      </ul>
      <p className="px-5 py-3 text-xs text-slate-500 border-t border-slate-100">
        Logo, colour and welcome line are set by the owner in Settings. Turned off later, the link opens the common Malabar Code sign-in, so no one is locked out.
      </p>
    </Card>
  );
}
