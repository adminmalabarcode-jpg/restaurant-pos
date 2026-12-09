"use client";

import { useState } from "react";
import { KeyRound } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { Sheet } from "@/components/Sheet";
import { useNotify } from "@/components/Notify";

/** "Forgot password?" — emails a link to /reset-password. */
export function ForgotPassword({ initialEmail = "", className = "" }: { initialEmail?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  async function send() {
    setError("");
    setMsg("");
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter the email you sign in with.");
    setBusy(true);
    const { error: e } = await supabaseBrowser().auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` });
    setBusy(false);
    if (e) return setError(errorText(e));
    setMsg("If this email has an account, a link to set a new password is on its way. Check your inbox and spam folder.");
  }

  return (
    <>
      <button type="button" onClick={() => { setEmail(initialEmail); setOpen(true); }} className={className || "text-sm text-muted underline"}>
        Forgot password?
      </button>
      {open && (
        <Sheet title="Reset your password" onClose={() => setOpen(false)}>
          <p className="text-sm text-muted">We will email you a link. Open it on this device to set a new password.</p>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Email
            <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} className="min-h-12 rounded-xl border border-line px-3 font-normal" />
          </label>
          {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
          {msg && <p className="text-sm text-ok">{msg}</p>}
          <button disabled={busy} onClick={send} className="min-h-12 rounded-2xl bg-brand text-white font-bold disabled:opacity-50">
            {busy ? "Sending…" : "Send reset link"}
          </button>
        </Sheet>
      )}
    </>
  );
}

/** Signed-in user changes their own password (checks the current one first). */
export function ChangePasswordButton({ className = "" }: { className?: string }) {
  const { toast } = useNotify();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setError("");
    if (next.length < 8) return setError("Use at least 8 characters.");
    if (next !== again) return setError("The two new passwords do not match.");
    if (next === current) return setError("The new password is the same as the old one.");
    setBusy(true);
    const supabase = supabaseBrowser();
    try {
      const { data } = await supabase.auth.getUser();
      const email = data.user?.email;
      if (!email) throw new Error("Please sign in again.");
      const { error: wrong } = await supabase.auth.signInWithPassword({ email, password: current });
      if (wrong) throw new Error("Current password is wrong.");
      const { error: e } = await supabase.auth.updateUser({ password: next });
      if (e) throw e;
      await supabase.rpc("password_changed");
      toast("Password changed");
      setOpen(false);
      setCurrent("");
      setNext("");
      setAgain("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const field = "min-h-12 rounded-xl border border-line px-3 font-normal";
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className || "min-h-11 px-4 rounded-xl border border-line font-semibold flex items-center gap-2"}>
        <KeyRound size={18} aria-hidden /> Change password
      </button>
      {open && (
        <Sheet title="Change password" onClose={() => setOpen(false)}>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Current password
            <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={field} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            New password
            <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={field} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            New password again
            <input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} className={field} />
          </label>
          {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
          <button disabled={busy} onClick={save} className="min-h-12 rounded-2xl bg-brand text-white font-bold disabled:opacity-50">
            {busy ? "Saving…" : "Save new password"}
          </button>
        </Sheet>
      )}
    </>
  );
}
