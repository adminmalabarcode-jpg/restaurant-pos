"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, Lock, ReceiptText, Settings2, Users } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { money, timeAgo } from "@/lib/format";
import { deviceName } from "@/lib/support";

type Snap = {
  access_until: string | null;
  business: { name: string; type: string; status: string; valid_until: string | null; country: string; phone: string | null; created_at: string } | null;
  activity: { last_bill_at: string | null; bills_today: number; bills_7d: number; staff_active: number };
  errors: { at: string; page: string; message: string; detail: string; agent: string }[];
  settings?: Record<string, unknown>;
  staff?: { name: string; email: string | null; role: string; title: string | null; active: boolean; perms: string[] | null }[];
  bills?: { bill_no: number | null; token_no: number | null; order_type: string; status: string; total: number; created_at: string; settled_at: string | null; bill_printed_at: string | null }[];
};

const Box = ({ icon: Icon, title, children }: { icon: typeof Activity; title: string; children: React.ReactNode }) => (
  <section className="bg-white rounded-[20px] p-4 flex flex-col gap-2">
    <h3 className="flex items-center gap-2 text-sm font-bold">
      <Icon size={15} className="text-[#c2410c]" aria-hidden /> {title}
    </h3>
    {children}
  </section>
);

/** Settings that are simple on/off or short values, shown as a readable list. */
function settingRows(s: Record<string, unknown>) {
  return Object.entries(s)
    .filter(([k, v]) => !["updated_at", "created_at"].includes(k) && (typeof v === "boolean" || typeof v === "number" || (typeof v === "string" && v.length <= 60)))
    .sort(([a], [b]) => a.localeCompare(b));
}

/** What support can see about a business: activity and app errors always, setup and bills only while the business allows it. */
export function Snapshot({ restaurantId }: { restaurantId: string }) {
  const supabase = supabaseBrowser();
  const [snap, setSnap] = useState<Snap | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<number | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_support_snapshot", { p_rid: restaurantId });
    if (error) setErr(error.message);
    else setSnap(data as Snap);
  }, [supabase, restaurantId]);

  useEffect(() => {
    setSnap(null);
    load();
  }, [load]);

  if (err) return <p className="text-sm text-[#B42318]">{err}</p>;
  if (!snap) return <p className="text-sm text-muted">Loading business details…</p>;
  const a = snap.activity;

  return (
    <div className="flex flex-col gap-3">
      <Box icon={Activity} title="Activity">
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <div>
            <dt className="text-xs text-muted">Last bill</dt>
            <dd className="font-semibold">{a.last_bill_at ? timeAgo(a.last_bill_at) : "Never"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Bills today / 7 days</dt>
            <dd className="font-semibold">
              {a.bills_today} / {a.bills_7d}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Active logins</dt>
            <dd className="font-semibold">{a.staff_active}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Plan</dt>
            <dd className="font-semibold capitalize">
              {snap.business?.status}
              {snap.business?.valid_until ? ` · till ${new Date(snap.business.valid_until).toLocaleDateString("en-IN")}` : ""}
            </dd>
          </div>
        </dl>
      </Box>

      <Box icon={AlertTriangle} title={`App errors (${snap.errors.length})`}>
        {snap.errors.length === 0 ? (
          <p className="text-sm text-muted">No errors recorded in the last 30 days.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-sand text-sm">
            {snap.errors.map((e, i) => (
              <li key={i} className="py-2">
                <button onClick={() => setOpen(open === i ? null : i)} className="w-full text-left" aria-expanded={open === i}>
                  <span className="block font-semibold break-words">{e.message}</span>
                  <span className="block text-xs text-muted">
                    {e.page} · {deviceName(e.agent)} · {timeAgo(e.at)}
                  </span>
                </button>
                {open === i && e.detail && <pre className="mt-2 text-[11px] bg-sand rounded-xl p-2 overflow-auto max-h-48 whitespace-pre-wrap">{e.detail}</pre>}
              </li>
            ))}
          </ul>
        )}
      </Box>

      {!snap.access_until ? (
        <div className="rounded-[20px] bg-[#F4F2EE] p-4 text-sm flex gap-3">
          <Lock size={18} className="shrink-0 mt-0.5 text-muted" aria-hidden />
          <span>
            Settings, staff and bills are hidden. Ask the business to open <strong>Help and support</strong> and tap <strong>Give access for 24 hours</strong>.
          </span>
        </div>
      ) : (
        <>
          <p className="text-xs font-semibold text-[#16743A] bg-[#E7F6EC] rounded-full px-3 py-1.5 self-start">
            Access given until {new Date(snap.access_until).toLocaleString("en-IN", { weekday: "short", hour: "numeric", minute: "2-digit" })} · every look is logged
          </p>
          <Box icon={ReceiptText} title="Recent bills">
            {snap.bills && snap.bills.length > 0 ? (
              <div className="overflow-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted text-left">
                    <tr>
                      <th className="py-1 pr-2 font-semibold">Bill</th>
                      <th className="py-1 pr-2 font-semibold">Type</th>
                      <th className="py-1 pr-2 font-semibold">Status</th>
                      <th className="py-1 pr-2 font-semibold text-right">Total</th>
                      <th className="py-1 font-semibold">When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snap.bills.map((b, i) => (
                      <tr key={i} className="border-t border-sand">
                        <td className="py-1.5 pr-2 font-semibold">{b.bill_no ?? (b.token_no ? `T${b.token_no}` : "—")}</td>
                        <td className="py-1.5 pr-2 capitalize">{b.order_type.replace("_", " ")}</td>
                        <td className="py-1.5 pr-2 capitalize">
                          {b.status}
                          {b.bill_printed_at ? " · printed" : ""}
                        </td>
                        <td className="py-1.5 pr-2 text-right">{money(b.total)}</td>
                        <td className="py-1.5 whitespace-nowrap text-muted">{timeAgo(b.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-muted">No bills yet.</p>
            )}
          </Box>
          <Box icon={Users} title="Staff">
            <ul className="flex flex-col gap-1.5 text-sm">
              {(snap.staff ?? []).map((s, i) => (
                <li key={i} className="flex flex-wrap items-center gap-x-2">
                  <span className="font-semibold">{s.name || s.email || "Unnamed"}</span>
                  <span className="text-xs text-muted">
                    {s.title || s.role}
                    {s.email ? ` · ${s.email.replace("@phone.malabarcode.invalid", " (mobile)")}` : ""}
                  </span>
                  {!s.active && <span className="text-[11px] font-bold text-[#B42318]">turned off</span>}
                  {s.role !== "owner" && s.perms && <span className="basis-full text-[11px] text-muted">Rights: {s.perms.join(", ") || "none"}</span>}
                </li>
              ))}
            </ul>
          </Box>
          {snap.settings && (
            <Box icon={Settings2} title="Settings">
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs">
                {settingRows(snap.settings).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-2 border-b border-sand py-1">
                    <dt className="text-muted">{k.replace(/_/g, " ")}</dt>
                    <dd className={`font-semibold text-right ${v === true ? "text-[#16743A]" : v === false ? "text-muted" : ""}`}>{v === true ? "On" : v === false ? "Off" : String(v)}</dd>
                  </div>
                ))}
              </dl>
            </Box>
          )}
        </>
      )}
    </div>
  );
}
