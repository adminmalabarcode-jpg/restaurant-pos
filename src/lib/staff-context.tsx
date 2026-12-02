"use client";

import { createContext, useContext } from "react";
import type { Restaurant, Settings, StaffRole } from "./types";

export interface StaffContextValue {
  userId: string;
  email: string;
  role: StaffRole;
  restaurant: Restaurant;
  settings: Settings;
  /** Save changed settings to the database and update everyone using them. */
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  reloadRestaurant: () => Promise<void>;
}

export const StaffContext = createContext<StaffContextValue | null>(null);

export function useStaff(): StaffContextValue {
  const ctx = useContext(StaffContext);
  if (!ctx) throw new Error("useStaff must be used inside the staff layout");
  return ctx;
}

export function canManage(role: StaffRole) {
  return role === "owner" || role === "manager";
}
