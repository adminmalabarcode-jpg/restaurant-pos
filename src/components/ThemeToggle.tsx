"use client";

import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { getThemeMode, setThemeMode, type ThemeMode } from "@/lib/theme";

const MODES: { mode: ThemeMode; label: string; Icon: typeof Sun }[] = [
  { mode: "light", label: "Light", Icon: Sun },
  { mode: "dark", label: "Dark", Icon: Moon },
  { mode: "system", label: "Auto", Icon: Monitor },
];

/** Light / dark screens for this person on this device. */
export function ThemeToggle({ compact = false, className = "" }: { compact?: boolean; className?: string }) {
  const [mode, setMode] = useState<ThemeMode>("light");
  useEffect(() => setMode(getThemeMode()), []);

  function choose(m: ThemeMode) {
    setMode(m);
    setThemeMode(m);
  }

  if (compact) {
    // One button that switches between light and dark.
    const dark = mode === "dark";
    const Icon = dark ? Sun : Moon;
    return (
      <button
        type="button"
        onClick={() => choose(dark ? "light" : "dark")}
        aria-label={dark ? "Switch to light screens" : "Switch to dark screens"}
        title={dark ? "Light screens" : "Dark screens"}
        className={`size-11 grid place-items-center rounded-2xl ${className}`}
      >
        <Icon size={20} aria-hidden />
      </button>
    );
  }

  return (
    <div role="radiogroup" aria-label="Screen colours" className={`grid grid-cols-3 gap-1 p-1 rounded-2xl bg-track ${className}`}>
      {MODES.map(({ mode: m, label, Icon }) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={mode === m}
          onClick={() => choose(m)}
          className={`min-h-11 rounded-xl text-sm font-bold flex items-center justify-center gap-1.5 ${mode === m ? "bg-white text-ink shadow-sm" : "text-muted"}`}
        >
          <Icon size={16} aria-hidden /> {label}
        </button>
      ))}
    </div>
  );
}

/** Keeps "Auto" in step when the phone or computer switches between light and dark. */
export function useSystemThemeFollow(reapply: () => void) {
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const on = () => {
      if (getThemeMode() === "system") reapply();
    };
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [reapply]);
}
