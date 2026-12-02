const inr = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** ₹1,234.5 style. Supabase returns numeric columns as strings, so accept both. */
export function money(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  return "₹" + inr.format(Number.isFinite(n) ? n : 0);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  return `${h}h ${mins % 60}m`;
}

/** Turns a Supabase / Postgres error into a sentence for the cashier. */
export function errorText(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return "Something went wrong. Try again.";
}
