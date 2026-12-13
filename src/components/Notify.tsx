"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

type Kind = "ok" | "error" | "info" | "warn";

interface ToastOptions {
  /** A bold first line; the text goes under it. */
  title?: string;
  /** A button on the message, e.g. Retry. */
  action?: { label: string; onClick: () => void };
}

interface Toast extends ToastOptions {
  id: number;
  kind: Kind;
  text: string;
  ms: number;
}

interface ConfirmOptions {
  title: string;
  body?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface NotifyValue {
  /** Short message at the top of the screen. Errors stay a little longer. */
  toast: (text: string, kind?: Kind, opts?: ToastOptions) => void;
  /** In-app yes/no box. Resolves true when the person confirms. */
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
}

const NotifyContext = createContext<NotifyValue | null>(null);

export function useNotify(): NotifyValue {
  const ctx = useContext(NotifyContext);
  if (!ctx) throw new Error("useNotify must be used inside NotifyProvider");
  return ctx;
}

const ICON = { ok: CheckCircle2, error: XCircle, info: Info, warn: AlertTriangle };
/** Card tint, border, icon tile and title colour for each kind. */
const STYLE: Record<Kind, { card: string; tile: string; title: string }> = {
  ok: { card: "bg-[#f0fbf4] border-[#bbf7d0]", tile: "#15803d", title: "text-[#166534]" },
  error: { card: "bg-[#fef2f2] border-[#fecaca]", tile: "#dc2626", title: "text-[#991b1b]" },
  info: { card: "bg-[#eef2ff] border-[#c7d2fe]", tile: "#4f46e5", title: "text-[#3730a3]" },
  warn: { card: "bg-[#fffbeb] border-[#fde68a]", tile: "#d97706", title: "text-[#92400e]" },
};

export function NotifyProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [ask, setAsk] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const toast = useCallback(
    (text: string, kind: Kind = "ok", opts: ToastOptions = {}) => {
      const id = nextId.current++;
      // Errors and messages with a button stay longer, so there is time to act.
      const ms = kind === "error" || opts.action ? 8000 : 4000;
      // Same message twice in a row replaces the old one instead of stacking.
      setToasts((t) => [...t.filter((x) => x.text !== text).slice(-2), { id, kind, text, ms, ...opts }]);
      window.setTimeout(() => dismiss(id), ms);
    },
    [dismiss],
  );

  const confirm = useCallback(
    (opts: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setAsk({ ...opts, resolve });
      }),
    [],
  );

  function answer(v: boolean) {
    ask?.resolve(v);
    setAsk(null);
  }

  // Escape closes the question box as "no".
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!ask) return;
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") answer(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);

  return (
    <NotifyContext.Provider value={{ toast, confirm }}>
      {children}

      <div
        className="no-print fixed top-[calc(12px+env(safe-area-inset-top))] left-3 right-3 md:left-auto md:right-6 md:top-6 md:w-[380px] z-[90] flex flex-col gap-2 pointer-events-none"
        aria-live="polite"
      >
        {toasts.map((t) => {
          const Icon = ICON[t.kind];
          const st = STYLE[t.kind];
          return (
            <div
              key={t.id}
              role={t.kind === "error" ? "alert" : "status"}
              className={`pointer-events-auto relative overflow-hidden rounded-[20px] border shadow-[0_24px_50px_-20px_rgba(20,20,20,.45)] p-3.5 flex items-start gap-3 text-sm animate-[mc-drop_.35s_cubic-bezier(.2,.8,.2,1)_both] md:animate-[mc-slidein_.4s_cubic-bezier(.2,.8,.2,1)_both] ${st.card}`}
            >
              <span className="size-9 shrink-0 rounded-xl grid place-items-center text-white mc-pop" style={{ background: st.tile }}><Icon size={18} aria-hidden /></span>
              <span className="flex-1 min-w-0 pt-0.5">
                {t.title ? (
                  <>
                    <span className={`block font-extrabold ${st.title}`}>{t.title}</span>
                    <span className="block text-ink-2">{t.text}</span>
                  </>
                ) : (
                  <span className={`block font-bold ${st.title}`}>{t.text}</span>
                )}
              </span>
              {t.action && (
                <button
                  onClick={() => {
                    t.action?.onClick();
                    dismiss(t.id);
                  }}
                  className="shrink-0 h-9 px-3 rounded-xl text-white text-xs font-extrabold"
                  style={{ background: st.tile }}
                >
                  {t.action.label}
                </button>
              )}
              <button aria-label="Dismiss" onClick={() => dismiss(t.id)} className="shrink-0 size-8 -mr-1 grid place-items-center rounded-lg text-muted hover:bg-black/5">
                <X size={16} />
              </button>
              <span aria-hidden className="absolute left-0 bottom-0 h-[3px] opacity-50" style={{ background: st.tile, animation: `mc-timer ${t.ms}ms linear both` }} />
            </div>
          );
        })}
      </div>

      {ask && (
        <div
          className="no-print fixed inset-0 z-[85] bg-ink/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="alertdialog"
          aria-modal
          aria-labelledby="confirm-title"
          onClick={() => answer(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full sm:max-w-sm rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(20px+env(safe-area-inset-bottom))] flex flex-col gap-4 animate-[mc-up_.3s_cubic-bezier(.2,.8,.2,1)_both] sm:animate-[mc-rise_.3s_ease_both]"
          >
            <div className="flex gap-3">
              {ask.danger && <span className="size-11 shrink-0 rounded-[14px] bg-[#fdecec] grid place-items-center"><AlertTriangle size={22} className="text-nonveg" aria-hidden /></span>}
              <div>
                <h2 id="confirm-title" className="font-display text-xl font-medium">{ask.title}</h2>
                {ask.body && <p className="text-sm text-muted mt-1">{ask.body}</p>}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => answer(false)} className="min-h-12 rounded-2xl border border-line font-bold">
                {ask.cancelLabel ?? "Cancel"}
              </button>
              <button
                ref={okRef}
                onClick={() => answer(true)}
                className={`min-h-12 rounded-2xl font-extrabold text-white ${ask.danger ? "bg-nonveg" : "bg-brand"}`}
              >
                {ask.confirmLabel ?? "OK"}
              </button>
            </div>
          </div>
        </div>
      )}
    </NotifyContext.Provider>
  );
}
