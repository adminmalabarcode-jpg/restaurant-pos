import type { ReminderKind, ReminderSettings } from "./types";

export const DEFAULT_REMINDERS: ReminderSettings = {
  confirm: true,
  before: true,
  before_hours: 24,
  rebook: true,
  rebook_days: 30,
  birthday: true,
  miss: false,
  miss_days: 60,
  texts: {},
};

export function remindersOf(r: Partial<ReminderSettings> | null | undefined): ReminderSettings {
  return { ...DEFAULT_REMINDERS, ...(r ?? {}), texts: { ...(r?.texts ?? {}) } };
}

export const REMINDER_KINDS: { kind: ReminderKind; label: string; short: string }[] = [
  { kind: "confirm", label: "Booking confirmation", short: "Confirm" },
  { kind: "before", label: "Visit reminder", short: "Reminder" },
  { kind: "rebook", label: "Time to rebook", short: "Rebook" },
  { kind: "birthday", label: "Birthday wish", short: "Birthday" },
  { kind: "miss", label: "We miss you", short: "Miss you" },
];

/** Words in {braces} are filled in for each client. */
export const DEFAULT_TEXTS: Record<ReminderKind, string> = {
  confirm: "Hi {name}, your booking at {business} is confirmed for {date} at {time}{with}. See you soon!",
  before: "Hi {name}, a reminder of your appointment at {business} {when} at {time}{with}. Reply here if you need to change it.",
  rebook: "Hi {name}, it has been a while since your last visit to {business}. Book your next visit here: {link}",
  birthday: "Happy birthday {name}! Wishing you a lovely year from all of us at {business}. Come in this week for a birthday treat.",
  miss: "Hi {name}, we miss you at {business}! It would be lovely to see you again. Book here: {link}",
};

export const PLACEHOLDERS = ["{name}", "{business}", "{date}", "{time}", "{when}", "{with}", "{link}"];

export interface QueueItem {
  kind: ReminderKind;
  customer_id: string | null;
  name: string | null;
  phone: string;
  ref: string;
  appointment_id: string | null;
  starts_at: string | null;
  day: string | null;
  stylist: string | null;
}

export function fillText(tpl: string, q: QueueItem, business: string, link: string) {
  const at = q.starts_at ? new Date(q.starts_at) : null;
  const tz = "Asia/Kolkata";
  const date = at ? at.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: tz }) : "";
  const time = at ? at.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: tz }) : "";
  let when = date;
  if (at) {
    const key = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: tz });
    const today = key(new Date());
    const tomorrow = key(new Date(Date.now() + 86_400_000));
    when = key(at) === today ? "today" : key(at) === tomorrow ? "tomorrow" : `on ${date}`;
  }
  const first = (q.name ?? "").trim().split(/\s+/)[0] || "there";
  return tpl
    .replaceAll("{name}", first)
    .replaceAll("{business}", business)
    .replaceAll("{date}", date)
    .replaceAll("{time}", time)
    .replaceAll("{when}", when)
    .replaceAll("{with}", q.stylist ? ` with ${q.stylist}` : "")
    .replaceAll("{link}", link);
}

export function waLink(phone: string, text: string) {
  const digits = phone.replace(/\D/g, "");
  const n = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}
