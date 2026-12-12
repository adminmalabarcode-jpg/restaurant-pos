"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, LifeBuoy, Mail, MessageCircle, Paperclip, Phone, Plus, ShieldCheck, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { errorText, timeAgo } from "@/lib/format";
import { CATEGORIES, STATUS, categoryLabel, deviceContext, fileProblem, supportWhatsApp, uploadSupportFiles, type Ticket, type TicketCategory } from "@/lib/support";

type Contact = { support_name: string; support_phone: string | null; support_email: string | null };
type Grant = { expires_at: string; granted_by_name: string } | null;

export default function HelpPage() {
  const supabase = supabaseBrowser();
  const { restaurant, role, isOwner } = useStaff();
  const { toast } = useNotify();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [contact, setContact] = useState<Contact | null>(null);
  const [grant, setGrant] = useState<Grant>(null);
  const [opening, setOpening] = useState(false);
  const [tab, setTab] = useState<"active" | "solved">("active");
  const mayGrant = isOwner || role === "manager";

  const load = useCallback(async () => {
    const [t, c, g] = await Promise.all([
      supabase.from("support_tickets").select("*").eq("restaurant_id", restaurant.id).order("updated_at", { ascending: false }).limit(200),
      supabase.from("platform_settings").select("support_name, support_phone, support_email").maybeSingle(),
      supabase.from("support_grants").select("expires_at, granted_by_name").eq("restaurant_id", restaurant.id).maybeSingle(),
    ]);
    if (t.error) toast(errorText(t.error), "error");
    setTickets((t.data ?? []) as Ticket[]);
    setContact((c.data as Contact) ?? null);
    const gr = g.data as Grant;
    setGrant(gr && new Date(gr.expires_at) > new Date() ? gr : null);
    setLoading(false);
  }, [supabase, restaurant.id, toast]);

  useEffect(() => {
    load();
    const ch = supabase
      .channel("help-tickets")
      .on("postgres_changes", { event: "*", schema: "public", table: "support_tickets", filter: `restaurant_id=eq.${restaurant.id}` }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [supabase, restaurant.id, load]);

  async function giveAccess(on: boolean) {
    const { error } = on
      ? await supabase.rpc("support_grant", { p_rid: restaurant.id, p_hours: 24 })
      : await supabase.rpc("support_revoke", { p_rid: restaurant.id });
    if (error) return toast(errorText(error), "error");
    toast(on ? "Support can look at your setup for 24 hours." : "Support access stopped.");
    load();
  }

  const active = tickets.filter((t) => t.status !== "resolved");
  const solved = tickets.filter((t) => t.status === "resolved");
  const shown = tab === "active" ? active : solved;
  const wa = supportWhatsApp(contact?.support_phone, `Hi, this is ${restaurant.name}. I need help with Malabar Code.`);

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-4 max-w-4xl w-full mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Help and support</h1>
          <p className="text-sm text-muted">Tell us what went wrong. We reply here and you get a dot in the menu.</p>
        </div>
        <button onClick={() => setOpening(true)} className="h-12 px-5 rounded-full bg-brand text-white font-bold flex items-center gap-2">
          <Plus size={18} aria-hidden /> New request
        </button>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-[24px] bg-sidebar text-sidebar-fg p-5 relative overflow-hidden">
          <div className="absolute -right-12 -top-16 size-48 rounded-full bg-brand opacity-40" aria-hidden />
          <div className="relative flex flex-col gap-3">
            <div className="flex items-center gap-2 font-bold">
              <LifeBuoy size={18} aria-hidden /> Need help now?
            </div>
            <p className="text-sm opacity-80">For something urgent, message or call {contact?.support_name || "support"} directly.</p>
            <div className="flex flex-wrap gap-2">
              {wa && (
                <a href={wa} target="_blank" rel="noreferrer" className="h-11 px-4 rounded-full bg-[#25D366] text-[#0B3D1E] font-bold text-sm flex items-center gap-2">
                  <MessageCircle size={16} aria-hidden /> WhatsApp
                </a>
              )}
              {contact?.support_phone && (
                <a href={`tel:${contact.support_phone.replace(/\s/g, "")}`} className="h-11 px-4 rounded-full bg-white/15 font-bold text-sm flex items-center gap-2">
                  <Phone size={16} aria-hidden /> Call
                </a>
              )}
              {contact?.support_email && (
                <a href={`mailto:${contact.support_email}`} className="h-11 px-4 rounded-full bg-white/15 font-bold text-sm flex items-center gap-2">
                  <Mail size={16} aria-hidden /> Email
                </a>
              )}
              {!wa && !contact?.support_email && <span className="text-sm opacity-70">Open a request below and we will reply here.</span>}
            </div>
          </div>
        </div>

        <div className="rounded-[24px] bg-white p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2 font-bold">
            <span className="size-8 rounded-full bg-brand-soft text-brand grid place-items-center">
              <ShieldCheck size={16} aria-hidden />
            </span>
            Support access
          </div>
          {grant ? (
            <>
              <p className="text-sm">
                <strong>On</strong> until {new Date(grant.expires_at).toLocaleString("en-IN", { weekday: "short", hour: "numeric", minute: "2-digit" })}
                {grant.granted_by_name ? `, turned on by ${grant.granted_by_name}` : ""}. Support can see your settings, staff list and recent bills. They cannot change anything.
              </p>
              {mayGrant && (
                <button onClick={() => giveAccess(false)} className="self-start h-10 px-4 rounded-full border border-ink text-sm font-bold">
                  Stop now
                </button>
              )}
            </>
          ) : (
            <>
              <p className="text-sm text-muted">
                Let support look at your settings, staff list and recent bills for 24 hours, so they can find the problem faster. They cannot change anything, and it turns off by itself.
              </p>
              {mayGrant ? (
                <button onClick={() => giveAccess(true)} className="self-start h-10 px-4 rounded-full bg-ink text-white text-sm font-bold">
                  Give access for 24 hours
                </button>
              ) : (
                <p className="text-xs text-muted">Only the owner or a manager can turn this on.</p>
              )}
            </>
          )}
        </div>
      </div>

      <div className="flex gap-1 p-1 rounded-2xl bg-track max-w-sm">
        {(
          [
            ["active", `Open · ${active.length}`],
            ["solved", `Solved · ${solved.length}`],
          ] as const
        ).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`flex-1 min-h-10 rounded-xl text-sm font-bold ${tab === k ? "bg-white shadow-sm" : "text-muted"}`}>
            {l}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-muted">Loading…</p>
      ) : shown.length === 0 ? (
        <div className="bg-white rounded-[24px] p-8 text-center text-muted flex flex-col items-center gap-2">
          <LifeBuoy size={28} aria-hidden />
          {tab === "active" ? "No open requests. Tap New request if something is not working." : "Nothing solved yet."}
        </div>
      ) : (
        <ul className="bg-white rounded-[24px] divide-y divide-sand overflow-hidden">
          {shown.map((t) => (
            <li key={t.id}>
              <Link href={`/help/${t.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-sand/40">
                <span className="relative size-11 rounded-full bg-brand-soft text-brand grid place-items-center shrink-0 text-xs font-extrabold">
                  #{t.id}
                  {t.unread_client && <span className="absolute -top-0.5 -right-0.5 size-3 rounded-full bg-nonveg ring-2 ring-white" aria-label="New reply" />}
                </span>
                <span className="flex-1 min-w-0">
                  <span className={`block truncate ${t.unread_client ? "font-extrabold" : "font-semibold"}`}>{t.subject}</span>
                  <span className="block text-xs text-muted truncate">
                    {categoryLabel(t.category)} · {t.opened_by_name} · {timeAgo(t.updated_at)}
                  </span>
                </span>
                <span className={`text-[11px] font-bold rounded-full px-2.5 py-1 whitespace-nowrap ${STATUS[t.status].cls}`}>{STATUS[t.status].client}</span>
                <ChevronRight size={16} className="text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {opening && <NewRequest onClose={() => setOpening(false)} onDone={load} />}
    </div>
  );
}

function NewRequest({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const { toast } = useNotify();
  const pathname = usePathname();
  const [category, setCategory] = useState<TicketCategory | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [urgent, setUrgent] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // The page they were on before opening Help (remembered by the staff layout).
  const from = (() => {
    try {
      return typeof window !== "undefined" ? window.sessionStorage.getItem("mc:lastPage") : null;
    } catch {
      return null;
    }
  })();

  function addFiles(list: FileList | null) {
    if (!list) return;
    const next = [...files];
    for (const f of Array.from(list)) {
      const p = fileProblem(f);
      if (p) toast(p, "error");
      else if (next.length < 4) next.push(f);
    }
    setFiles(next);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!category) return toast("Pick what the problem is about.", "error");
    setBusy(true);
    try {
      const paths = await uploadSupportFiles(supabase, restaurant.id, files);
      const title = subject.trim() || categoryLabel(category);
      const { data, error } = await supabase.rpc("support_open", {
        p_rid: restaurant.id,
        p_subject: title.length < 3 ? `${title} issue` : title,
        p_category: category,
        p_priority: urgent ? "urgent" : "normal",
        p_body: body.trim(),
        p_files: paths,
        p_context: deviceContext(from || pathname),
      });
      if (error) throw error;
      toast(`Request #${data} sent. We will reply here.`);
      onDone();
      onClose();
    } catch (err) {
      toast(errorText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="New request" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold mb-1">What is it about?</legend>
          <div className="grid grid-cols-2 gap-2">
            {CATEGORIES.map((c) => (
              <button
                type="button"
                key={c.key}
                aria-pressed={category === c.key}
                onClick={() => setCategory(c.key)}
                className={`text-left rounded-2xl px-3 py-2.5 ring-1 ${category === c.key ? "bg-brand-soft ring-brand" : "bg-white ring-track"}`}
              >
                <span className="block text-sm font-bold">{c.label}</span>
                <span className="block text-[11px] text-muted leading-snug">{c.hint}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Short title
          <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={120} placeholder="e.g. Bill not printing on counter PC" className="h-12 rounded-xl bg-sand px-3 font-normal outline-none" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          What happened?
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={4000} required placeholder="What did you do, what did you expect, what happened instead?" className="rounded-xl bg-sand px-3 py-2 font-normal outline-none resize-y" />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => addFiles(e.target.files)} />
          <button type="button" onClick={() => fileRef.current?.click()} disabled={files.length >= 4} className="h-10 px-3 rounded-full bg-sand text-sm font-semibold flex items-center gap-1.5 disabled:opacity-50">
            <Paperclip size={15} aria-hidden /> Add screenshot
          </button>
          {files.map((f, i) => (
            <span key={i} className="flex items-center gap-1 rounded-full bg-sand pl-3 pr-1 h-8 text-xs font-semibold max-w-44">
              <span className="truncate">{f.name}</span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))} className="size-6 grid place-items-center rounded-full hover:bg-white">
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
        <label className="flex items-center gap-3 rounded-2xl bg-sand px-3 py-3 text-sm cursor-pointer">
          <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} className="size-5 accent-[#B42318]" />
          <span>
            <span className="font-bold block">Urgent</span>
            <span className="text-xs text-muted">Billing has stopped or customers are waiting</span>
          </span>
        </label>
        <p className="text-xs text-muted">Your device, browser and the screen you were on are sent with the request, so you do not have to explain them.</p>
        <button disabled={busy} className="h-12 rounded-full bg-brand text-white font-bold disabled:opacity-50">
          {busy ? "Sending…" : "Send request"}
        </button>
      </form>
    </Sheet>
  );
}
