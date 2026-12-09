"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { BusinessType } from "@/lib/types";

export type FeatureState = "on" | "opt" | "no";
export interface FeatureDef {
  key: string;
  label: string;
  hint: string;
  grp: string;
  sort: number;
}
export const STATE_LABEL: Record<FeatureState, string> = { on: "ON", opt: "OPTION", no: "—" };
export const BUSINESS_TYPES_ORDER: BusinessType[] = ["restaurant", "retail", "salon", "lodge", "clinic"];

/** The feature list and, for each business type, whether a feature is on, optional or not offered. */
export function useTypeFeatures() {
  const supabase = supabaseBrowser();
  const [catalog, setCatalog] = useState<FeatureDef[]>([]);
  const [states, setStates] = useState<Record<string, Record<string, FeatureState>>>({});
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    const [{ data: c }, { data: t }] = await Promise.all([
      supabase.from("feature_catalog").select("key, label, hint, grp, sort").order("sort"),
      supabase.from("type_features").select("business_type, key, state"),
    ]);
    setCatalog((c ?? []) as FeatureDef[]);
    const m: Record<string, Record<string, FeatureState>> = {};
    for (const r of (t ?? []) as { business_type: string; key: string; state: FeatureState }[]) (m[r.business_type] ??= {})[r.key] = r.state;
    setStates(m);
    setLoaded(true);
  }, [supabase]);
  useEffect(() => {
    reload();
  }, [reload]);
  const stateOf = useCallback((type: string, key: string): FeatureState => states[type]?.[key] ?? "opt", [states]);
  const forType = useCallback((type: string) => catalog.filter((f) => stateOf(type, f.key) !== "no"), [catalog, stateOf]);
  return { catalog, states, loaded, stateOf, forType, reload };
}
