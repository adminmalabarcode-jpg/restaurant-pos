"use client";

import { useCallback, useEffect, useState } from "react";
import { Cake, MessageCircle, Pencil, Phone, Plus, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { intlPhone, loc } from "@/lib/locale";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money, timeAgo } from "@/lib/format";
import type { Customer } from "@/lib/types";

interface Draft {
  id?: string;
  phone: string;
  name: string;
  gstin: string;
  address: string;
  notes: string;
  limit: string;
  days: string;
  opening: string;
}
const EMPTY: Draft = { phone: "", name: "", gstin: "", address: "", notes: "", limit: "", days: "30", opening: "" };
const GSTIN_RE = /^[0-9]{2}[A-Z0-9]{13}$/;

type Filter = "all" | "reg" | "new" | "mem" | "bday";

export default function CustomersPage() {
  const supabase = supabaseBrowser();
  const { restaurant, settings } = useStaff();
  const router = useRouter();
  const mods = settings.modules;
  const [filter, setFilter] = useState<Filter>("all");
  const [extra, setExtra] = useState<Record<string, { birthday: string | null; tags: string[] | null; points: number; created_at: string }>>({});
  const [members, setMembers] = useState<Set<string>>(new Set());
  const [sel, setSel] = useState<string | null>(null);
  const [list, setList] = useState<Customer[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("customer_list", { p_restaurant: restaurant.id, p_search: search.trim() });
    if (error) setError(errorText(error));
    setList(
      ((data ?? []) as Customer[]).map((c) => ({ ...c, visits: Number(c.visits ?? 0), spent: Number(c.spent ?? 0) })),
    );
    setLoading(false);
  }, [supabase, restaurant.id, search]);

  useEffect(() => {
    Promise.all([
      supabase.from("customers").select("id, birthday, tags, points, created_at").eq("restaurant_id", restaurant.id).limit(5000),
      supabase.from("client_offers").select("customer_id, expires_on").eq("restaurant_id", restaurant.id).eq("kind", "membership").eq("status", "active"),
    ]).then(([c, m]) => {
      const x: typeof extra = {};
      ((c.data ?? []) as { id: string; birthday: string | null; tags: string[] | null; points: number; created_at: string }[]).forEach((r) => (x[r.id] = r));
      setExtra(x);
      const today = new Date().toISOString().slice(0, 10);
      setMembers(new Set(((m.data ?? []) as { customer_id: string; expires_on: string | null }[]).filter((r) => !r.expires_on || r.expires_on >= today).map((r) => r.customer_id)));
    });
  }, [supabase, restaurant.id, draft]);

  useEffect(() => {
    const t = window.setTimeout(load, 250);
    return () => window.clearTimeout(t);
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const phone = draft.phone.replace(/[^0-9+]/g, "");
    const gstin = draft.gstin.trim().toUpperCase();
    if (phone.length < 8) return setError("Enter a valid phone number.");
    if (gstin && loc().code === "IN" && !GSTIN_RE.test(gstin)) return setError("GSTIN should be 15 characters, like 32ABCDE1234F1Z5.");
    if (gstin && loc().code === "AE" && !/^\d{15}$/.test(gstin)) return setError("TRN should be 15 digits.");
    setBusy(true);
    setError("");
    const row = {
      restaurant_id: restaurant.id,
      phone,
      name: draft.name.trim() || null,
      gstin: gstin || null,
      address: draft.address.trim() || null,
      notes: draft.notes.trim() || null,
      credit_limit: draft.limit === "" ? null : Number(draft.limit),
      credit_days: Math.min(365, Math.max(0, Number(draft.days) || 30)),
      opening_balance: Number(draft.opening) || 0,
    };
    const { error } = draft.id
      ? await supabase.from("customers").update(row).eq("id", draft.id)
      : await supabase.from("customers").insert(row);
    setBusy(false);
    if (error) {
      setError(error.code === "23505" ? "A customer with this phone number already exists." : errorText(error));
      return;
    }
    setDraft(null);
    load();
  }

  const month = new Date().getMonth() + 1;
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
  const isNew = (c: Customer) => (c.visits ?? 0) <= 1 && (extra[c.id]?.created_at ?? "") >= monthStart;
  const isBday = (c: Customer) => Number((extra[c.id]?.birthday ?? "").slice(5, 7)) === month;
  const tests: Record<Filter, (c: Customer) => boolean> = {
    all: () => true,
    reg: (c) => (c.visits ?? 0) >= 3,
    new: isNew,
    mem: (c) => members.has(c.id),
    bday: isBday,
  };
  const FILTERS: { id: Filter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "reg", label: "Regulars" },
    { id: "new", label: "New" },
    ...(mods.loyalty ? [{ id: "mem" as Filter, label: "Members" }] : []),
    { id: "bday", label: "Birthdays" },
  ];
  const shown = list.filter(tests[filter]);
  const newCount = list.filter(isNew).length;
  const TINTS = ["#FDBA74", "#F9A8D4", "#A5B4FC", "#FDE68A", "#99F6E4", "#D6CCC0"];
  const tint = (id: string) => TINTS[id.charCodeAt(0) % TINTS.length];
  const ini = (n: string | null) => (n || "?").split(" ").map((x) => x[0]).join("").slice(0, 2).toUpperCase();
  const tagOf = (c: Customer): [string, string, string] | null =>
    members.has(c.id) ? ["Member", "#FEF3C7", "#8A5A00"] : (extra[c.id]?.tags ?? []).includes("VIP") ? ["VIP", "#FCE7F3", "#BE185D"] : isNew(c) ? ["New", "#E0E7FF", "#3730A3"] : isBday(c) ? ["Birthday", "#FFF4E8", "#C2410C"] : null;
  const current = shown.find((c) => c.id === sel) ?? shown[0] ?? null;

  function open(c: Customer) {
    if (window.matchMedia("(min-width: 1024px)").matches) setSel(c.id);
    else router.push(`/customers/${c.id}`);
  }
  function editOf(c: Customer) {
    setError("");
    setDraft({ id: c.id, phone: c.phone, name: c.name ?? "", gstin: c.gstin ?? "", address: c.address ?? "", notes: c.notes ?? "", limit: "", days: "30", opening: "" });
    supabase
      .from("customers")
      .select("credit_limit, credit_days, opening_balance")
      .eq("id", c.id)
      .single()
      .then(({ data }: { data: { credit_limit: number | null; credit_days: number; opening_balance: number } | null }) => {
        if (data)
          setDraft((d) =>
            d && d.id === c.id
              ? { ...d, limit: data.credit_limit === null ? "" : String(Number(data.credit_limit)), days: String(data.credit_days), opening: Number(data.opening_balance) ? String(Number(data.opening_balance)) : "" }
              : d,
          );
      });
  }

  return (
    <div className="px-4 md:px-9 pt-4 md:pt-8 pb-28 md:pb-12 flex flex-col gap-5 w-full">
      <header className="mc-rise flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] md:text-[40px] font-medium tracking-[-0.02em] leading-tight">Clients</h1>
          <p className="text-sm text-ink-2 mt-1">
            {list.length}
            {list.length >= 200 ? "+" : ""} clients{newCount ? ` · ${newCount} new this month` : ""}
            {members.size ? ` · ${members.size} members` : ""}
          </p>
        </div>
        <button
          onClick={() => {
            setError("");
            setDraft(EMPTY);
          }}
          className="h-[46px] px-[18px] rounded-2xl bg-brand text-white font-bold text-sm flex items-center gap-2 mc-tap"
        >
          <Plus size={18} aria-hidden /> Add client
        </button>
      </header>

      <div className="mc-rise flex flex-col lg:flex-row lg:items-center gap-3">
        <label className="flex items-center gap-2 bg-white border border-line rounded-2xl px-4 h-12 lg:flex-[0_1_380px]">
          <Search size={18} className="text-muted" aria-hidden />
          <span className="sr-only">Search clients</span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or phone number" className="flex-1 min-w-0 bg-transparent outline-none text-sm" />
        </label>
        <div className="grid grid-flow-col auto-cols-fr gap-1.5">
          {FILTERS.map((f) => {
            const on = filter === f.id;
            const n = list.filter(tests[f.id]).length;
            return (
              <button key={f.id} aria-pressed={on} onClick={() => setFilter(f.id)} className={`h-10 px-2 lg:px-3.5 rounded-full border text-[12px] lg:text-[13px] font-bold transition-colors ${on ? "bg-sidebar text-white border-sidebar" : "bg-white border-[#EAE2D7]"}`}>
                {f.label} <span className={on ? "opacity-70" : "text-muted"}>{n}</span>
              </button>
            );
          })}
        </div>
      </div>

      {error && !draft && <p role="alert" className="text-sm text-nonveg">{error}</p>}

      <div className="flex gap-5 items-start">
        <section aria-label="Client list" className="flex-1 lg:flex-[0_1_420px] min-w-0 bg-white border border-line rounded-[26px] p-2 flex flex-col">
          {loading ? (
            <p className="text-muted p-6">Loading…</p>
          ) : shown.length === 0 ? (
            <p className="text-muted text-center py-10">{search ? "No client matches." : filter === "all" ? "No clients yet. They are saved when you add a phone number to a bill." : "No one here yet."}</p>
          ) : (
            shown.map((c, i) => {
              const tag = tagOf(c);
              const on = current?.id === c.id;
              return (
                <button
                  key={c.id}
                  onClick={() => open(c)}
                  style={{ animationDelay: `${Math.min(i, 12) * 0.03}s` }}
                  className={`mc-rise text-left flex items-center gap-3 p-3 rounded-[18px] transition-[background,transform] hover:bg-[#FBF8F3] hover:translate-x-[3px] ${on ? "lg:bg-[#F4EEE6]" : ""}`}
                >
                  <span style={{ background: tint(c.id) }} className="size-11 rounded-full grid place-items-center font-extrabold text-sm shrink-0 text-ink">
                    {ini(c.name)}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold truncate">{c.name || c.phone}</span>
                    <span className="block text-[13px] text-muted truncate">
                      {c.visits ? `${c.visits} ${c.visits === 1 ? "visit" : "visits"}` : "No visits yet"}
                      {c.last_visit ? ` · ${timeAgo(c.last_visit)}` : ""}
                      {c.spent ? ` · ${money(c.spent)}` : ""}
                    </span>
                  </span>
                  {tag && (
                    <span style={{ background: tag[1], color: tag[2] }} className="text-[11px] font-extrabold px-2.5 py-1 rounded-full shrink-0">
                      {tag[0]}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </section>

        {current && (
          <ClientPeek key={current.id} c={current} tint={tint(current.id)} ini={ini(current.name)} birthday={extra[current.id]?.birthday ?? null} points={extra[current.id]?.points ?? 0} since={extra[current.id]?.created_at ?? null} onEdit={() => editOf(current)} />
        )}
      </div>

      {draft && (
        <div className="fixed inset-0 z-40 bg-ink/50 flex items-end sm:items-center justify-center" role="dialog" aria-modal aria-label="Customer details">
          <form onSubmit={save} className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(20px+env(safe-area-inset-bottom))] flex flex-col gap-3 max-h-[95vh] overflow-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold">{draft.id ? "Edit client" : "Add client"}</h2>
              <button type="button" aria-label="Close" onClick={() => setDraft(null)} className="size-11 grid place-items-center rounded-full border border-line">
                <X size={20} />
              </button>
            </div>
            <Field label="Phone" value={draft.phone} inputMode="tel" onChange={(v) => setDraft({ ...draft, phone: v })} />
            <Field label="Name" value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} />
            <Field label={`${loc().taxIdName} (for business bills)`} value={draft.gstin} onChange={(v) => setDraft({ ...draft, gstin: v.toUpperCase().replace(/\s/g, "") })} />
            <Field label="Address" value={draft.address} onChange={(v) => setDraft({ ...draft, address: v })} />
            <Field label="Notes" value={draft.notes} onChange={(v) => setDraft({ ...draft, notes: v })} />
            <div className="grid grid-cols-3 gap-2">
              <Field label={`Credit limit (${loc().currency})`} value={draft.limit} inputMode="tel" onChange={(v) => setDraft({ ...draft, limit: v.replace(/[^0-9.]/g, "") })} />
              <Field label="Pay within (days)" value={draft.days} inputMode="tel" onChange={(v) => setDraft({ ...draft, days: v.replace(/\D/g, "") })} />
              <Field label={`Old balance (${loc().currency})`} value={draft.opening} inputMode="tel" onChange={(v) => setDraft({ ...draft, opening: v.replace(/[^0-9.-]/g, "") })} />
            </div>
            <p className="text-xs text-muted -mt-1">Leave the credit limit empty for no limit. Old balance is what they owed before you started using this app.</p>
            {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
            <button disabled={busy} className="min-h-12 rounded-xl bg-brand text-white font-bold disabled:opacity-60">
              {busy ? "Saving…" : "Save client"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  inputMode?: "tel" | "text";
}) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <input value={value} inputMode={inputMode} onChange={(e) => onChange(e.target.value)} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
    </label>
  );
}

interface PeekVisit {
  id: string;
  total: number;
  settled_at: string;
  order_items: { name: string }[];
}
interface PeekOffer {
  id: string;
  kind: "pack" | "membership";
  name: string;
  sessions_total: number | null;
  sessions_left: number | null;
  discount_pct: number | null;
  applies_to: string;
  expires_on: string | null;
}

/** Desktop side panel: the selected client at a glance. */
function ClientPeek({ c, tint, ini, birthday, points, since, onEdit }: { c: Customer; tint: string; ini: string; birthday: string | null; points: number; since: string | null; onEdit: () => void }) {
  const supabase = supabaseBrowser();
  const { settings } = useStaff();
  const [visits, setVisits] = useState<PeekVisit[]>([]);
  const [offers, setOffers] = useState<PeekOffer[]>([]);
  useEffect(() => {
    Promise.all([
      supabase.from("orders").select("id, total, settled_at, order_items(name)").eq("customer_id", c.id).eq("status", "settled").order("settled_at", { ascending: false }).limit(4),
      supabase.from("client_offers").select("id, kind, name, sessions_total, sessions_left, discount_pct, applies_to, expires_on").eq("customer_id", c.id).eq("status", "active"),
    ]).then(([v, o]) => {
      setVisits((v.data ?? []) as PeekVisit[]);
      const today = new Date().toISOString().slice(0, 10);
      setOffers(((o.data ?? []) as PeekOffer[]).filter((x) => !x.expires_on || x.expires_on >= today));
    });
  }, [supabase, c.id]);
  const d = (x: string) => new Date(x).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: x.slice(0, 4) === String(new Date().getFullYear()) ? undefined : "numeric" });
  const avg = c.visits ? (c.spent ?? 0) / c.visits : 0;
  const loy = settings.loyalty;
  const wa = `https://wa.me/${intlPhone(c.phone)}`;
  return (
    <aside aria-label="Client profile" className="hidden lg:flex flex-1 min-w-0 flex-col gap-4 sticky top-6">
      <div className="mc-rise bg-sidebar text-white rounded-[26px] p-6 flex flex-col gap-5">
        <div className="flex items-center gap-4 flex-wrap">
          <span style={{ background: tint }} className="size-16 rounded-full grid place-items-center font-extrabold text-xl text-ink shrink-0">
            {ini}
          </span>
          <div className="flex-1 min-w-[180px]">
            <div className="font-display text-[28px] leading-tight">{c.name || "No name"}</div>
            <div className="text-[13px] text-[#a89e92]">
              {c.phone}
              {birthday ? ` · birthday ${new Date(birthday).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}
              {since ? ` · client since ${new Date(since).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}` : ""}
            </div>
          </div>
          <div className="flex gap-2 flex-wrap">
            <a href={wa} target="_blank" rel="noreferrer" className="h-10 px-3.5 rounded-xl bg-[#25D366] text-[#052e14] font-bold text-sm flex items-center gap-1.5 mc-tap">
              <MessageCircle size={15} aria-hidden /> WhatsApp
            </a>
            <a href={`tel:${c.phone}`} aria-label="Call" className="size-10 rounded-xl bg-white/10 grid place-items-center mc-tap">
              <Phone size={16} aria-hidden />
            </a>
            <button onClick={onEdit} aria-label="Edit client" className="size-10 rounded-xl bg-white/10 grid place-items-center mc-tap">
              <Pencil size={16} aria-hidden />
            </button>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {[
            ["Visits", String(c.visits ?? 0)],
            ["Spent", money(c.spent ?? 0)],
            ["Average", avg ? money(avg) : "—"],
            ["Last visit", c.last_visit ? timeAgo(c.last_visit) : "—"],
          ].map(([l, v]) => (
            <div key={l} className="rounded-2xl bg-white/[.07] px-3 py-2.5">
              <div className="text-[11px] text-[#a89e92] font-bold">{l}</div>
              <div className="font-extrabold text-[17px] truncate">{v}</div>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          {settings.modules.appointments && (
            <Link href="/calendar" className="flex-1 h-11 rounded-xl bg-white/10 font-bold text-sm grid place-items-center mc-tap">
              Book again
            </Link>
          )}
          <Link href="/pos" className="flex-1 h-11 rounded-xl bg-bright text-on-bright font-bold text-sm grid place-items-center mc-tap">
            New bill
          </Link>
          <Link href={`/customers/${c.id}`} className="flex-1 h-11 rounded-xl bg-white text-ink font-bold text-sm grid place-items-center mc-tap">
            Full profile
          </Link>
        </div>
      </div>

      {(offers.length > 0 || (loy.on && points > 0)) && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
          {offers.map((o) =>
            o.kind === "membership" ? (
              <div key={o.id} className="mc-rise relative overflow-hidden rounded-[22px] p-4 flex flex-col gap-1 bg-[linear-gradient(135deg,#FDE68A,#F59E0B)] text-[#422006]">
                <span aria-hidden className="absolute -top-[40%] left-0 w-8 h-[200%] bg-white/30 animate-[mc-shine_3.6s_ease-in-out_infinite]" />
                <span className="text-[11px] font-extrabold tracking-[.12em]">{o.name.toUpperCase()}</span>
                <span className="font-display text-xl">{Number(o.discount_pct)}% off {o.applies_to === "all" ? "everything" : "services"}</span>
                {o.expires_on && <span className="text-xs font-semibold">Valid till {d(o.expires_on)}</span>}
              </div>
            ) : (
              <div key={o.id} className="mc-rise rounded-[22px] p-4 flex flex-col gap-1.5 bg-white border border-line">
                <span className="text-[11px] font-extrabold tracking-[.12em] text-[#BE185D]">
                  {o.name.toUpperCase()}
                  {o.sessions_total ? ` · ${o.sessions_total} SESSIONS` : ""}
                </span>
                <span className="font-display text-xl">{o.sessions_left} left</span>
                {o.sessions_total ? (
                  <span className="flex gap-1">
                    {Array.from({ length: Math.min(o.sessions_total, 12) }, (_, i) => (
                      <span key={i} className={`h-2 flex-1 rounded-full ${i < (o.sessions_total ?? 0) - (o.sessions_left ?? 0) ? "bg-[#F9A8D4]" : "bg-track"}`} />
                    ))}
                  </span>
                ) : null}
                {o.expires_on && <span className="text-xs text-muted">Ends {d(o.expires_on)}</span>}
              </div>
            ),
          )}
          {loy.on && points > 0 && (
            <div className="mc-rise rounded-[22px] p-4 flex flex-col gap-1 bg-[#ECFDF3] border border-[#BBF7D0]">
              <span className="text-[11px] font-extrabold tracking-[.12em] text-[#15803D]">LOYALTY POINTS</span>
              <span className="font-display text-xl">{points}</span>
              <span className="text-xs text-[#166534]">Worth {money(points * loy.point_value)} off</span>
            </div>
          )}
        </div>
      )}

      <div className="grid xl:grid-cols-2 gap-4">
        <section aria-label="Recent visits" className="mc-rise bg-white border border-line rounded-[24px] p-5 flex flex-col gap-3">
          <h2 className="font-extrabold">Recent visits</h2>
          {visits.length === 0 && <p className="text-sm text-muted">No paid bills yet.</p>}
          {visits.map((v, i) => (
            <div key={v.id} className="flex gap-3">
              <span className="flex flex-col items-center pt-1.5">
                <span className={`size-2.5 rounded-full ${i ? "bg-[#D6CCC0]" : "bg-bright"}`} />
                {i < visits.length - 1 && <span className="w-px flex-1 bg-line mt-1" />}
              </span>
              <span className="flex-1 min-w-0 pb-1">
                <span className="flex justify-between gap-2 font-bold text-sm">
                  <span className="truncate">{v.order_items.map((x) => x.name).slice(0, 3).join(" + ") || "Bill"}</span>
                  <span>{money(Number(v.total))}</span>
                </span>
                <span className="text-xs text-muted">{d(v.settled_at)}</span>
              </span>
            </div>
          ))}
        </section>
        <section aria-label="Notes" className="mc-rise bg-[#fff4e8] rounded-[24px] p-5 flex flex-col gap-2">
          <h2 className="font-extrabold">Notes for the team</h2>
          <p className="text-sm text-ink-2 whitespace-pre-line">{c.notes || "No notes yet. Add likes, allergies or a colour formula so anyone can look after them."}</p>
          {birthday && Number(birthday.slice(5, 7)) === new Date().getMonth() + 1 && (
            <p className="text-sm font-bold text-brand flex items-center gap-1.5">
              <Cake size={15} aria-hidden /> Birthday this month
            </p>
          )}
          <button onClick={onEdit} className="self-start mt-1 h-10 px-3.5 rounded-xl bg-white border border-line font-bold text-sm mc-tap">
            Edit notes
          </button>
        </section>
      </div>
    </aside>
  );
}
