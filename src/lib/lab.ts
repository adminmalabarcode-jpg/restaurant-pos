"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { MenuItem } from "@/lib/types";

export type LabStatus = "ordered" | "sample" | "sent" | "result" | "seen" | "cancelled";
export interface LabParam { name: string; unit: string; low: number | null; high: number | null }
export interface LabResult { name: string; value: string; unit?: string; low?: number | null; high?: number | null; flag: "" | "HIGH" | "LOW" }
export interface LabTest { item_id: string; params: LabParam[]; where_done: "clinic" | "outside"; lab_name: string }
export interface LabOrder {
  id: string;
  patient_id: string;
  visit_id: string | null;
  doctor_id: string | null;
  item_id: string | null;
  name: string;
  status: LabStatus;
  where_done: "clinic" | "outside";
  lab_name: string;
  results: LabResult[];
  note: string;
  file_path: string | null;
  ordered_at: string;
  sample_at: string | null;
  result_at: string | null;
  seen_at: string | null;
  patient?: { name: string; code: string; phone: string | null } | null;
  doctor?: { name: string } | null;
}

export const LAB_SELECT = "*, patient:clinic_patients(name, code, phone), doctor:clinic_doctors(name)";

export const LAB_STATUS: Record<LabStatus, { label: string; cls: string }> = {
  ordered: { label: "Ordered", cls: "bg-sand text-ink-2" },
  sample: { label: "Sample taken", cls: "bg-[#fff1e6] text-[#c2410c]" },
  sent: { label: "Sent outside", cls: "bg-[#eef2ff] text-[#3730a3]" },
  result: { label: "Result in", cls: "bg-[#ecfdf3] text-[#166534]" },
  seen: { label: "Seen by doctor", cls: "bg-sand text-muted" },
  cancelled: { label: "Cancelled", cls: "bg-sand text-muted" },
};

/** HIGH / LOW against the normal range, when the value is a number. */
export function flagOf(value: string, low: number | null | undefined, high: number | null | undefined): "" | "HIGH" | "LOW" {
  const n = Number(String(value).replace(/,/g, ""));
  if (!String(value).trim() || !Number.isFinite(n)) return "";
  if (high !== null && high !== undefined && n > high) return "HIGH";
  if (low !== null && low !== undefined && n < low) return "LOW";
  return "";
}

export const rangeText = (p: { low?: number | null; high?: number | null }) =>
  p.low != null && p.high != null ? `${p.low}–${p.high}` : p.low != null ? `≥ ${p.low}` : p.high != null ? `≤ ${p.high}` : "";

/** Tests = service items marked as a test (with a lab_tests row) or with diagnostic SAC 999316. */
export function useLabTests(restaurantId: string) {
  const supabase = supabaseBrowser();
  const [items, setItems] = useState<MenuItem[]>([]);
  const [tests, setTests] = useState<Record<string, LabTest>>({});
  const reload = useCallback(async () => {
    const [{ data: its }, { data: ts }] = await Promise.all([
      supabase.from("menu_items").select("*").eq("restaurant_id", restaurantId).order("name"),
      supabase.from("lab_tests").select("item_id, params, where_done, lab_name").eq("restaurant_id", restaurantId),
    ]);
    const m: Record<string, LabTest> = {};
    for (const t of (ts ?? []) as LabTest[]) m[t.item_id] = t;
    setTests(m);
    setItems(((its ?? []) as MenuItem[]).map((i) => ({ ...i, price: Number(i.price) })));
  }, [supabase, restaurantId]);
  useEffect(() => {
    reload();
  }, [reload]);
  const testItems = items.filter((i) => tests[i.id] || i.hsn === "999316");
  const serviceItems = items.filter((i) => i.unit === "service" && !/consult/i.test(i.name));
  return { items, tests, testItems, serviceItems, reload };
}
