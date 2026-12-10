"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, KeyRound, Mail, MessageCircle, Phone, Plus, Power, Trash2, UserRound } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { useAdminOptional } from "@/components/admin/AdminContext";
import { Card, btnAccent, btnGhost, btnPrimary, btnSoft, inputCls } from "@/components/admin/ui";
import { ACTION_LABEL, loginAddress, relTime, tempPassword, type Biz, type Person, type RoleTemplate } from "@/lib/admin";
import { PERMS, permsFor, type Perm } from "@/lib/permissions";

const sorted = (a: string[]) => [...a].sort().join(",");

/** The business's own sign-in path ("/<slug>") when its own-login-page add-on is on, else "/login". */
export function useLoginPath(rid: string | null | undefined, key?: unknown) {
  const supabase = supabaseBrowser();
  const [path, setPath] = useState("/login");
  useEffect(() => {
    if (!rid) return;
    let off = false;
    supabase.rpc("admin_login_link", { p_id: rid }).then(({ data }) => {
      if (!off) setPath(typeof data === "string" && data ? `/${data}` : "/login");
    });
    return () => {
      off = true;
    };
  }, [supabase, rid, key]);
  return path;
}

export function useRoleTemplates(type?: string) {
  const supabase = supabaseBrowser();
  const [list, setList] = useState<RoleTemplate[]>([]);
  const load = useCallback(async () => {
    let q = supabase.from("role_templates").select("business_type, key, name, perms, sort").order("sort");
    if (type) q = q.eq("business_type", type);
    const { data } = await q;
    setList((data ?? []) as RoleTemplate[]);
  }, [supabase, type]);
  useEffect(() => {
    load();
  }, [load]);
  return { templates: list, reloadTemplates: load };
}

/** What the admin sends the person after making their login. */
export function welcomeText(biz: { name: string }, login: string, password?: string, path = "/login") {
  const url = typeof window === "undefined" ? "" : `${window.location.origin}${path}`;
  const joinUrl = `${url}?join=1&email=${encodeURIComponent(login)}`;
  return password
    ? `Your login for ${biz.name} is ready.\nOpen: ${url}\nLogin: ${login}\nTemporary password: ${password}\nYou will choose your own password when you sign in.`
    : `You are invited to ${biz.name}.\nOpen: ${joinUrl}\nChoose your password there with ${login}. You will land straight in ${biz.name}.`;
}

export function CredentialCard({ biz, login, password, onClose, path }: { biz: { name: string }; login: string; password?: string; onClose: () => void; path?: string }) {
  const { toast } = useNotify();
  const text = welcomeText(biz, login, password, path);
  const digits = login.startsWith("+") ? login.replace(/\D/g, "") : "";
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied");
    } catch {
      toast("Could not copy. Select the text and copy it.", "error");
    }
  }
  return (
    <Sheet title={password ? "Login ready" : "Invite saved"} onClose={onClose}>
      <p className="text-sm text-muted">
        {password ? "Send this to the person now. The temporary password is shown only once." : "Send this to the person. They join as soon as they sign up with this email."}
      </p>
      <pre className="whitespace-pre-wrap text-sm bg-sand rounded-2xl p-4 font-sans select-all">{text}</pre>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={copy} className={btnSoft + " min-h-12"}>
          <Copy size={16} aria-hidden /> Copy
        </button>
        <a
          href={`https://wa.me/${digits}?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noreferrer"
          className={btnAccent + " min-h-12"}
        >
          <MessageCircle size={16} aria-hidden /> WhatsApp
        </a>
      </div>
      <button onClick={onClose} className={btnPrimary + " min-h-12"}>Done</button>
    </Sheet>
  );
}

export function PermTicks({ type, value, onChange, base }: { type: Biz["business_type"]; value: string[]; onChange: (v: string[]) => void; base?: string[] }) {
  return (
    <ul className="bg-sand rounded-2xl divide-y divide-white">
      {permsFor(type).map((p) => {
        const on = value.includes(p.key);
        const differs = base && base.includes(p.key) !== on;
        return (
          <li key={p.key}>
            <label className="flex items-start gap-3 px-3.5 py-3 cursor-pointer">
              <input
                type="checkbox"
                checked={on}
                onChange={() => onChange(on ? value.filter((x) => x !== p.key) : [...value, p.key])}
                className="size-5 mt-0.5 accent-[#f97316]"
              />
              <span className="flex-1">
                <span className="block text-sm font-semibold">
                  {p.label}
                  {differs && <span className="ml-2 text-[11px] font-bold text-[#c2410c]">changed</span>}
                </span>
                <span className="block text-xs text-muted">{p.hint}</span>
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

/** People of one business. In the Control Center (default) or, with ownerMode, on the owner's own Staff page. */
export function PeoplePanel({ biz, ownerMode = false }: { biz: Biz; ownerMode?: boolean }) {
  const supabase = supabaseBrowser();
  const { toast, confirm } = useNotify();
  const admin = useAdminOptional();
  const may = admin?.may ?? (() => false);
  const role = admin?.role ?? null;
  const reloadBiz = admin?.reload ?? (async () => {});
  const { templates } = useRoleTemplates(biz.business_type);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Person | null>(null);
  const [cred, setCred] = useState<{ login: string; password?: string } | null>(null);
  const loginPath = useLoginPath(biz.id, biz.allowed_modules?.own_login);
  // Sales can manage people only in businesses they made; the server checks, the screen just hides buttons.
  const canEdit = ownerMode || may("people") || role === "sales";
  // An owner cannot change another owner's login; only the Control Center can.
  const canTouch = (p: Person) => canEdit && !(ownerMode && p.role === "owner");

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_business_people", { p_rid: biz.id });
    if (error) return toast(errorText(error), "error");
    setPeople((data ?? []) as Person[]);
  }, [supabase, biz.id, toast]);
  useEffect(() => {
    load();
  }, [load]);

  const staffUsed = (people ?? []).filter((p) => p.role !== "owner" && (p.kind === "invite" || p.active)).length;
  const nameOf = (p: Person) => p.name || p.login;
  const roleName = (p: Person) => (p.role === "owner" ? "Owner" : templates.find((t) => t.key === p.role_key)?.name ?? p.title ?? "Staff");

  async function remove(p: Person) {
    const ok = await confirm({
      title: p.kind === "invite" ? `Cancel the invite for ${p.login}?` : `Remove ${nameOf(p)} from ${biz.name}?`,
      body: p.kind === "invite" ? "The link stops working." : "They can no longer open this business. Their login stays, so they keep access to any other business they belong to.",
      confirmLabel: p.kind === "invite" ? "Cancel invite" : "Remove",
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.rpc("admin_remove_person", { p_rid: biz.id, p_user: p.user_id, p_invite: p.invite_id });
    if (error) return toast(errorText(error), "error");
    toast(p.kind === "invite" ? "Invite cancelled" : "Removed");
    load();
    reloadBiz();
  }

  async function resetPassword(p: Person) {
    const ok = await confirm({
      title: `Give ${nameOf(p)} a new temporary password?`,
      body: "Their old password stops working at once. They choose their own password the next time they sign in.",
      confirmLabel: "Reset password",
    });
    if (!ok) return;
    const pw = tempPassword();
    const { error } = await supabase.rpc("admin_reset_password", { p_rid: biz.id, p_user: p.user_id, p_password: pw });
    if (error) return toast(errorText(error), "error");
    setCred({ login: p.login, password: pw });
    load();
  }

  async function toggleActive(p: Person) {
    const { error } = await supabase.rpc("admin_update_person", { p_rid: biz.id, p_user: p.user_id, p_patch: { active: !p.active } });
    if (error) return toast(errorText(error), "error");
    toast(p.active ? `${nameOf(p)} turned off` : `${nameOf(p)} turned on`);
    load();
    reloadBiz();
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 px-5 pt-5 pb-3">
        <div className="flex-1 min-w-[180px]">
          <h2 className="text-lg font-bold">People</h2>
          <p className="text-sm text-muted">
            {staffUsed} of {biz.max_staff} staff logins used · owner not counted{ownerMode ? ". Need more? Ask your software provider." : ""}
          </p>
        </div>
        {canEdit && (
          <button onClick={() => setAdding(true)} className={btnPrimary}>
            <Plus size={16} aria-hidden /> Add person
          </button>
        )}
      </div>
      {people === null ? (
        <p className="px-5 pb-5 text-muted text-sm">Loading…</p>
      ) : people.length === 0 ? (
        <div className="px-5 pb-6 text-sm text-muted">Nobody yet. Add the owner first.</div>
      ) : (
        <ul className="divide-y divide-[#f0f0ec]">
          {people.map((p) => (
            <li key={p.user_id ?? p.invite_id} className="px-5 py-3.5 flex flex-wrap items-center gap-3">
              <span className={`size-10 rounded-full grid place-items-center font-bold ${p.role === "owner" ? "bg-[#161616] text-white" : "bg-sand"}`} aria-hidden>
                {p.login.startsWith("+") ? <Phone size={16} /> : p.kind === "invite" ? <Mail size={16} /> : (nameOf(p)[0] ?? "?").toUpperCase()}
              </span>
              <div className="flex-1 min-w-[160px]">
                <div className="font-semibold flex flex-wrap items-center gap-2">
                  {nameOf(p)}
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${p.role === "owner" ? "bg-[#161616] text-white" : "bg-[#fff1e6] text-[#c2410c]"}`}>{roleName(p)}</span>
                  {p.custom && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-sand">own ticks</span>}
                  {p.kind === "invite" && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">invite sent</span>}
                  {p.must_change && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800">temporary password</span>}
                  {p.kind === "member" && !p.active && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">off</span>}
                </div>
                <div className="text-xs text-muted truncate">
                  {p.name ? `${p.login} · ` : ""}
                  {p.kind === "invite" ? `invited ${relTime(p.created_at)}` : p.last_sign_in_at ? `last sign-in ${relTime(p.last_sign_in_at)}` : "never signed in"}
                </div>
              </div>
              {canTouch(p) && (
                <div className="flex gap-1.5">
                  {p.kind === "member" && p.role !== "owner" && (
                    <button onClick={() => setEditing(p)} className={btnSoft}>
                      Role and rights
                    </button>
                  )}
                  {p.kind === "member" && (
                    <button onClick={() => resetPassword(p)} aria-label={`Reset password for ${nameOf(p)}`} title="Reset password" className="size-10 grid place-items-center rounded-full bg-sand hover:bg-[#ebebe6]">
                      <KeyRound size={16} />
                    </button>
                  )}
                  {p.kind === "member" && p.role !== "owner" && (
                    <button onClick={() => toggleActive(p)} aria-label={p.active ? "Turn off" : "Turn on"} title={p.active ? "Turn off" : "Turn on"} className={`size-10 grid place-items-center rounded-full ${p.active ? "bg-sand hover:bg-[#ebebe6]" : "bg-emerald-100 text-emerald-800"}`}>
                      <Power size={16} />
                    </button>
                  )}
                  <button onClick={() => remove(p)} aria-label={`Remove ${nameOf(p)}`} title="Remove" className="size-10 grid place-items-center rounded-full bg-sand hover:bg-rose-100 hover:text-rose-700">
                    <Trash2 size={16} />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="h-2" />

      {adding && (
        <AddPersonSheet
          biz={biz}
          templates={templates}
          hasOwner={ownerMode || (people ?? []).some((p) => p.role === "owner")}
          allowOwner={!ownerMode}
          onClose={() => setAdding(false)}
          onDone={(c) => {
            setAdding(false);
            setCred(c);
            load();
            reloadBiz();
          }}
        />
      )}
      {editing && (
        <EditRightsSheet
          biz={biz}
          person={editing}
          templates={templates}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            load();
          }}
        />
      )}
      {cred && <CredentialCard biz={biz} path={loginPath} login={cred.login} password={cred.password} onClose={() => setCred(null)} />}
    </Card>
  );
}

export interface NewPerson {
  name: string;
  login: string;
  roleKey: string;
  method: "password" | "invite";
  password: string;
  perms: string[] | null;
}

export function PersonFields({ type, templates, value, onChange, allowOwner }: { type: Biz["business_type"]; templates: RoleTemplate[]; value: NewPerson; onChange: (v: NewPerson) => void; allowOwner: boolean }) {
  const [showTicks, setShowTicks] = useState(false);
  const tpl = templates.find((t) => t.key === value.roleKey);
  const isPhone = !!value.login.trim() && !value.login.includes("@");
  const set = (patch: Partial<NewPerson>) => onChange({ ...value, ...patch });
  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Name
        <input value={value.name} onChange={(e) => set({ name: e.target.value })} className={inputCls} placeholder="e.g. Rahul" />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Mobile number or email
        <input
          value={value.login}
          autoCapitalize="none"
          onChange={(e) => {
            const login = e.target.value;
            set({ login, method: login.includes("@") ? value.method : "password" });
          }}
          className={inputCls}
          placeholder="98470 12345 or name@example.com"
        />
        {value.login.trim() && !loginAddress(value.login) && <span className="text-xs font-normal text-rose-700">Enter a 10-digit mobile number or an email.</span>}
      </label>
      <div className="flex flex-col gap-1.5 text-sm font-semibold">
        Role
        <div className="flex flex-wrap gap-2">
          {allowOwner && (
            <button type="button" aria-pressed={value.roleKey === "owner"} onClick={() => set({ roleKey: "owner", perms: null })} className={`h-10 px-4 rounded-full text-sm font-bold ${value.roleKey === "owner" ? "bg-[#161616] text-white" : "bg-sand"}`}>
              Owner
            </button>
          )}
          {templates.map((t) => (
            <button type="button" key={t.key} aria-pressed={value.roleKey === t.key} onClick={() => set({ roleKey: t.key, perms: null })} className={`h-10 px-4 rounded-full text-sm font-bold ${value.roleKey === t.key ? "bg-[#f97316] text-[#161616]" : "bg-sand"}`}>
              {t.name}
            </button>
          ))}
        </div>
        {value.roleKey === "owner" ? (
          <span className="text-xs font-normal text-muted">The owner can do everything in this business, including adding their own staff.</span>
        ) : tpl ? (
          <span className="text-xs font-normal text-muted">
            Can: {tpl.perms.map((k) => PERMS.find((p) => p.key === k)?.label ?? k).join(", ") || "nothing yet"}.{" "}
            <button type="button" onClick={() => setShowTicks((s) => !s)} className="font-bold text-[#c2410c] underline">
              {showTicks ? "Hide ticks" : "Change ticks for this person"}
            </button>
          </span>
        ) : null}
      </div>
      {showTicks && tpl && value.roleKey !== "owner" && (
        <PermTicks type={type} base={tpl.perms} value={value.perms ?? tpl.perms} onChange={(perms) => set({ perms: sorted(perms) === sorted(tpl.perms) ? null : perms })} />
      )}
      <div className="flex flex-col gap-1.5 text-sm font-semibold">
        How they get in
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ["password", "Temporary password", "You send it; they change it"],
              ["invite", "Invite link", "Email only; they sign up"],
            ] as const
          ).map(([k, l, h]) => {
            const off = k === "invite" && isPhone;
            return (
              <button type="button" key={k} disabled={off} aria-pressed={value.method === k} onClick={() => set({ method: k })} className={`text-left rounded-2xl p-3 disabled:opacity-40 ${value.method === k ? "bg-[#fff1e6] ring-2 ring-[#f97316]" : "bg-sand"}`}>
                <div className="text-sm font-bold">{l}</div>
                <div className="text-xs font-normal text-muted">{off ? "Needs an email" : h}</div>
              </button>
            );
          })}
        </div>
      </div>
      {value.method === "password" && (
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Temporary password
          <div className="flex gap-2">
            <input value={value.password} onChange={(e) => set({ password: e.target.value })} className={inputCls + " font-mono"} />
            <button type="button" onClick={() => set({ password: tempPassword() })} className={btnSoft + " shrink-0"}>
              New
            </button>
          </div>
          <span className="text-xs font-normal text-muted">If this login already exists, their current password stays and this one is not used.</span>
        </label>
      )}
    </div>
  );
}

export function emptyPerson(roleKey = "owner"): NewPerson {
  return { name: "", login: "", roleKey, method: "password", password: tempPassword(), perms: null };
}

export function checkPerson(p: NewPerson): string | null {
  if (!loginAddress(p.login)) return "Enter a 10-digit mobile number or an email.";
  if (!p.roleKey) return "Pick a role.";
  if (p.method === "invite" && !p.login.includes("@")) return "An invite link needs an email.";
  if (p.method === "password" && p.password.length < 8) return "The temporary password needs at least 8 characters.";
  return null;
}

export async function addPerson(rid: string, p: NewPerson) {
  return supabaseBrowser().rpc("admin_add_person", {
    p_rid: rid,
    p_name: p.name.trim(),
    p_login: p.login.trim(),
    p_role_key: p.roleKey,
    p_method: p.method,
    p_password: p.method === "password" ? p.password : null,
    p_perms: p.perms,
  });
}

function AddPersonSheet({ biz, templates, hasOwner, allowOwner = true, onClose, onDone }: { biz: Biz; templates: RoleTemplate[]; hasOwner: boolean; allowOwner?: boolean; onClose: () => void; onDone: (c: { login: string; password?: string }) => void }) {
  const { toast } = useNotify();
  const [p, setP] = useState<NewPerson>(() => emptyPerson(hasOwner ? "" : "owner"));
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (hasOwner && !p.roleKey && templates[0]) setP((x) => ({ ...x, roleKey: templates[0].key }));
  }, [hasOwner, templates, p.roleKey]);

  async function save() {
    const bad = checkPerson(p);
    if (bad) return toast(bad, "error");
    setBusy(true);
    const { data, error } = await addPerson(biz.id, p);
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    const r = data as { kind: string; login: string; new_login?: boolean };
    toast(r.kind === "invite" ? "Invite saved" : r.new_login ? "Login made" : "Added. They use their existing password.");
    onDone({ login: r.login, password: r.kind === "member" && r.new_login ? p.password : undefined });
  }

  return (
    <Sheet title={`Add person to ${biz.name}`} onClose={onClose}>
      <PersonFields type={biz.business_type} templates={templates} value={p} onChange={setP} allowOwner={allowOwner} />
      <button disabled={busy} onClick={save} className={btnPrimary + " min-h-12"}>
        {busy ? "Adding…" : "Add person"}
      </button>
    </Sheet>
  );
}

function EditRightsSheet({ biz, person, templates, onClose, onDone }: { biz: Biz; person: Person; templates: RoleTemplate[]; onClose: () => void; onDone: () => void }) {
  const { toast } = useNotify();
  const supabase = supabaseBrowser();
  const [roleKey, setRoleKey] = useState(person.role_key ?? templates[0]?.key ?? "");
  const tpl = templates.find((t) => t.key === roleKey);
  const [perms, setPerms] = useState<string[]>(person.perms);
  const [name, setName] = useState(person.name ?? "");
  const [busy, setBusy] = useState(false);
  const same = useMemo(() => !!tpl && sorted(perms) === sorted(tpl.perms), [perms, tpl]);

  function pickRole(k: string) {
    setRoleKey(k);
    setPerms(templates.find((t) => t.key === k)?.perms ?? []);
  }

  async function save() {
    setBusy(true);
    const patch: Record<string, unknown> = { name };
    if (roleKey !== person.role_key) patch.role_key = roleKey;
    patch.perms = same ? null : (perms as Perm[]);
    const { error } = await supabase.rpc("admin_update_person", { p_rid: biz.id, p_user: person.user_id, p_patch: patch });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    toast("Saved");
    onDone();
  }

  return (
    <Sheet title={person.name || person.login} onClose={onClose}>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
      </label>
      <div className="flex flex-col gap-1.5 text-sm font-semibold">
        Role
        <div className="flex flex-wrap gap-2">
          {templates.map((t) => (
            <button key={t.key} aria-pressed={roleKey === t.key} onClick={() => pickRole(t.key)} className={`h-10 px-4 rounded-full text-sm font-bold ${roleKey === t.key ? "bg-[#f97316] text-[#161616]" : "bg-sand"}`}>
              {t.name}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between text-sm font-semibold">
        What they can do
        {!same && tpl && (
          <button onClick={() => setPerms(tpl.perms)} className="text-xs font-bold text-[#c2410c] underline">
            Use the {tpl.name} ticks
          </button>
        )}
      </div>
      <PermTicks type={biz.business_type} base={tpl?.perms} value={perms} onChange={setPerms} />
      <p className="text-xs text-muted">
        {same ? `Follows the ${tpl?.name} role: when you change that role in Roles and rights, this person changes too.` : "Own ticks: this person keeps these even when the role changes."}
      </p>
      <button disabled={busy} onClick={save} className={btnPrimary + " min-h-12"}>
        {busy ? "Saving…" : "Save"}
      </button>
    </Sheet>
  );
}

export function ActivityPanel({ rid }: { rid?: string }) {
  const supabase = supabaseBrowser();
  const [rows, setRows] = useState<{ id: number; at: string; actor_email: string | null; action: string; business: string | null; detail: Record<string, unknown> }[] | null>(null);
  useEffect(() => {
    supabase.rpc("admin_list_activity", { p_rid: rid ?? null, p_limit: 60 }).then(({ data }) => setRows((data ?? []) as never));
  }, [supabase, rid]);
  return (
    <Card>
      <div className="px-5 pt-5 pb-2">
        <h2 className="text-lg font-bold">Activity</h2>
        <p className="text-sm text-muted">Who changed what in the Control Center.</p>
      </div>
      {rows === null ? (
        <p className="px-5 pb-5 text-sm text-muted">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-muted">Nothing yet. Changes made from now on are listed here.</p>
      ) : (
        <ul className="divide-y divide-[#f0f0ec] pb-2">
          {rows.map((r) => (
            <li key={r.id} className="px-5 py-3 flex gap-3 items-start">
              <span className="size-8 rounded-full bg-sand grid place-items-center shrink-0" aria-hidden>
                <UserRound size={14} />
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-sm">
                  <strong>{ACTION_TEXT(r.action)}</strong>
                  {detailText(r.detail)}
                  {!rid && r.business ? <span className="text-muted"> · {r.business}</span> : null}
                </div>
                <div className="text-xs text-muted">
                  {r.actor_email ?? "system"} · {relTime(r.at)}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const ACTION_TEXT = (a: string) => ACTION_LABEL[a] ?? a;
function detailText(d: Record<string, unknown>) {
  const bits: string[] = [];
  if (typeof d.login === "string") bits.push(d.login);
  if (typeof d.name === "string") bits.push(d.name);
  if (typeof d.email === "string") bits.push(d.email);
  if (typeof d.role === "string") bits.push(d.role);
  if (typeof d.people_updated === "number" && d.people_updated > 0) bits.push(`${d.people_updated} people updated`);
  return bits.length ? ` · ${bits.join(" · ")}` : "";
}
