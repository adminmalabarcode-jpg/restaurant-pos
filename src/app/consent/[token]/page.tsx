"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { CheckCircle2, FileText } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { applyTheme } from "@/lib/theme";
import { errorText } from "@/lib/format";
import { SignaturePad } from "@/components/lodge/SignaturePad";

type Form = { id: string; title: string; body: string; needs_signature: boolean; required: boolean; signed_name: string | null; signed_at: string | null };
type Page = { hotel: string; logo_url: string | null; brand_color: string; sidebar_color: string; phone: string | null; guest_name: string; check_in: string; check_out: string; room_type: string; forms: Form[] };

const day = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });

/** The guest's own page: one form at a time, read, tick, type name, sign. No login. */
export default function ConsentPage() {
  const supabase = supabaseBrowser();
  const { token } = useParams<{ token: string }>();
  const [page, setPage] = useState<Page | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [sig, setSig] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("consent_page", { p_token: token });
    const p = (data ?? null) as Page | null;
    setPage(p);
    if (p) {
      applyTheme(p.brand_color, p.sidebar_color, "light");
      setName((n) => n || p.guest_name);
    }
  }, [supabase, token]);

  useEffect(() => {
    load();
  }, [load]);

  if (page === undefined) return <main className="min-h-dvh grid place-items-center text-muted">Loading…</main>;
  if (page === null)
    return (
      <main className="min-h-dvh grid place-items-center p-6 text-center">
        <div className="max-w-sm flex flex-col gap-2">
          <h1 className="font-display text-2xl font-extrabold">This link has expired</h1>
          <p className="text-muted">Please ask the hotel to send you a new link.</p>
        </div>
      </main>
    );

  const forms = page.forms;
  const left = forms.filter((f) => !f.signed_at);
  const current = left[0];
  const doneCount = forms.length - left.length;

  async function sign() {
    if (!current) return;
    setBusy(true);
    setError("");
    const { error } = await supabase.rpc("consent_sign", {
      p_token: token, p_form: current.id, p_name: name.trim(), p_signature: current.needs_signature ? sig : null, p_agree: agree,
      p_user_agent: typeof navigator !== "undefined" ? navigator.userAgent : null,
    });
    setBusy(false);
    if (error) return setError(errorText(error));
    setAgree(false);
    setSig(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
    load();
  }

  return (
    <main className="min-h-dvh bg-sand">
      <div className="max-w-xl mx-auto px-4 py-6 flex flex-col gap-4 pb-[calc(24px+env(safe-area-inset-bottom))]">
        <header className="flex items-center gap-3">
          {page.logo_url ? <img src={page.logo_url} alt="" className="size-12 rounded-2xl object-cover" /> : <div className="size-12 rounded-2xl bg-brand" aria-hidden />}
          <div className="min-w-0">
            <h1 className="font-display text-xl font-extrabold truncate">{page.hotel}</h1>
            <p className="text-sm text-muted">{page.guest_name} · {day(page.check_in)} – {day(page.check_out)} · {page.room_type}</p>
          </div>
        </header>

        {forms.length > 1 && (
          <div aria-label={`${doneCount} of ${forms.length} signed`} className="flex gap-1.5">
            {forms.map((f) => <span key={f.id} className={`h-1.5 flex-1 rounded-full ${f.signed_at ? "bg-brand" : f.id === current?.id ? "bg-ink/40" : "bg-track"}`} />)}
          </div>
        )}

        {current ? (
          <section className="bg-white rounded-3xl p-5 flex flex-col gap-4 shadow-[var(--shadow-card)]">
            <div className="flex items-center gap-2 text-xs font-extrabold text-muted uppercase tracking-wider">
              <FileText size={14} aria-hidden /> Form {doneCount + 1} of {forms.length}
            </div>
            <h2 className="font-display text-2xl font-extrabold leading-tight">{current.title}</h2>
            <div className="text-[15px] leading-relaxed whitespace-pre-wrap text-ink-2 max-h-[50vh] overflow-auto rounded-2xl bg-sand/60 p-4">{current.body}</div>
            <label className="flex items-start gap-3 min-h-12 cursor-pointer">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="size-6 mt-0.5 accent-[var(--color-brand)]" />
              <span className="font-semibold">I have read this and I agree.</span>
            </label>
            <label className="flex flex-col gap-1 text-xs font-bold text-muted">
              Full name
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className="min-h-12 rounded-2xl border border-line px-4 text-[16px] text-ink bg-white" />
            </label>
            {current.needs_signature && <SignaturePad key={current.id} onChange={setSig} />}
            {error && <p role="alert" className="text-sm font-semibold text-nonveg">{error}</p>}
            <button disabled={busy || !agree || name.trim().length < 2 || (current.needs_signature && !sig)} onClick={sign}
              className="min-h-14 rounded-2xl bg-brand text-white font-extrabold text-[16px] disabled:opacity-40">
              {busy ? "Saving…" : left.length > 1 ? "Agree and continue" : "Agree and finish"}
            </button>
          </section>
        ) : (
          <section className="bg-white rounded-3xl p-6 flex flex-col items-center text-center gap-3 shadow-[var(--shadow-card)]">
            <CheckCircle2 size={48} className="text-brand" aria-hidden />
            <h2 className="font-display text-2xl font-extrabold">All done, thank you</h2>
            <p className="text-muted">The hotel has your signed forms. Show your ID at the front desk when you arrive.</p>
            <ul className="w-full text-left text-sm flex flex-col gap-1.5 mt-2">
              {forms.map((f) => <li key={f.id} className="flex justify-between gap-3"><span>{f.title}</span><span className="text-muted">Signed by {f.signed_name}</span></li>)}
            </ul>
          </section>
        )}
        <p className="text-center text-xs text-muted">Your signature is shared only with {page.hotel}.{page.phone ? ` Questions? Call ${page.phone}.` : ""}</p>
      </div>
    </main>
  );
}
