"use client";

import { loginAddress } from "@/lib/admin";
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
        const { error } = await supabase.auth.signInWithPassword({ email: loginAddress(email) ?? email.trim(), password });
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
    <main className="min-h-screen grid place-items-center p-4 bg-sidebar">
      <form onSubmit={submit} className="w-full max-w-sm bg-white rounded-[28px] p-6 md:p-7 flex flex-col gap-4 shadow-[var(--shadow-float)]">
        <div>
          <span className="size-12 rounded-full bg-bright text-on-bright grid place-items-center font-extrabold text-lg mb-3" aria-hidden>P</span>
          <h1 className="font-display">POS</h1>
          <p className="text-sm text-muted">{mode === "signin" ? "Sign in to start billing" : "Create an account (owner or invited staff)"}</p>
        </div>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          {mode === "signin" ? "Email or mobile number" : "Email"}
          <input
            type={mode === "signin" ? "text" : "email"}
            inputMode={mode === "signin" ? "email" : "email"}
            autoCapitalize="none"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-h-12 border border-line rounded-2xl px-4 font-normal text-base"
            placeholder={mode === "signin" ? "Email or 98470 12345" : "owner@yourhotel.com"}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Password
          <input
            type="password"
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-12 border border-line rounded-2xl px-4 font-normal text-base"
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
          className="min-h-12 rounded-full bg-brand text-white font-bold disabled:opacity-60"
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
