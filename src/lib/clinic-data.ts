"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";

// ---------- Rows as they come from the database ----------

export type ShareRule = "salaried" | "consult_pct" | "procedure_pct" | "after_lab_pct" | "per_patient";

export interface DoctorRow {
  id: string;
  restaurant_id: string;
  user_id: string | null;
  name: string;
  specialty: string;
  reg_no: string;
  room: string;
  prefix: string;
  fee: number;
  follow_up_days: number;
  share_rule: ShareRule;
  share_value: number;
  days: number[];
  sessions: [string, string][];
  slot_minutes: number;
  max_walkins: number;
  online: boolean;
  tone: string;
  active: boolean;
  sort: number;
}

export interface PatientRow {
  id: string;
  code: string;
  name: string;
  sex: "F" | "M" | "O" | null;
  dob: string | null;
  age_years: number | null;
  phone: string | null;
  allergy: string;
  alert: string;
  notes: string;
  created_at: string;
}

export type TokenStatus = "booked" | "checked" | "waiting" | "in" | "done" | "noshow" | "cancelled";

export interface TokenRow {
  id: string;
  doctor_id: string;
  patient_id: string;
  day: string;
  seq: number;
  token: string;
  slot: string | null;
  status: TokenStatus;
  source: "walkin" | "desk" | "phone" | "online";
  reason: string;
  called_at: string | null;
  done_at: string | null;
  created_at: string;
  patient: Pick<PatientRow, "name" | "code" | "allergy" | "alert" | "sex" | "age_years" | "phone"> | null;
}

export interface RxLine { drug: string; dose: string; days: string; when: string }

export interface VisitRow {
  id: string;
  patient_id: string;
  doctor_id: string | null;
  token_id: string | null;
  complaint: string;
  diagnosis: string[];
  vitals: Record<string, string>;
  chart: Record<string, string>;
  panel: Record<string, string>;
  rx: RxLine[];
  notes: string;
  next_visit: string | null;
  next_note: string;
  created_at: string;
}

export const TOKEN_SELECT = "*, patient:clinic_patients(name, code, allergy, alert, sex, age_years, phone)";

export const SHARE_RULES: { key: ShareRule; label: string; unit: string }[] = [
  { key: "salaried", label: "Salaried (no share)", unit: "" },
  { key: "consult_pct", label: "% of consultation", unit: "%" },
  { key: "procedure_pct", label: "% of procedures", unit: "%" },
  { key: "after_lab_pct", label: "% after lab cost", unit: "%" },
  { key: "per_patient", label: "Fixed per patient", unit: "₹" },
];

export function shareText(d: Pick<DoctorRow, "share_rule" | "share_value">) {
  const r = SHARE_RULES.find((x) => x.key === d.share_rule);
  if (!r || d.share_rule === "salaried") return "Salaried";
  return r.unit === "₹" ? `₹${d.share_value} per patient` : `${d.share_value}% ${r.label.slice(2)}`;
}

/** Light background + dark text pairs for doctor badges. */
export const TONES: [string, string][] = [
  ["#CFE7E6", "#084F4F"],
  ["#FBE6CF", "#8A4307"],
  ["#E4E6F7", "#33388A"],
  ["#F3E8B5", "#5E4806"],
  ["#FCE1E1", "#9B1C1C"],
  ["#DCEFD8", "#24572A"],
];
export function inkFor(tone: string) {
  return TONES.find(([t]) => t.toLowerCase() === tone.toLowerCase())?.[1] ?? "#0E1B22";
}
export function initials(name: string) {
  const words = name.replace(/^dr\.?\s+/i, "").trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] ?? "?").slice(0, 2)).toUpperCase();
}
export function badge(d: Pick<DoctorRow, "name" | "tone">) {
  return { initials: initials(d.name), tone: d.tone, ink: inkFor(d.tone) };
}

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function daysText(days: number[]) {
  const s = [...days].sort();
  if (s.join() === "1,2,3,4,5,6") return "Mon–Sat";
  if (s.join() === "0,1,2,3,4,5,6") return "Every day";
  if (s.join() === "1,2,3,4,5") return "Mon–Fri";
  return s.map((d) => WEEKDAYS[d]).join(", ");
}

/** YYYY-MM-DD in the clinic's time zone. */
export function todayIn(tz: string, offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz || "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}
export function niceDate(day: string) {
  return new Date(day + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
}
export function clock12(hhmm: string | null) {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
export function ageText(p: Pick<PatientRow, "sex" | "age_years"> & { dob?: string | null }) {
  const age = p.age_years ?? (p.dob ? Math.floor((Date.now() - new Date(p.dob).getTime()) / 31_557_600_000) : null);
  return [p.sex, age != null ? `${age} yrs` : null].filter(Boolean).join(" · ");
}

/** Every slot of a doctor's sessions on a day, e.g. ["09:00", "09:15", …]. */
export function doctorSlots(d: Pick<DoctorRow, "sessions" | "slot_minutes" | "days">, day: string) {
  const dow = new Date(day + "T00:00:00").getDay();
  if (!d.days.includes(dow)) return [];
  const out: string[] = [];
  for (const [from, to] of d.sessions ?? []) {
    const [fh, fm] = from.split(":").map(Number);
    const [th, tm] = to.split(":").map(Number);
    for (let m = fh * 60 + fm; m + d.slot_minutes <= th * 60 + tm; m += d.slot_minutes) {
      out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
    }
  }
  return out;
}

export function normDoctor(r: Record<string, unknown>): DoctorRow {
  return { ...(r as unknown as DoctorRow), fee: Number(r.fee ?? 0), share_value: Number(r.share_value ?? 0) };
}

// ---------- Loading ----------

export function useDoctors(restaurantId: string, all = false) {
  const supabase = supabaseBrowser();
  const [doctors, setDoctors] = useState<DoctorRow[] | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    let q = supabase.from("clinic_doctors").select("*").eq("restaurant_id", restaurantId).order("sort").order("name");
    if (!all) q = q.eq("active", true);
    const { data, error } = await q;
    if (error) setError(errorText(error));
    setDoctors((data ?? []).map(normDoctor));
  }, [supabase, restaurantId, all]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { doctors, reload, error };
}

/** Tokens for one day, refreshed every 20 seconds so every screen stays in step. */
export function useTokens(restaurantId: string, day: string, doctorId?: string) {
  const supabase = supabaseBrowser();
  const [tokens, setTokens] = useState<TokenRow[] | null>(null);
  const reload = useCallback(async () => {
    let q = supabase.from("clinic_tokens").select(TOKEN_SELECT).eq("restaurant_id", restaurantId).eq("day", day).order("seq");
    if (doctorId) q = q.eq("doctor_id", doctorId);
    const { data } = await q;
    setTokens((data ?? []) as unknown as TokenRow[]);
  }, [supabase, restaurantId, day, doctorId]);
  useEffect(() => {
    reload();
    const t = setInterval(reload, 20_000);
    return () => clearInterval(t);
  }, [reload]);
  return { tokens, reload };
}

export const STATUS_ORDER: Record<TokenStatus, number> = { in: 0, checked: 1, waiting: 2, booked: 3, done: 4, noshow: 5, cancelled: 6 };
export function sortQueue(list: TokenRow[]) {
  return [...list].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || (a.slot ?? "99:99").localeCompare(b.slot ?? "99:99") || a.seq - b.seq);
}

export const TOKEN_LABEL: Record<TokenStatus, { label: string; cls: string }> = {
  in: { label: "In room", cls: "bg-[#0E1B22] text-white" },
  checked: { label: "Checked in", cls: "bg-[#CFE7E6] text-[#084F4F]" },
  waiting: { label: "Waiting", cls: "bg-[#FBE6CF] text-[#8A4307]" },
  booked: { label: "Booked", cls: "bg-sand text-muted" },
  done: { label: "Done", cls: "bg-emerald-100 text-emerald-800" },
  noshow: { label: "No-show", cls: "bg-rose-100 text-rose-800" },
  cancelled: { label: "Cancelled", cls: "bg-sand text-muted line-through" },
};
