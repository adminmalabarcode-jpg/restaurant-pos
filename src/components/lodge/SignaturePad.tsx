"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";

/** Finger or mouse signature. Gives back a small PNG data URL, or null when cleared. */
export function SignaturePad({ onChange }: { onChange: (png: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    c.width = c.offsetWidth * ratio;
    c.height = c.offsetHeight * ratio;
    const ctx = c.getContext("2d")!;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#1c1b19";
  }, []);

  function point(e: PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function down(e: PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    last.current = point(e);
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !last.current) return;
    const ctx = e.currentTarget.getContext("2d")!;
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
    if (empty) setEmpty(false);
  }
  function up() {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    if (!empty) onChange(exportSmall());
  }
  function exportSmall() {
    const c = ref.current!;
    const out = document.createElement("canvas");
    const w = Math.min(c.offsetWidth, 600);
    out.width = w;
    out.height = Math.round((c.offsetHeight / c.offsetWidth) * w);
    out.getContext("2d")!.drawImage(c, 0, 0, out.width, out.height);
    return out.toDataURL("image/png");
  }
  function clear() {
    const c = ref.current!;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    setEmpty(true);
    onChange(null);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative">
        <canvas
          ref={ref}
          aria-label="Sign here"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          className="w-full h-40 rounded-2xl border-2 border-dashed border-line bg-white touch-none"
        />
        {empty && <span className="pointer-events-none absolute inset-0 grid place-items-center text-muted text-sm font-semibold">Sign here with your finger</span>}
      </div>
      <button type="button" onClick={clear} className="self-end min-h-9 px-3 text-sm font-bold text-muted">Clear</button>
    </div>
  );
}
