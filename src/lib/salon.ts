import type { AppointmentStatus, BookingSettings } from "./types";
import { loc, zoneOffset } from "./locale";

export const DEFAULT_BOOKING: BookingSettings = { online: false, open: "10:00", close: "20:00", slot: 15, days_off: [], lead_min: 60, max_days: 30, note: null };

export function bookingOf(b: Partial<BookingSettings> | null | undefined): BookingSettings {
  return { ...DEFAULT_BOOKING, ...(b ?? {}) };
}

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const APPT_STATUS: Record<AppointmentStatus, { label: string; bg: string; fg: string; edge: string }> = {
  booked: { label: "Booked", bg: "#E0E7FF", fg: "#3730A3", edge: "#6366F1" },
  arrived: { label: "Arrived", bg: "#FEF3C7", fg: "#8A5A00", edge: "#F59E0B" },
  in_chair: { label: "In chair", bg: "#FFEDD5", fg: "#9A3412", edge: "#F97316" },
  done: { label: "Done", bg: "#DCFCE7", fg: "#166534", edge: "#22C55E" },
  cancelled: { label: "Cancelled", bg: "#F2F1F5", fg: "#8A8794", edge: "#C8C5D0" },
  no_show: { label: "No-show", bg: "#FDECEC", fg: "#B42318", edge: "#DC2626" },
};

/** Soft colours for stylists, by their place in the list. */
export const STYLIST_TINTS = ["#FDBA74", "#F9A8D4", "#A5B4FC", "#99F6E4", "#FDE68A", "#C4B5FD"];

/** "HH:MM" → minutes from midnight. */
export function toMin(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** Minutes from midnight → "10:30 am". */
export function clock(min: number) {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  const ap = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? ":" + String(m).padStart(2, "0") : ""} ${ap}`;
}

/** yyyy-mm-dd of a Date in the business's time zone (India by default). */
export function dayKey(d: Date, tz = loc().timeZone) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Minutes from local midnight of an ISO time, in the business's time zone. */
export function minOfDay(iso: string, tz = loc().timeZone) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(iso));
  const h = Number(p.find((x) => x.type === "hour")?.value ?? 0) % 24;
  const m = Number(p.find((x) => x.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

/** ISO time for a local day + "HH:MM" in India (UTC+5:30, no daylight saving). */
export function istIso(day: string, hhmm: string) {
  // name kept for old callers: uses the business's own time zone
  return `${day}T${hhmm}:00${zoneOffset(day)}`;
}

export function addDays(day: string, n: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function niceDay(day: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", { ...opts, timeZone: "UTC" });
}

export function slugify(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

export function duration(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}
