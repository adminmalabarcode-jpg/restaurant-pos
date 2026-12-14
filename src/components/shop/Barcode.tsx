"use client";

import { code128Bits, ean13Bits, isEan13 } from "@/lib/ean";

/** A barcode drawn as SVG: EAN-13 when the code is one, else Code 128. Prints sharp at any size. */
export function Barcode({ code, height = 60, module = 2, label = true, className = "" }: { code: string; height?: number; module?: number; label?: boolean; className?: string }) {
  const ean = isEan13(code);
  const bits = ean ? ean13Bits(code) : code128Bits(code);
  const quiet = ean ? 9 : 10;
  const w = (bits.length + quiet * 2) * module;
  const textH = label ? Math.round(module * 9) : 0;
  const rects: { x: number; w: number; guard: boolean }[] = [];
  for (let i = 0; i < bits.length; ) {
    if (bits[i] !== "1") {
      i++;
      continue;
    }
    let j = i;
    while (j < bits.length && bits[j] === "1") j++;
    const guard = ean && (i < 3 || (i >= 45 && i < 50) || i >= 92);
    rects.push({ x: (i + quiet) * module, w: (j - i) * module, guard });
    i = j;
  }
  const H = height + (label ? textH : 0);
  return (
    <svg role="img" aria-label={`Barcode ${code}`} width={w} height={H} viewBox={`0 0 ${w} ${H}`} className={className} shapeRendering="crispEdges">
      <rect width={w} height={H} fill="#fff" />
      {rects.map((r, k) => (
        <rect key={k} x={r.x} y={0} width={r.w} height={height + (r.guard && label ? textH * 0.55 : 0)} fill="#141414" />
      ))}
      {label &&
        (ean ? (
          <g fontFamily="ui-monospace, Menlo, monospace" fontSize={module * 7.5} fill="#141414" textAnchor="middle">
            <text x={(quiet - 4) * module} y={H - 1}>{code[0]}</text>
            <text x={(quiet + 3 + 21) * module} y={H - 1} letterSpacing={module}>{code.slice(1, 7)}</text>
            <text x={(quiet + 50 + 21) * module} y={H - 1} letterSpacing={module}>{code.slice(7)}</text>
          </g>
        ) : (
          <text x={w / 2} y={H - 1} textAnchor="middle" fontFamily="ui-monospace, Menlo, monospace" fontSize={module * 7} fill="#141414">{code}</text>
        ))}
    </svg>
  );
}
