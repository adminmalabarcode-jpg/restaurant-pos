"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { ForgotPassword } from "@/components/auth/PasswordTools";

/** Only go back to a page of this app after signing in (never to another site). */
function safeNext(next: string | null) {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/home";
  return next;
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    if (!email.trim() || password.length < (mode === "signup" ? 8 : 6)) {
      setError(mode === "signup" ? "Enter your email and a password of at least 8 characters." : "Enter your email and password.");
      return;
    }
    setBusy(true);
    const supabase = supabaseBrowser();
    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        router.replace(safeNext(params.get("next")));
        router.refresh();
      } else {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
        if (error) throw error;
        if (data.session) {
          router.replace("/home");
          router.refresh();
        } else {
          setInfo("Account created. Check your email to confirm it, then sign in.");
          setMode("signin");
        }
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen grid place-items-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm bg-white border border-line rounded-2xl p-6 flex flex-col gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">POS</h1>
          <p className="text-sm text-muted">{mode === "signin" ? "Sign in to start billing" : "Create an account (owner or invited staff)"}</p>
        </div>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Email
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-h-11 border border-line rounded-xl px-3 font-normal text-base"
            placeholder="owner@yourhotel.com"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Password
          <input
            type="password"
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-11 border border-line rounded-xl px-3 font-normal text-base"
          />
        </label>
        {mode === "signin" && (
          <div className="-mt-2 text-right">
            <ForgotPassword initialEmail={email} className="text-sm font-semibold text-brand" />
          </div>
        )}
        {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
        {info && <p className="text-sm text-ok">{info}</p>}
        <button
          type="submit"
          disabled={busy}
          className="min-h-12 rounded-xl bg-brand text-white font-bold disabled:opacity-60"
        >
          {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
        </button>
        <button
          type="button"
          onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
          className="text-sm text-muted underline"
        >
          {mode === "signin" ? "New here? Create an account" : "Have an account? Sign in"}
        </button>
      </form>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
