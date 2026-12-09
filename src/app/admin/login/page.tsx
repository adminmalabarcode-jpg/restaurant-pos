"use client";

import { loginAddress } from "@/lib/admin";
import { Suspense, useState } from "react";
import { ForgotPassword } from "@/components/auth/PasswordTools";
import { useRouter, useSearchParams } from "next/navigation";
import { BarChart3, Building2, Eye, EyeOff, Lock, Mail, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";

function AdminLogin() {
  const router = useRouter();
  const denied = useSearchParams().get("denied") === "1";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(denied ? "This account is not a super admin." : "");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!email.trim() || !password) return setError("Enter your email and password.");
    setBusy(true);
    const supabase = supabaseBrowser();
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: loginAddress(email) ?? email.trim(), password });
      if (error) throw error;
      const { data: ok } = await supabase.rpc("is_platform_admin");
      if (!ok) {
        await supabase.auth.signOut();
        throw new Error("This account is not a super admin.");
      }
      router.replace("/admin");
      router.refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen grid lg:grid-cols-2 bg-slate-950">
      {/* Brand side */}
      <section className="hidden lg:flex flex-col justify-between p-12 text-white relative overflow-hidden">
        <div className="absolute -top-40 -left-40 size-[520px] rounded-full bg-indigo-600/30 blur-3xl" aria-hidden />
        <div className="absolute -bottom-48 -right-24 size-[460px] rounded-full bg-violet-600/25 blur-3xl" aria-hidden />
        <div className="relative flex items-center gap-3">
          <span className="size-11 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 grid place-items-center shadow-lg shadow-indigo-900/50">
            <ShieldCheck size={22} aria-hidden />
          </span>
          <span className="font-display text-xl font-bold">Control Center</span>
        </div>
        <div className="relative flex flex-col gap-6 max-w-md">
          <h1 className="font-display text-4xl font-bold leading-tight">Run every business from one place.</h1>
          <ul className="flex flex-col gap-4 text-slate-300">
            {[
              [Building2, "Create restaurants, shops and salons for your customers"],
              [SlidersHorizontal, "Choose features, staff limits and plan for each one"],
              [BarChart3, "See sales, trials and renewals at a glance"],
            ].map(([Icon, text], i) => {
              const I = Icon as typeof Building2;
              return (
                <li key={i} className="flex items-center gap-3">
                  <span className="size-9 rounded-xl bg-white/10 grid place-items-center shrink-0">
                    <I size={18} aria-hidden />
                  </span>
                  {text as string}
                </li>
              );
            })}
          </ul>
        </div>
        <p className="relative text-xs text-slate-500">Only for the software provider. Business staff sign in at the normal login.</p>
      </section>

      {/* Form side */}
      <section className="flex items-center justify-center p-6 bg-slate-50 lg:rounded-l-[32px]">
        <form onSubmit={submit} className="w-full max-w-sm flex flex-col gap-5">
          <div className="lg:hidden flex items-center gap-3">
            <span className="size-11 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 grid place-items-center text-white">
              <ShieldCheck size={22} aria-hidden />
            </span>
            <span className="font-display text-xl font-bold text-slate-900">Control Center</span>
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900">Super admin sign in</h2>
            <p className="text-sm text-slate-500 mt-1">Use your super admin email and password.</p>
          </div>

          <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
            Email
            <span className="flex items-center gap-2 bg-white rounded-xl ring-1 ring-slate-200 focus-within:ring-2 focus-within:ring-indigo-500 px-3 min-h-12">
              <Mail size={18} className="text-slate-400" aria-hidden />
              <input
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="flex-1 min-w-0 bg-transparent outline-none text-base text-slate-900"
              />
            </span>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
            Password
            <span className="flex items-center gap-2 bg-white rounded-xl ring-1 ring-slate-200 focus-within:ring-2 focus-within:ring-indigo-500 px-3 min-h-12">
              <Lock size={18} className="text-slate-400" aria-hidden />
              <input
                type={show ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="flex-1 min-w-0 bg-transparent outline-none text-base text-slate-900"
              />
              <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} className="text-slate-400 p-1">
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </span>
          </label>

          <div className="-mt-2 text-right">
            <ForgotPassword initialEmail={email} className="text-sm font-semibold text-indigo-600" />
          </div>
          {error && (
            <p role="alert" className="text-sm text-rose-700 bg-rose-50 ring-1 ring-rose-200 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          <button
            disabled={busy}
            className="min-h-12 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold shadow-sm shadow-indigo-600/30 disabled:opacity-60"
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense>
      <AdminLogin />
    </Suspense>
  );
}
