"use client";

import { useState } from "react";
import { FileText, MessageCircle, Printer } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { useNotify } from "@/components/Notify";
import { LAB_STATUS, rangeText, type LabOrder } from "@/lib/lab";

const btnLine = "inline-flex items-center justify-center gap-2 min-h-10 px-3.5 rounded-xl font-bold text-sm bg-white ring-1 ring-line text-ink hover:bg-sand";

export function WhatsAppResult({ r }: { r: LabOrder }) {
  const text = `${r.name} result for ${r.patient?.name ?? "you"}:\n${r.results.map((x) => `${x.name}: ${x.value}${x.unit ? ` ${x.unit}` : ""}${x.flag ? ` (${x.flag})` : ""}`).join("\n")}${r.note ? `\n${r.note}` : ""}`;
  const phone = (r.patient?.phone ?? "").replace(/\D/g, "");
  return (
    <a href={`https://wa.me/${phone.length === 10 ? `91${phone}` : phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className={btnLine} aria-label="Send result on WhatsApp">
      <MessageCircle size={15} aria-hidden />
    </a>
  );
}

/** One lab result: values with HIGH/LOW, attached report, print, and "Seen" for the doctor. */
export function LabResultCard({ r, canSee, onSeen }: { r: LabOrder; canSee?: boolean; onSeen?: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [busy, setBusy] = useState(false);
  async function view() {
    if (!r.file_path) return;
    const w = window.open("", "_blank");
    const { data } = await supabase.storage.from("lab-reports").createSignedUrl(r.file_path, 300);
    if (data?.signedUrl && w) w.location.href = data.signedUrl;
    else w?.close();
  }
  async function seen() {
    setBusy(true);
    const { error } = await supabase.rpc("lab_update", { p_id: r.id, p_patch: { status: "seen" } });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    onSeen?.();
  }
  return (
    <div className="rounded-2xl ring-1 ring-line p-3 flex flex-col gap-2 text-sm">
      <div className="flex items-center gap-2">
        <b className="flex-1">{r.name}</b>
        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${LAB_STATUS[r.status].cls}`}>{LAB_STATUS[r.status].label}</span>
      </div>
      <div className="text-xs text-muted">
        {r.patient ? `${r.patient.name} · ` : ""}
        {new Date(r.result_at ?? r.ordered_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
        {r.where_done === "outside" && r.lab_name ? ` · ${r.lab_name}` : ""}
      </div>
      {r.results.length > 0 && (
        <ul className="flex flex-col gap-0.5">
          {r.results.map((x, i) => (
            <li key={i} className="flex justify-between gap-2">
              <span>{x.name}</span>
              <span className={x.flag ? "font-bold text-[#9b1c1c]" : ""}>
                {x.value}{x.unit ? ` ${x.unit}` : ""} {x.flag && x.flag} <span className="text-muted font-normal text-xs">{rangeText(x)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {r.note && <p className="text-xs text-muted">{r.note}</p>}
      <div className="flex flex-wrap gap-1.5">
        {r.file_path && <button onClick={view} className={btnLine}><FileText size={15} aria-hidden /> Report</button>}
        {(r.status === "result" || r.status === "seen") && <a href={`/print/lab/${r.id}`} target="_blank" rel="noreferrer" className={btnLine} aria-label="Print report"><Printer size={15} /></a>}
        {(r.status === "result" || r.status === "seen") && <WhatsAppResult r={r} />}
        {canSee && r.status === "result" && <button disabled={busy} onClick={seen} className={`${btnLine} bg-[#161616] text-white ring-0`}>Mark seen</button>}
      </div>
    </div>
  );
}
