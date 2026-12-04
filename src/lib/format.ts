import { loc } from "./locale";

const fmts = new Map<string, Intl.NumberFormat>();

/** ₹1,234.5 or AED 1,234.50, by the business's country. Accepts numeric strings from Supabase. */
export function money(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  const c = loc();
  const key = `${c.numberLocale}:${c.decimals}`;
  let f = fmts.get(key);
  if (!f) {
    f = new Intl.NumberFormat(c.numberLocale, { minimumFractionDigits: c.decimals, maximumFractionDigits: 2 });
    fmts.set(key, f);
  }
  return c.symbol + f.format(Number.isFinite(n) ? n : 0);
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

/** Today's date in the business's time zone as YYYY-MM-DD. */
export function todayLocal(timeZone = loc().timeZone): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** Moves a YYYY-MM-DD date by whole days. */
export function shiftDate(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function timeOf(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

export function prettyDay(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}
