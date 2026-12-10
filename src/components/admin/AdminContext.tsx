"use client";

import { createContext, useContext } from "react";
import { adminMay, type AdminAction, type AdminRole, type Biz } from "@/lib/admin";

export interface AdminContextValue {
  email: string;
  businesses: Biz[];
  loading: boolean;
  reload: () => Promise<void>;
  role: AdminRole | null;
  may: (action: AdminAction) => boolean;
}
export { adminMay };

export const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin(): AdminContextValue {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error("useAdmin must be used inside the Control Center");
  return ctx;
}

/** The Control Center context, or null on a business's own screens. */
export function useAdminOptional(): AdminContextValue | null {
  return useContext(AdminContext);
}
