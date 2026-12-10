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
  // Account creation is only for people who came from an invite link (?join=1).
  const invited = params.get("join") === "1";
  const [mode, setMode] = useState<"signin" | "signup">(invited ? "signup" : "signin");
  const [email, setEmail] = useState(params.get("email") ?? "");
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
    <main className="min-h-screen flex flex-col items-center justify-center gap-6 p-4 bg-[#f3f3f1]">
      <form onSubmit={submit} className="w-full max-w-sm bg-white rounded-[28px] p-6 md:p-7 flex flex-col gap-4 shadow-[var(--shadow-float)]">
        <div>
          <div className="flex items-center gap-2.5 mb-5">
            <span className="size-10 rounded-xl bg-[#141414] text-[#f97316] grid place-items-center font-extrabold text-[15px]" aria-hidden>MC</span>
            <span className="font-extrabold text-lg tracking-tight">Malabar Code</span>
          </div>
          <h1 className="font-display text-2xl">{mode === "signin" ? "Sign in to your business" : "Join your team"}</h1>
          <p className="text-sm text-muted mt-1">{mode === "signin" ? "Use the login your business gave you." : "Create your password to accept the invite."}</p>
        </div>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          {mode === "signin" ? "Email or mobile number" : "Email"}
          <input
            type={mode === "signin" ? "text" : "email"}
            inputMode="email"
            autoCapitalize="none"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-h-12 border border-line rounded-2xl px-4 font-normal text-base"
            placeholder={mode === "signin" ? "Email or mobile number" : "The email you were invited with"}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          {mode === "signin" ? "Password" : "Choose a password (8+ characters)"}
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
        <button type="submit" disabled={busy} className="min-h-12 rounded-full bg-[#141414] text-white font-bold disabled:opacity-60">
          {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
        </button>
        {invited && (
          <button type="button" onClick={() => setMode(mode === "signin" ? "signup" : "signin")} className="min-h-11 text-sm text-muted underline">
            {mode === "signin" ? "First time here? Create your password" : "Already have a password? Sign in"}
          </button>
        )}
      </form>
      <p className="text-sm text-muted text-center">
        New business?{" "}
        <a
          href="https://wa.me/918943906416?text=Hi%2C%20I%20would%20like%20a%20free%20demo%20of%20Malabar%20Code"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-[#c2410c] underline"
        >
          Get a free demo
        </a>
      </p>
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
