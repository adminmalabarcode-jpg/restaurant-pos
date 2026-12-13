"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarCheck, MessageCircle, Phone, Plus, Search, Sparkles, Trophy, UserPlus } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useAdmin } from "@/components/admin/AdminContext";
import { PageHeader, StatCard, btnPrimary, inputCls } from "@/components/admin/ui";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { errorText, timeAgo } from "@/lib/format";

type Lead = {
  id: string; created_at: string; updated_at: string; name: string; business_name: string; phone: string; city: string;
  business_type: string; source: string; status: Status; message: string; notes: string; next_follow_up: string | null;
  demo_at: string | null; assigned_to: string | null; restaurant_id: string | null; lost_reason: string;
};
type Status = "new" | "contacted" | "demo_booked" | "demo_done" | "trial" | "won" | "lost";

const STATUSES: { key: Status; label: string; cls: string }[] = [
  { key: "new", label: "New", cls: "bg-[#FFF4E5] text-[#8A4B07]" },
  { key: "contacted", label: "Contacted", cls: "bg-[#E8F0FE] text-[#1A4DB3]" },
  { key: "demo_booked", label: "Demo booked", cls: "bg-[#F1EBFF] text-[#5B3BB5]" },
  { key: "demo_done", label: "Demo done", cls: "bg-[#E6F6F7] text-[#0E6B73]" },
  { key: "trial", label: "On trial", cls: "bg-[#FFF8DB] text-[#5C4A06]" },
  { key: "won", label: "Won", cls: "bg-[#E7F6EC] text-[#16743A]" },
  { key: "lost", label: "Lost", cls: "bg-[#F1F1EF] text-[#5c5c5c]" },
];
const SOURCES = [
  ["website", "Website"], ["instagram", "Instagram"], ["whatsapp", "WhatsApp"], ["referral", "Referral"], ["call", "Phone call"], ["walk_in", "Walk-in"], ["other", "Other"],
] as const;
const TYPES = [
  ["", "Not known"], ["restaurant", "Restaurant"], ["retail", "Shop"], ["salon", "Salon"], ["lodge", "Lodge"], ["clinic", "Clinic"], ["other", "Other"],
] as const;
const statusOf = (k: string) => STATUSES.find((s) => s.key === k) ?? STATUSES[0]!;
const today = () => new Date().toLocaleDateString("en-CA");
const wa = (phone: string, name: string) => {
  let d = phone.replace(/\D/g, "");
  if (d.length === 10) d = "91" + d;
  return `https://wa.me/${d}?text=${encodeURIComponent(`Hi ${name || ""}, this is Malabar Code. Thanks for your interest — when can we show you a free demo?`.replace("Hi ,", "Hi,"))}`;
};

export default function LeadsPage() {
  const supabase = supabaseBrowser();
  const { role } = useAdmin();
  const { toast } = useNotify();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [filter, setFilter] = useState<"open" | "due" | Status | "all">("open");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Partial<Lead> | null>(null);
  const canEdit = role === "owner" || role === "sales";

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("leads").select("*").order("created_at", { ascending: false }).limit(1000);
    if (error) toast(errorText(error), "error");
    setLeads((data ?? []) as Lead[]);
  }, [supabase, toast]);
  useEffect(() => {
    load();
  }, [load]);

  const t = today();
  const counts = useMemo(() => {
    const open = leads.filter((l) => !["won", "lost"].includes(l.status));
    const monthAgo = Date.now() - 30 * 86_400_000;
    const recent = leads.filter((l) => new Date(l.created_at).getTime() > monthAgo);
    return {
      open: open.length,
      due: open.filter((l) => l.next_follow_up && l.next_follow_up <= t).length,
      fresh: leads.filter((l) => l.status === "new").length,
      won30: recent.filter((l) => l.status === "won").length,
      recent: recent.length,
    };
  }, [leads, t]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return leads
      .filter((l) =>
        filter === "all" ? true : filter === "open" ? !["won", "lost"].includes(l.status) : filter === "due" ? !["won", "lost"].includes(l.status) && Boolean(l.next_follow_up && l.next_follow_up <= t) : l.status === filter,
      )
      .filter((l) => !s || [l.name, l.business_name, l.phone, l.city].some((x) => x.toLowerCase().includes(s)))
      .sort((a, b) => (filter === "due" ? (a.next_follow_up ?? "").localeCompare(b.next_follow_up ?? "") : 0));
  }, [leads, filter, q, t]);

  async function quickStatus(l: Lead, status: Status) {
    const { error } = await supabase.rpc("admin_save_lead", { p_id: l.id, p_lead: { status } });
    if (error) return toast(errorText(error), "error");
    load();
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageHeader title="Leads" subtitle="Demo requests from the website, Instagram, WhatsApp and referrals." />
        {canEdit && (
          <button onClick={() => setEdit({ status: "new", source: "instagram", next_follow_up: today() })} className={btnPrimary}>
            <Plus size={16} aria-hidden /> Add lead
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Sparkles} label="New, not called" value={String(counts.fresh)} sub="Call them first" tone="amber" />
        <StatCard icon={CalendarCheck} label="Follow up today" value={String(counts.due)} sub="Due or overdue" tone="rose" />
        <StatCard icon={UserPlus} label="Open leads" value={String(counts.open)} sub={`${counts.recent} came in 30 days`} tone="indigo" />
        <StatCard icon={Trophy} label="Won (30 days)" value={String(counts.won30)} sub="Became customers" tone="emerald" />
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <div className="flex gap-1 p-1 rounded-2xl bg-white overflow-x-auto max-w-full">
          {([["open", "Open"], ["due", `Follow up · ${counts.due}`], ...STATUSES.map((s) => [s.key, s.label]), ["all", "All"]] as [string, string][]).map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k as typeof filter)} className={`whitespace-nowrap min-h-10 px-3 rounded-xl text-sm font-bold ${filter === k ? "bg-[#161616] text-white" : "text-muted"}`}>
              {l}
            </button>
          ))}
        </div>
        <label className="flex-1 min-w-56 flex items-center gap-2 bg-white rounded-full px-4 min-h-11">
          <Search size={16} className="text-muted" aria-hidden />
          <span className="sr-only">Search leads</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, business, phone or town" className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
        </label>
      </div>

      {shown.length === 0 ? (
        <p className="bg-white rounded-[24px] p-8 text-center text-muted">No leads here.</p>
      ) : (
        <ul className="bg-white rounded-[24px] divide-y divide-sand overflow-hidden">
          {shown.map((l) => {
            const st = statusOf(l.status);
            const overdue = l.next_follow_up && l.next_follow_up <= t && !["won", "lost"].includes(l.status);
            return (
              <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <button onClick={() => setEdit(l)} className="flex-1 min-w-56 text-left">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{l.business_name || l.name || l.phone}</span>
                    <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 ${st.cls}`}>{st.label}</span>
                    {overdue && <span className="text-[10px] font-bold rounded-full px-2 py-0.5 bg-[#FDECEA] text-[#B42318]">Follow up {l.next_follow_up === t ? "today" : "overdue"}</span>}
                  </span>
                  <span className="block text-xs text-muted truncate">
                    {[l.business_name ? l.name : "", l.phone, l.city, TYPES.find((x) => x[0] === l.business_type)?.[1], SOURCES.find((x) => x[0] === l.source)?.[1], timeAgo(l.created_at)]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {(l.notes || l.message) && <span className="block text-xs text-ink/80 truncate">{l.notes || l.message}</span>}
                </button>
                <span className="flex gap-2 items-center">
                  {l.phone && (
                    <>
                      <a href={wa(l.phone, l.name)} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${l.name || l.phone}`} className="size-10 rounded-full bg-[#E7F6EC] text-[#16743A] grid place-items-center">
                        <MessageCircle size={16} />
                      </a>
                      <a href={`tel:${l.phone}`} aria-label={`Call ${l.name || l.phone}`} className="size-10 rounded-full bg-sand grid place-items-center">
                        <Phone size={16} />
                      </a>
                    </>
                  )}
                  {canEdit && (
                    <select aria-label="Stage" value={l.status} onChange={(e) => quickStatus(l, e.target.value as Status)} className="h-10 rounded-full bg-sand px-3 text-sm font-bold">
                      {STATUSES.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {edit && <LeadSheet lead={edit} canEdit={canEdit} isOwner={role === "owner"} onClose={() => setEdit(null)} onDone={load} />}
    </div>
  );
}

function LeadSheet({ lead, canEdit, isOwner, onClose, onDone }: { lead: Partial<Lead>; canEdit: boolean; isOwner: boolean; onClose: () => void; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [f, setF] = useState({
    name: lead.name ?? "",
    business_name: lead.business_name ?? "",
    phone: lead.phone ?? "",
    city: lead.city ?? "",
    business_type: lead.business_type ?? "",
    source: lead.source ?? "instagram",
    status: (lead.status ?? "new") as Status,
    notes: lead.notes ?? "",
    next_follow_up: lead.next_follow_up ?? "",
    demo_at: lead.demo_at ? new Date(lead.demo_at).toISOString().slice(0, 16) : "",
    lost_reason: lead.lost_reason ?? "",
  });
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.rpc("admin_save_lead", {
      p_id: lead.id ?? null,
      p_lead: { ...f, demo_at: f.demo_at ? new Date(f.demo_at).toISOString() : "" },
    });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast("Lead saved");
    onDone();
    onClose();
  }
  async function remove() {
    if (!lead.id) return;
    const { error } = await supabase.rpc("admin_delete_lead", { p_id: lead.id });
    if (error) return toast(errorText(error), "error");
    onDone();
    onClose();
  }

  const field = (label: string, el: React.ReactNode, wide = false) => (
    <label className={`flex flex-col gap-1 text-sm font-semibold ${wide ? "sm:col-span-2" : ""}`}>
      {label}
      {el}
    </label>
  );

  return (
    <Sheet title={lead.id ? lead.business_name || lead.name || "Lead" : "Add lead"} onClose={onClose}>
      <form onSubmit={save} className="flex flex-col gap-3">
        {lead.message && <p className="rounded-2xl bg-sand p-3 text-sm whitespace-pre-wrap">“{lead.message}”</p>}
        <fieldset disabled={!canEdit} className="grid sm:grid-cols-2 gap-3">
          {field("Person's name", <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputCls} />)}
          {field("Business name", <input value={f.business_name} onChange={(e) => setF({ ...f, business_name: e.target.value })} className={inputCls} />)}
          {field("Phone / WhatsApp", <input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" className={inputCls} />)}
          {field("Town / city", <input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} className={inputCls} />)}
          {field(
            "Business type",
            <select value={f.business_type} onChange={(e) => setF({ ...f, business_type: e.target.value })} className={inputCls}>
              {TYPES.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>,
          )}
          {field(
            "Came from",
            <select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} className={inputCls}>
              {SOURCES.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>,
          )}
          {field(
            "Stage",
            <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Status })} className={inputCls}>
              {STATUSES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>,
          )}
          {field("Next follow-up", <input type="date" value={f.next_follow_up} onChange={(e) => setF({ ...f, next_follow_up: e.target.value })} className={inputCls} />)}
          {field("Demo on", <input type="datetime-local" value={f.demo_at} onChange={(e) => setF({ ...f, demo_at: e.target.value })} className={inputCls} />)}
          {f.status === "lost" && field("Why lost", <input value={f.lost_reason} onChange={(e) => setF({ ...f, lost_reason: e.target.value })} placeholder="Price, chose another app…" className={inputCls} />)}
          {field("Notes", <textarea rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className={inputCls + " py-2"} />, true)}
        </fieldset>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <button disabled={busy} className={btnPrimary}>
              {busy ? "Saving…" : "Save lead"}
            </button>
            {lead.id && ["demo_done", "trial", "won"].includes(f.status) && (
              <Link href="/admin/businesses/new" className="min-h-11 px-5 rounded-full bg-sand font-bold grid place-items-center text-sm">
                Create their business
              </Link>
            )}
            {lead.id && isOwner && (
              <button type="button" onClick={remove} className="min-h-11 px-4 rounded-full text-[#B42318] font-bold text-sm ml-auto">
                Delete
              </button>
            )}
          </div>
        )}
      </form>
    </Sheet>
  );
}
