"use client";

import { X } from "lucide-react";

/** Bottom sheet on phones, centred box on larger screens. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 bg-ink/50 flex items-end sm:items-center justify-center" role="dialog" aria-modal aria-label={title}>
      <div className="bg-white w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] p-5 pb-[calc(20px+env(safe-area-inset-bottom))] flex flex-col gap-3 max-h-[92vh] overflow-auto animate-[mc-up_.32s_cubic-bezier(.2,.8,.2,1)_both] sm:animate-[mc-rise_.3s_ease_both]">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-medium tracking-[-0.01em]">{title}</h2>
          <button aria-label="Close" onClick={onClose} className="size-11 grid place-items-center rounded-full bg-sand">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
