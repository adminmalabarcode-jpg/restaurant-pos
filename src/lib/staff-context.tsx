"use client";

import { createContext, useContext } from "react";
import type { Restaurant, Settings, StaffRole } from "./types";
import type { Perm } from "./permissions";

export interface StaffContextValue {
  userId: string;
  email: string;
  role: StaffRole;
  title: string;
  perms: Perm[];
  /** True when the signed-in person may do this. The owner may do everything. */
  can: (perm: Perm) => boolean;
  isOwner: boolean;
  restaurant: Restaurant;
  settings: Settings;
  /** Save changed settings to the database and update everyone using them. */
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  reloadRestaurant: () => Promise<void>;
  /** Replies from support nobody here has read yet. */
  supportUnread?: number;
}

export const StaffContext = createContext<StaffContextValue | null>(null);

export function useStaff(): StaffContextValue {
  const ctx = useContext(StaffContext);
  if (!ctx) throw new Error("useStaff must be used inside the staff layout");
  return ctx;
}
