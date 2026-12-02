"use client";

import { createContext, useContext } from "react";
import type { Biz } from "@/lib/admin";

export interface AdminContextValue {
  email: string;
  businesses: Biz[];
  loading: boolean;
  reload: () => Promise<void>;
}

export const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin(): AdminContextValue {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error("useAdmin must be used inside the Control Center");
  return ctx;
}
