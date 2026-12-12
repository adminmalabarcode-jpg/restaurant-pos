"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Inbox, LifeBuoy, MessageCircle, Monitor, Phone, Search, ShieldCheck, Star, TriangleAlert, UserRound } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useAdmin } from "@/components/admin/AdminContext";
import { PageHeader, StatCard, TypeIcon } from "@/components/admin/ui";
import { useNotify } from "@/components/Notify";
import { Thread } from "@/components/support/Thread";
import { Snapshot } from "@/components/support/Snapshot";
import { errorText, timeAgo } from "@/lib/format";
import { STATUS, categoryLabel, deviceName, supportWhatsApp, type TicketStatus } from "@/lib/support";
import type { BusinessType } from "@/lib/types";

type Row = {
  id: number;
  restaurant_id: string;
  business: string;
  business_type: BusinessType;
  business_phone: string | null;
  subject: string;
  category: string;
  priority: "normal" | "urgent";
  status: TicketStatus;
  assigned_to: string | null;
  assigned_name: string | null;
  opened_by_name: string;
  unread: boolean;
  messages: number;
  last_body: string | null;
  last_from_support: boolean | null;
  rating: number | null;
  created_at: string;
  updated_at: string;
  access_until: string | null;
};
type Counts = { open: number; unread: number; urgent: number; mine: number; errors_today: number };
type Agent = { user_id: string; name: string; role: string };

const FILTERS: { key: "open" | "waiting" | "resolved" | "all"; label: string }[] = [
  { key: "open", label: "Needs reply" },
  { key: "waiting", label: "Waiting for business" },
  { key: "resolved", label: "Resolved" },
  { key: "all", label: "All" },
];

export default function SupportInbox() {
  const supabase = supabaseBrowser();
  const { role } = useAdmin();
  const { toast } = useNotify();
  const [rows, setRows] = useState<Row[]>([]);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [team, setTeam] = useState<Agent[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("open");
  const [mine, setMine] = useState(false);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const allowed = role === "owner" || role === "support";

  const load = useCallback(async () => {
    const [l, c] = await Promise.all([
      supabase.rpc("admin_support_list", { p_status: filter === "all" ? null : filter, p_rid: null }),
      supabase.rpc("admin_support_counts"),
    ]);
    if (l.error) toast(errorText(l.error), "error");
    setRows((l.data ?? []) as Row[]);
    setCounts((c.data as Counts) ?? null);
    setLoading(false);
  }, [supabase, filter, toast]);

  useEffect(() => {
    if (!allowed) return;
    load();
    const ch = supabase
      .channel("admin-support")
      .on("postgres_changes", { event: "*", schema: "public", table: "support_tickets" }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [supabase, load, allowed]);

  useEffect(() => {
    if (!allowed) return;
    supabase.rpc("admin_support_team").then(({ data }) => setTeam((data ?? []) as Agent[]));
    supabase.auth.getUser().then(({ data }) => setMe(data.user?.id ?? null));
  }, [supabase, allowed]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!mine || r.assigned_to === me) &&
        (!s || r.subject.toLowerCase().includes(s) || r.business.toLowerCase().includes(s) || String(r.id) === s.replace("#", "")),
    );
  }, [rows, mine, me, q]);
  const current = rows.find((r) => r.id === sel) ?? null;

  if (!allowed) {
    return <p className="text-muted">Support requests are handled by the owner and support admins.</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Support" subtitle="Requests from businesses. Replies show in their app under Help and support." />

      {counts && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard icon={Inbox} label="Needs reply" value={String(counts.open)} sub={`${counts.unread} unread`} tone="amber" />
          <StatCard icon={TriangleAlert} label="Urgent" value={String(counts.urgent)} sub="Billing stopped or customers waiting" tone="rose" />
          <StatCard icon={UserRound} label="Assigned to me" value={String(counts.mine)} sub="Open" tone="indigo" />
          <StatCard icon={Monitor} label="App errors (24 h)" value={String(counts.errors_today)} sub="All businesses" tone="sky" />
        </div>
      )}

      <div className="grid lg:grid-cols-[minmax(320px,420px)_1fr] gap-4 items-start">
        {/* List */}
        <section className={`flex flex-col gap-3 ${current ? "hidden lg:flex" : "flex"}`}>
          <div className="flex gap-1 p-1 rounded-2xl bg-white overflow-x-auto">
            {FILTERS.map((f) => (
              <button key={f.key} onClick={() => setFilter(f.key)} className={`whitespace-nowrap flex-1 min-h-10 px-3 rounded-xl text-sm font-bold ${filter === f.key ? "bg-[#161616] text-white" : "text-muted"}`}>
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <label className="flex-1 flex items-center gap-2 bg-white rounded-full px-4 min-h-11">
              <Search size={16} className="text-muted" aria-hidden />
              <span className="sr-only">Search</span>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Business, subject or #number" className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
            </label>
            <button onClick={() => setMine(!mine)} aria-pressed={mine} className={`min-h-11 px-4 rounded-full text-sm font-bold ${mine ? "bg-[#f97316] text-[#161616]" : "bg-white"}`}>
              Mine
            </button>
          </div>

          {loading ? (
            <p className="text-muted text-sm">Loading…</p>
          ) : shown.length === 0 ? (
            <div className="bg-white rounded-[24px] p-8 text-center text-muted flex flex-col items-center gap-2">
              <LifeBuoy size={26} aria-hidden /> Nothing here.
            </div>
          ) : (
            <ul className="bg-white rounded-[24px] divide-y divide-sand overflow-hidden">
              {shown.map((r) => (
                <li key={r.id}>
                  <button onClick={() => setSel(r.id)} className={`w-full text-left flex gap-3 px-4 py-3 ${sel === r.id ? "bg-[#fff1e6]" : "hover:bg-sand/50"}`}>
                    <span className="relative size-10 rounded-full bg-sand grid place-items-center shrink-0">
                      <TypeIcon type={r.business_type} />
                      {r.unread && <span className="absolute -top-0.5 -right-0.5 size-3 rounded-full bg-[#f97316] ring-2 ring-white" aria-label="Unread" />}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-2">
                        <span className={`truncate ${r.unread ? "font-extrabold" : "font-semibold"}`}>{r.business}</span>
                        <span className="ml-auto text-[11px] text-muted whitespace-nowrap">{timeAgo(r.updated_at)}</span>
                      </span>
                      <span className="block text-sm truncate">
                        <span className="text-muted">#{r.id}</span> {r.subject}
                      </span>
                      <span className="block text-xs text-muted truncate">
                        {r.last_from_support ? "You: " : ""}
                        {r.last_body || "Photo"}
                      </span>
                      <span className="flex flex-wrap gap-1.5 mt-1">
                        {r.priority === "urgent" && r.status !== "resolved" && <span className="text-[10px] font-extrabold rounded-full px-2 py-0.5 bg-[#FDECEA] text-[#B42318]">URGENT</span>}
                        <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
                        {r.assigned_name && <span className="text-[10px] font-bold rounded-full px-2 py-0.5 bg-sand">{r.assigned_name}</span>}
                        {r.access_until && <span className="text-[10px] font-bold rounded-full px-2 py-0.5 bg-[#E7F6EC] text-[#16743A]">Access on</span>}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Detail */}
        {current ? (
          <Detail key={current.id} row={current} team={team} onBack={() => setSel(null)} onChanged={load} />
        ) : (
          <div className="hidden lg:grid bg-white rounded-[24px] min-h-80 place-items-center text-muted text-sm">Pick a request to read and reply.</div>
        )}
      </div>
    </div>
  );
}

function Detail({ row, team, onBack, onChanged }: { row: Row; team: Agent[]; onBack: () => void; onChanged: () => void }) {
  const supabase = supabaseBrowser();
  const { toast } = useNotify();
  const [ctx, setCtx] = useState<Record<string, unknown> | null>(null);
  const [tab, setTab] = useState<"chat" | "business">("chat");

  useEffect(() => {
    supabase
      .from("support_tickets")
      .select("context")
      .eq("id", row.id)
      .maybeSingle()
      .then(({ data }) => setCtx((data?.context as Record<string, unknown>) ?? {}));
  }, [supabase, row.id]);

  async function set(patch: { p_status?: string; p_priority?: string; p_assign?: string; p_unassign?: boolean }) {
    const { error } = await supabase.rpc("admin_support_set", { p_ticket: row.id, p_status: null, p_priority: null, p_assign: null, p_unassign: false, ...patch });
    if (error) return toast(errorText(error), "error");
    onChanged();
  }

  const wa = row.business_phone ? supportWhatsApp(row.business_phone, `Hi, this is Malabar Code support about your request #${row.id}: ${row.subject}`) : null;

  return (
    <section className="flex flex-col gap-3 min-w-0">
      <div className="bg-white rounded-[24px] p-4 flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <button onClick={onBack} aria-label="Back to list" className="lg:hidden size-10 grid place-items-center rounded-full bg-sand shrink-0">
            <ArrowLeft size={18} />
          </button>
          <div className="flex-1 min-w-0">
            <div className="text-xs text-muted font-semibold">
              #{row.id} · {categoryLabel(row.category)} · opened {timeAgo(row.created_at)} by {row.opened_by_name}
            </div>
            <h2 className="text-lg font-bold break-words">{row.subject}</h2>
            <Link href={`/admin/businesses/${row.restaurant_id}`} className="text-sm font-semibold text-[#c2410c] inline-flex items-center gap-1.5">
              <TypeIcon type={row.business_type} size={14} /> {row.business}
            </Link>
          </div>
          {row.rating && (
            <span className="flex items-center gap-1 text-sm font-bold">
              <Star size={14} className="fill-[#F5B301] text-[#F5B301]" aria-hidden /> {row.rating}/5
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2 items-center">
          <label className="text-xs font-semibold flex items-center gap-1.5">
            Status
            <select value={row.status} onChange={(e) => set({ p_status: e.target.value })} className="h-9 rounded-full bg-sand px-3 text-sm font-bold">
              <option value="open">Needs reply</option>
              <option value="waiting">Waiting for business</option>
              <option value="resolved">Resolved</option>
            </select>
          </label>
          <label className="text-xs font-semibold flex items-center gap-1.5">
            Priority
            <select value={row.priority} onChange={(e) => set({ p_priority: e.target.value })} className="h-9 rounded-full bg-sand px-3 text-sm font-bold">
              <option value="normal">Normal</option>
              <option value="urgent">Urgent</option>
            </select>
          </label>
          <label className="text-xs font-semibold flex items-center gap-1.5">
            Assigned
            <select
              value={row.assigned_to ?? ""}
              onChange={(e) => (e.target.value ? set({ p_assign: e.target.value }) : set({ p_unassign: true }))}
              className="h-9 rounded-full bg-sand px-3 text-sm font-bold max-w-44"
            >
              <option value="">Nobody</option>
              {team.map((a) => (
                <option key={a.user_id} value={a.user_id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <span className="flex gap-2 ml-auto">
            {wa && (
              <a href={wa} target="_blank" rel="noreferrer" aria-label="WhatsApp the business" className="size-9 rounded-full bg-[#E7F6EC] text-[#16743A] grid place-items-center">
                <MessageCircle size={16} />
              </a>
            )}
            {row.business_phone && (
              <a href={`tel:${row.business_phone}`} aria-label="Call the business" className="size-9 rounded-full bg-sand grid place-items-center">
                <Phone size={16} />
              </a>
            )}
          </span>
        </div>

        {ctx && Object.keys(ctx).length > 0 && (
          <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {ctx.page ? (
              <div>
                <dt className="inline">Screen: </dt>
                <dd className="inline font-semibold text-ink">{String(ctx.page)}</dd>
              </div>
            ) : null}
            {ctx.agent ? (
              <div>
                <dt className="inline">Device: </dt>
                <dd className="inline font-semibold text-ink">
                  {deviceName(ctx.agent)} {ctx.window ? `(${String(ctx.window)})` : ""}
                </dd>
              </div>
            ) : null}
            {ctx.online === false && <dd className="font-bold text-[#B42318]">Was offline</dd>}
            {ctx.network ? (
              <div>
                <dt className="inline">Network: </dt>
                <dd className="inline font-semibold text-ink">{String(ctx.network)}</dd>
              </div>
            ) : null}
            {ctx.app_version ? (
              <div>
                <dt className="inline">App: </dt>
                <dd className="inline font-semibold text-ink">{String(ctx.app_version)}</dd>
              </div>
            ) : null}
          </dl>
        )}
      </div>

      <div className="flex gap-1 p-1 rounded-2xl bg-white max-w-sm">
        <button onClick={() => setTab("chat")} className={`flex-1 min-h-10 rounded-xl text-sm font-bold ${tab === "chat" ? "bg-[#161616] text-white" : "text-muted"}`}>
          Conversation
        </button>
        <button onClick={() => setTab("business")} className={`flex-1 min-h-10 rounded-xl text-sm font-bold flex items-center justify-center gap-1.5 ${tab === "business" ? "bg-[#161616] text-white" : "text-muted"}`}>
          <ShieldCheck size={14} aria-hidden /> Business
        </button>
      </div>

      {tab === "chat" ? (
        <Thread ticketId={row.id} restaurantId={row.restaurant_id} side="support" onChanged={onChanged} />
      ) : (
        <Snapshot restaurantId={row.restaurant_id} />
      )}
    </section>
  );
}
