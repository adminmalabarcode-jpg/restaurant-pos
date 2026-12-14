"use client";

/** “How to use this screen”: numbered steps; the current one pulses, finished ones are ticked. */
export function Guide({ steps, active, title = "HOW TO USE THIS SCREEN", className = "" }: { steps: [string, string][]; active: number; title?: string; className?: string }) {
  const n = steps.length;
  const a = Math.min(Math.max(active, 1), n);
  return (
    <section aria-label="How to use this screen" className={`no-print mc-rise bg-[#FFFDF9] border border-line rounded-[22px] px-4 py-3.5 flex flex-col gap-2.5 ${className}`}>
      <div className="flex items-center gap-2">
        <span aria-hidden className="size-[22px] rounded-[7px] bg-sidebar text-[#FDBA74] grid place-items-center text-xs font-extrabold">?</span>
        <span className="text-xs font-extrabold tracking-[.1em] text-muted">{title}</span>
      </div>
      <div className="relative">
        <div aria-hidden className="absolute left-[18px] right-[18px] top-[17px] h-[3px] rounded-full bg-track" />
        <div
          aria-hidden
          className="absolute left-[18px] top-[17px] h-[3px] rounded-full bg-[linear-gradient(90deg,#F97316,#C2410C)] origin-left transition-[width] duration-700 ease-out"
          style={{ width: `calc((100% + 8px) * ${(a - 1) / n})` }}
        />
        <ol className="relative grid gap-2" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {steps.map(([head, body], i) => {
            const done = i < a - 1;
            const cur = i === a - 1;
            return (
              <li key={head} aria-current={cur ? "step" : undefined} className="flex flex-col items-start gap-1.5 mc-rise" style={{ animationDelay: `${i * 0.08}s` }}>
                <span
                  className={`size-9 rounded-full grid place-items-center font-extrabold text-sm border-2 transition-colors ${cur ? "bg-bright text-on-bright border-bright animate-[mc-pulse_1.8s_ease-out_infinite]" : done ? "bg-sidebar text-[#FDBA74] border-sidebar" : "bg-white text-muted border-[#E3DACE]"}`}
                >
                  {done ? "✓" : i + 1}
                </span>
                <span className="text-[13px] font-extrabold leading-tight">{head}</span>
                <span className="text-xs leading-snug text-ink-2 hidden sm:block">{body}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
