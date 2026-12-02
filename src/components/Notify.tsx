"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

type Kind = "ok" | "error" | "info" | "warn";

interface Toast {
  id: number;
  kind: Kind;
  text: string;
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
  toast: (text: string, kind?: Kind) => void;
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
const STYLE: Record<Kind, string> = {
  ok: "bg-ok text-white",
  error: "bg-nonveg text-white",
  info: "bg-ink text-white",
  warn: "bg-amber-500 text-ink",
};

export function NotifyProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [ask, setAsk] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const toast = useCallback(
    (text: string, kind: Kind = "ok") => {
      const id = nextId.current++;
      // Same message twice in a row replaces the old one instead of stacking.
      setToasts((t) => [...t.filter((x) => x.text !== text).slice(-2), { id, kind, text }]);
      window.setTimeout(() => dismiss(id), kind === "error" ? 6000 : 3500);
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
        className="no-print fixed top-[calc(12px+env(safe-area-inset-top))] left-3 right-3 md:left-1/2 md:right-auto md:-translate-x-1/2 md:w-[420px] z-[90] flex flex-col gap-2 pointer-events-none"
        aria-live="polite"
      >
        {toasts.map((t) => {
          const Icon = ICON[t.kind];
          return (
            <div
              key={t.id}
              role={t.kind === "error" ? "alert" : "status"}
              className={`pointer-events-auto rounded-2xl shadow-lg px-4 py-3 flex items-start gap-3 text-sm font-medium ${STYLE[t.kind]}`}
            >
              <Icon size={20} className="shrink-0 mt-px" aria-hidden />
              <span className="flex-1">{t.text}</span>
              <button aria-label="Dismiss" onClick={() => dismiss(t.id)} className="shrink-0 -m-1 p-1 opacity-80">
                <X size={16} />
              </button>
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
            className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(20px+env(safe-area-inset-bottom))] flex flex-col gap-4"
          >
            <div className="flex gap-3">
              {ask.danger && <AlertTriangle size={22} className="text-nonveg shrink-0 mt-0.5" aria-hidden />}
              <div>
                <h2 id="confirm-title" className="font-display text-lg font-bold">{ask.title}</h2>
                {ask.body && <p className="text-sm text-muted mt-1">{ask.body}</p>}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => answer(false)} className="min-h-12 rounded-xl border border-line font-semibold">
                {ask.cancelLabel ?? "Cancel"}
              </button>
              <button
                ref={okRef}
                onClick={() => answer(true)}
                className={`min-h-12 rounded-xl font-bold text-white ${ask.danger ? "bg-nonveg" : "bg-brand"}`}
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
