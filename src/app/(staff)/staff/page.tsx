"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Mail, Pencil, Plus, Trash2, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { useNotify } from "@/components/Notify";
import { errorText, timeAgo } from "@/lib/format";
import { PERMS, permsFor, rolePresets, type Perm } from "@/lib/permissions";
import type { StaffRole } from "@/lib/types";

interface Member {
  user_id: string;
  email: string | null;
  display_name: string | null;
  title: string | null;
  role: StaffRole;
  perms: Perm[];
  active: boolean;
}
interface Invite {
  id: string;
  email: string;
  display_name: string | null;
  title: string | null;
  perms: Perm[];
  created_at: string;
}
interface Draft {
  kind: "invite" | "member";
  userId?: string;
  email: string;
  name: string;
  title: string;
  perms: Perm[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function StaffPage() {
  const supabase = supabaseBrowser();
  const { restaurant, isOwner, userId } = useStaff();
  const { toast, confirm } = useNotify();
  const presets = rolePresets(restaurant.business_type);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [m, i] = await Promise.all([
      supabase
        .from("staff_members")
        .select("user_id, email, display_name, title, role, perms, active")
        .eq("restaurant_id", restaurant.id)
        .order("created_at"),
      supabase.from("staff_invites").select("*").eq("restaurant_id", restaurant.id).order("created_at"),
    ]);
    if (m.error || i.error) setError(errorText(m.error || i.error));
    setMembers((m.data ?? []) as Member[]);
    setInvites((i.data ?? []) as Invite[]);
  }, [supabase, restaurant.id]);

  useEffect(() => {
    if (isOwner) load();
  }, [load, isOwner]);

  const flash = (msg: string) => toast(msg);

  if (!isOwner) return <p className="p-6 text-muted">Only the owner can manage staff.</p>;

  const appUrl = typeof window !== "undefined" ? window.location.origin : "";
  const used = members.filter((m) => m.role !== "owner" && m.active).length + invites.filter((i) => (i as Invite & { role?: string }).role !== "owner").length;
  const full = used >= restaurant.max_staff;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const email = draft.email.trim().toLowerCase();
    if (draft.kind === "invite" && !EMAIL_RE.test(email)) return setError("Enter a valid email address.");
    if (draft.perms.length === 0) return setError("Tick at least one thing this person can do.");
    if (draft.kind === "invite" && members.some((m) => m.email === email)) return setError("This person is already in your team.");
    setBusy(true);
    setError("");
    const row = { display_name: draft.name.trim() || null, title: draft.title.trim() || null, perms: draft.perms };
    const { error } =
      draft.kind === "invite"
        ? await supabase.from("staff_invites").upsert({ restaurant_id: restaurant.id, email, ...row }, { onConflict: "restaurant_id,email" })
        : await supabase.from("staff_members").update(row).eq("restaurant_id", restaurant.id).eq("user_id", draft.userId!);
    setBusy(false);
    if (error) return setError(errorText(error));
    setDraft(null);
    flash(draft.kind === "invite" ? `Invite saved for ${email}` : "Saved");
    load();
  }

  async function setActive(m: Member, active: boolean) {
    const who = m.display_name || m.email;
    if (!active && !(await confirm({ title: `Turn off access for ${who}?`, body: "They will not be able to open this business until you turn it back on.", confirmLabel: "Turn off", danger: true })))
      return;
    const { error } = await supabase.from("staff_members").update({ active }).eq("restaurant_id", restaurant.id).eq("user_id", m.user_id);
    if (error) toast(errorText(error), "error");
    else toast(active ? `${who} can sign in again` : `${who} can no longer sign in`);
    load();
  }

  async function removeMember(m: Member) {
    const who = m.display_name || m.email;
    if (!(await confirm({ title: `Remove ${who} from the team?`, body: "Their old bills stay. You can invite them again later.", confirmLabel: "Remove", danger: true }))) return;
    const { error } = await supabase.from("staff_members").delete().eq("restaurant_id", restaurant.id).eq("user_id", m.user_id);
    if (error) toast(errorText(error), "error");
    else toast(`${who} removed`);
    load();
  }

  async function cancelInvite(i: Invite) {
    if (!(await confirm({ title: `Cancel the invite for ${i.email}?`, confirmLabel: "Cancel invite", cancelLabel: "Keep", danger: true }))) return;
    const { error } = await supabase.from("staff_invites").delete().eq("id", i.id);
    if (error) toast(errorText(error), "error");
    else toast("Invite cancelled");
    load();
  }

  function shareText(email: string) {
    return `You're invited to ${restaurant.name}. Open ${appUrl}/login, tap "Create an account" and sign up with ${email}.`;
  }

  async function copyInvite(email: string) {
    try {
      await navigator.clipboard.writeText(shareText(email));
      flash("Message copied. Send it on WhatsApp or SMS.");
    } catch {
      toast("Could not copy. Please copy the link by hand.", "error");
    }
  }

  function togglePerm(p: Perm) {
    if (!draft) return;
    setDraft({ ...draft, perms: draft.perms.includes(p) ? draft.perms.filter((x) => x !== p) : [...draft.perms, p] });
  }

  const permLabel = (p: Perm) => PERMS.find((x) => x.key === p)?.label ?? p;

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-5 max-w-3xl w-full mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">Staff</h1>
        <button
          disabled={full}
          onClick={() => {
            setError("");
            setDraft({ kind: "invite", email: "", name: "", title: presets[1].title, perms: presets[1].perms });
          }}
          className="flex items-center gap-2 min-h-11 px-4 rounded-xl bg-brand text-white font-semibold disabled:opacity-50"
        >
          <Plus size={18} /> Invite staff
        </button>
      </div>
      <p className="text-sm text-muted -mt-3">
        Each person signs in with their own email and password. Choose what each one can do. Money actions are checked on the server too.
      </p>
      <p className={`text-sm -mt-2 font-semibold ${full ? "text-nonveg" : "text-muted"}`}>
        {used} of {restaurant.max_staff} staff logins used{full ? " · contact your software provider for more" : ""}
      </p>

      {error && !draft && <p role="alert" className="text-sm text-nonveg">{error}</p>}

      <section className="flex flex-col gap-2">
        <h2 className="text-xs font-bold tracking-wider text-muted">TEAM</h2>
        <ul className="bg-white rounded-[24px] divide-y divide-sand">
          {members.map((m) => {
            const owner = m.role === "owner";
            return (
              <li key={m.user_id} className={`p-3 flex flex-col gap-2 ${m.active ? "" : "opacity-60"}`}>
                <div className="flex items-center gap-3">
                  <span className="size-11 rounded-full bg-brand-soft text-brand font-bold grid place-items-center shrink-0">
                    {(m.display_name || m.email || "?").slice(0, 1).toUpperCase()}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold truncate">
                      {m.display_name || m.email}
                      {m.user_id === userId && <span className="text-muted font-normal"> (you)</span>}
                    </span>
                    <span className="block text-sm text-muted truncate">
                      {owner ? "Owner" : m.title || "Staff"}
                      {m.display_name && m.email ? ` · ${m.email}` : ""}
                    </span>
                  </span>
                  {!owner && (
                    <>
                      <button
                        role="switch"
                        aria-checked={m.active}
                        aria-label={`${m.display_name || m.email} can sign in`}
                        onClick={() => setActive(m, !m.active)}
                        className={`shrink-0 w-12 h-7 rounded-full p-0.5 flex ${m.active ? "bg-ok justify-end" : "bg-[#A8A39A] justify-start"}`}
                      >
                        <span className="size-6 rounded-full bg-white block" />
                      </button>
                      <button
                        aria-label={`Edit ${m.display_name || m.email}`}
                        onClick={() => {
                          setError("");
                          setDraft({ kind: "member", userId: m.user_id, email: m.email ?? "", name: m.display_name ?? "", title: m.title ?? "", perms: m.perms });
                        }}
                        className="size-10 grid place-items-center rounded-full border border-line"
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        aria-label={`Remove ${m.display_name || m.email}`}
                        onClick={() => removeMember(m)}
                        className="size-10 grid place-items-center rounded-full border border-line text-nonveg"
                      >
                        <Trash2 size={16} />
                      </button>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 pl-14">
                  {owner ? (
                    <span className="text-xs bg-sand rounded-full px-2.5 py-1">Can do everything</span>
                  ) : !m.active ? (
                    <span className="text-xs bg-sand rounded-full px-2.5 py-1">Access turned off</span>
                  ) : (
                    m.perms.map((p) => (
                      <span key={p} className="text-xs bg-sand rounded-full px-2.5 py-1">{permLabel(p)}</span>
                    ))
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {invites.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-bold tracking-wider text-muted">WAITING TO JOIN</h2>
          <ul className="bg-white rounded-[24px] divide-y divide-sand">
            {invites.map((i) => (
              <li key={i.id} className="p-3 flex items-center gap-3">
                <Mail size={20} className="text-muted shrink-0" aria-hidden />
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold truncate">{i.display_name || i.email}</span>
                  <span className="block text-sm text-muted truncate">
                    {i.title || "Staff"} · {i.email} · invited {timeAgo(i.created_at)}
                  </span>
                </span>
                <button
                  aria-label={`Copy invite message for ${i.email}`}
                  onClick={() => copyInvite(i.email)}
                  className="size-10 grid place-items-center rounded-full border border-line"
                >
                  <Copy size={16} />
                </button>
                <button
                  aria-label={`Cancel invite for ${i.email}`}
                  onClick={() => cancelInvite(i)}
                  className="size-10 grid place-items-center rounded-full border border-line text-nonveg"
                >
                  <X size={16} />
                </button>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">
            Send them the message (copy button). When they sign up or sign in with that email, they join automatically.
          </p>
        </section>
      )}


      {draft && (
        <div className="fixed inset-0 z-40 bg-ink/50 flex items-end sm:items-center justify-center" role="dialog" aria-modal aria-label="Staff details">
          <form
            onSubmit={save}
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(20px+env(safe-area-inset-bottom))] flex flex-col gap-3 max-h-[95vh] overflow-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold">{draft.kind === "invite" ? "Invite staff" : "Edit staff"}</h2>
              <button type="button" aria-label="Close" onClick={() => setDraft(null)} className="size-11 grid place-items-center rounded-full border border-line">
                <X size={20} />
              </button>
            </div>
            {draft.kind === "invite" ? (
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Email they will sign in with
                <input
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  value={draft.email}
                  onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                  className="min-h-11 rounded-xl border border-line px-3 font-normal"
                />
              </label>
            ) : (
              <p className="text-sm text-muted">{draft.email}</p>
            )}
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Name
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
            </label>

            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-semibold mb-1">Job</legend>
              <div className="flex flex-wrap gap-2">
                {presets.map((p) => (
                  <button
                    type="button"
                    key={p.title}
                    onClick={() => setDraft({ ...draft, title: p.title, perms: p.perms })}
                    className={`px-3 min-h-10 rounded-full text-sm font-medium border ${
                      draft.title === p.title ? "bg-brand text-white border-brand" : "bg-white border-line text-ink-2"
                    }`}
                  >
                    {p.title}
                  </button>
                ))}
              </div>
              <input
                aria-label="Job title"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="Or type a job title"
                className="min-h-11 rounded-xl border border-line px-3"
              />
            </fieldset>

            <fieldset className="flex flex-col">
              <legend className="text-sm font-semibold mb-1">Can do</legend>
              {permsFor(restaurant.business_type).map((p) => (
                <label key={p.key} className="flex items-center gap-3 py-2 border-b border-line last:border-0 cursor-pointer">
                  <input type="checkbox" checked={draft.perms.includes(p.key)} onChange={() => togglePerm(p.key)} className="size-5 accent-brand" />
                  <span className="flex-1">
                    <span className="block text-sm font-semibold">{p.label}</span>
                    <span className="block text-xs text-muted">{p.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
            <button disabled={busy} className="min-h-12 rounded-xl bg-brand text-white font-bold disabled:opacity-60">
              {busy ? "Saving…" : draft.kind === "invite" ? "Save invite" : "Save"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
