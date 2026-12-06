"use client";

import type { TableShape } from "@/lib/types";

export type TableStatus = "free" | "seated" | "billed" | "reserved" | "cleaning";

/** Drawing box; everything is placed in % of it, so the art scales to any tile. */
const W = 200;
const H = 170;
const CX = W / 2;
const CY = H / 2;
const CW = 28; // chair width
const CH = 18; // chair depth

/** The shape to draw: "auto" picks round for small tables and a long table for 6+. */
export function drawShape(shape: TableShape | undefined, seats: number): Exclude<TableShape, "auto"> {
  if (shape && shape !== "auto") return seats > 4 && shape === "square" ? "rect" : shape;
  return seats <= 4 ? "round" : "rect";
}

type Geo = { w: number; h: number; radius: string; chair: (i: number, out: number) => [number, number, number] };

function geometry(shape: Exclude<TableShape, "auto">, seats: number): Geo {
  const n = Math.max(1, Math.min(seats, 16));
  if (shape === "round") {
    const r = Math.min(30 + n * 5, 62);
    return {
      w: r * 2,
      h: r * 2,
      radius: "50%",
      chair: (i, out) => {
        const a = (Math.PI * 2 * i) / n - Math.PI / 2;
        return [CX + Math.cos(a) * (r + out) - CW / 2, CY + Math.sin(a) * (r + out) - CH / 2, (a * 180) / Math.PI + 90];
      },
    };
  }
  if (shape === "square") {
    const s = 84;
    const sides: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    return {
      w: s,
      h: s,
      radius: "14px",
      chair: (i, out) => {
        const [dx, dy] = sides[i % 4];
        // more than 4 chairs: spread along each side
        const k = Math.floor(i / 4), per = Math.ceil(n / 4), shift = per > 1 ? (k - (per - 1) / 2) * 32 : 0;
        return [CX + dx * (s / 2 + out) + (dy ? shift : 0) - CW / 2, CY + dy * (s / 2 + out) + (dx ? shift : 0) - CH / 2, dx ? 90 : 0];
      },
    };
  }
  const half = Math.ceil(n / 2);
  const gap = Math.min(40, 168 / half);
  const w = Math.min(half * gap + 16, 188);
  const h = 64;
  return {
    w,
    h,
    radius: "14px",
    chair: (i, out) => {
      const top = i < half;
      const k = top ? i : i - half;
      const count = top ? half : n - half;
      const x = CX - ((count - 1) * gap) / 2 + k * gap;
      return [x - CW / 2, CY + (top ? -1 : 1) * (h / 2 + out) - CH / 2, 0];
    },
  };
}

const pctX = (v: number) => `${(v / W) * 100}%`;
const pctY = (v: number) => `${(v / H) * 100}%`;

/**
 * A table seen from above with its chairs. Chairs for the guests slide out
 * and take the status colour; the rest stay tucked in.
 */
export function TableArt({
  seats,
  shape,
  guests,
  status,
  label,
  sub,
}: {
  seats: number;
  shape?: TableShape;
  guests: number;
  status: TableStatus;
  label: string;
  sub: string;
}) {
  const g = geometry(drawShape(shape, seats), seats);
  const n = Math.max(1, Math.min(seats, 16));
  const busy = status === "seated" || status === "billed";
  const col = status === "billed" ? "var(--color-ink)" : "var(--color-bright)";
  const face =
    status === "seated" ? "linear-gradient(160deg, var(--color-bright), var(--color-brand))"
    : status === "billed" ? "var(--color-ink)"
    : status === "reserved" ? "#eff5ff"
    : status === "cleaning" ? "var(--color-track)"
    : "var(--color-card)";
  const edge = status === "free" ? "#22c55e" : status === "reserved" ? "#3b82f6" : status === "cleaning" ? "#a3a39c" : status === "billed" ? "var(--color-ink)" : "var(--color-brand)";
  const ink = status === "seated" ? "#ffffff" : status === "billed" ? "var(--color-sand)" : status === "reserved" ? "#1e3a8a" : "var(--color-ink)";
  const chairIdle = status === "free" ? "#bbf7d0" : status === "reserved" ? "#bfdbfe" : "var(--color-chair)";
  return (
    <div className="relative w-full" style={{ aspectRatio: `${W} / ${H}` }} aria-hidden>
      {Array.from({ length: n }, (_, i) => {
        const out = busy && i < guests;
        const [x, y, r] = g.chair(i, out ? 16 : 3);
        return (
          <span
            key={i}
            className="table-chair"
            style={{
              left: pctX(x),
              top: pctY(y),
              width: pctX(CW),
              height: pctY(CH),
              transform: `rotate(${r}deg)`,
              background: out ? col : chairIdle,
              boxShadow: out ? "0 3px 0 rgba(0,0,0,.18), 0 6px 10px rgba(22,21,26,.18)" : "0 2px 0 rgba(0,0,0,.08)",
            }}
          />
        );
      })}
      <span
        className="table-top"
        style={{
          left: pctX(CX - g.w / 2),
          top: pctY(CY - g.h / 2),
          width: pctX(g.w),
          height: pctY(g.h),
          borderRadius: g.radius,
          background: face,
          border: `2px solid ${edge}`,
          boxShadow: busy ? "0 6px 0 rgba(0,0,0,.16), 0 14px 20px rgba(22,21,26,.14)" : "0 4px 0 rgba(0,0,0,.06)",
        }}
      >
        <span className="font-display font-extrabold text-[15px] leading-none" style={{ color: ink }}>{label}</span>
        <span className="text-[11px] font-bold leading-tight" style={{ color: status === "free" ? "var(--color-muted)" : ink }}>{sub}</span>
      </span>
    </div>
  );
}
