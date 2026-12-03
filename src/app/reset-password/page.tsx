"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";

/** Opened from the reset email: set a new password. */
function Reset() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const params = useSearchParams();
  const [ready, setReady] = useState<"wait" | "ok" | "bad">("wait");
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const code = params.get("code");
      if (code) {
        const { error: e } = await supabase.auth.exchangeCodeForSession(code);
        if (e && alive) {
          setError(errorText(e));
          return setReady("bad");
        }
      }
      // Older-style links put the session in the URL hash; the client picks it up by itself.
      for (let i = 0; i < 10; i++) {
        const { data } = await supabase.auth.getSession();
        if (data.session) {
          if (!alive) return;
          const { data: adm } = await supabase.from("platform_admins").select("user_id").eq("user_id", data.session.user.id).maybeSingle();
          setIsAdmin(Boolean(adm));
          return setReady("ok");
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      if (alive) setReady("bad");
    })();
    return () => {
      alive = false;
    };
  }, [supabase, params]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (pw.length < 8) return setError("Use at least 8 characters.");
    if (pw !== again) return setError("The two passwords do not match.");
    setBusy(true);
    const { error: err } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (err) return setError(errorText(err));
    router.replace(isAdmin ? "/admin" : "/pos");
    router.refresh();
  }

  return (
    <main className="min-h-screen grid place-items-center p-6">
      <form onSubmit={save} className="w-full max-w-sm bg-white border border-line rounded-2xl p-6 flex flex-col gap-4">
        <h1 className="font-display text-2xl font-bold">Set a new password</h1>
        {ready === "wait" && <p className="text-muted">Checking your link…</p>}
        {ready === "bad" && (
          <>
            <p className="text-sm text-nonveg">{error || "This link has expired or was already used."} Ask for a new one from the sign-in page.</p>
            <a href="/login" className="min-h-12 rounded-xl bg-brand text-white font-bold grid place-items-center">Back to sign in</a>
          </>
        )}
        {ready === "ok" && (
          <>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              New password
              <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className="min-h-12 rounded-xl border border-line px-3 font-normal" />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              New password again
              <input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className="min-h-12 rounded-xl border border-line px-3 font-normal" />
            </label>
            {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
            <button disabled={busy} className="min-h-12 rounded-xl bg-brand text-white font-bold disabled:opacity-60">
              {busy ? "Saving…" : "Save and sign in"}
            </button>
          </>
        )}
      </form>
    </main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <Reset />
    </Suspense>
  );
}
