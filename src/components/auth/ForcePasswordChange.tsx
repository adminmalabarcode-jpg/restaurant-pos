"use client";

import { useState } from "react";
import { KeyRound, LogOut } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";

/** First sign-in with a temporary password: the person picks their own before anything else. */
export function ForcePasswordChange({ onDone }: { onDone: () => void }) {
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (next.length < 8) return setError("Use at least 8 characters.");
    if (next !== again) return setError("The two passwords do not match.");
    setBusy(true);
    const supabase = supabaseBrowser();
    const { error: err } = await supabase.auth.updateUser({ password: next });
    if (err) {
      setBusy(false);
      return setError(/same/i.test(err.message) ? "Pick a password different from the temporary one." : errorText(err));
    }
    await supabase.rpc("password_changed");
    setBusy(false);
    onDone();
  }

  async function signOut() {
    await supabaseBrowser().auth.signOut();
    window.location.href = "/login";
  }

  return (
    <main className="min-h-screen grid place-items-center p-4 bg-sidebar">
      <form onSubmit={save} className="w-full max-w-sm bg-white rounded-[28px] p-6 md:p-7 flex flex-col gap-4">
        <span className="size-12 rounded-full bg-bright text-on-bright grid place-items-center" aria-hidden>
          <KeyRound size={22} />
        </span>
        <div>
          <h1 className="font-display">Choose your password</h1>
          <p className="text-sm text-muted mt-1">You signed in with a temporary password. Pick your own to continue. Only you will know it.</p>
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          New password
          <input type={show ? "text" : "password"} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className="min-h-12 border border-line rounded-2xl px-4 font-normal text-base" />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Type it again
          <input type={show ? "text" : "password"} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className="min-h-12 border border-line rounded-2xl px-4 font-normal text-base" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="size-5 accent-brand" />
          Show password
        </label>
        {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
        <button disabled={busy} className="min-h-12 rounded-full bg-brand text-white font-bold disabled:opacity-60">{busy ? "Saving…" : "Save and continue"}</button>
        <button type="button" onClick={signOut} className="min-h-11 rounded-full text-sm font-semibold text-muted flex items-center justify-center gap-2">
          <LogOut size={16} aria-hidden /> Sign out
        </button>
      </form>
    </main>
  );
}
