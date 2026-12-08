import type { BusinessType } from "./types";

export type Perm =
  | "billing"
  | "settle"
  | "discount"
  | "cancel_bill"
  | "kitchen"
  | "shift"
  | "reports"
  | "menu"
  | "settings"
  | "customers"
  | "stock"
  | "clinical"
  | "prescribe"
  | "lab"
  | "pharmacy";

export const PERMS: { key: Perm; label: string; hint: string; clinicOnly?: boolean }[] = [
  { key: "billing", label: "Make bills", hint: "Add items, hold bills, send KOT" },
  { key: "settle", label: "Take payment", hint: "Settle bills by cash, UPI or card" },
  { key: "discount", label: "Give discount", hint: "Reduce the bill when settling" },
  { key: "cancel_bill", label: "Cancel bills and returns", hint: "Cancel unpaid bills, take returns on paid ones" },
  { key: "kitchen", label: "Kitchen screen", hint: "See and update orders to prepare" },
  { key: "shift", label: "Cash shift", hint: "Open, cash in/out, close and count" },
  { key: "reports", label: "Reports", hint: "Day-end sales report and CSV" },
  { key: "menu", label: "Edit items", hint: "Add or change items, prices, photos" },
  { key: "settings", label: "Settings", hint: "Business details, GST, features, tables" },
  { key: "customers", label: "Edit customers", hint: "Change or delete customer details" },
  { key: "stock", label: "Stock and purchases", hint: "Adjust stock, enter supplier bills, pay suppliers" },
  { key: "clinical", label: "Medical records", hint: "Read history, notes, X-rays and the tooth or body chart", clinicOnly: true },
  { key: "prescribe", label: "Consult and prescribe", hint: "Write diagnosis, prescriptions and treatment plans", clinicOnly: true },
  { key: "lab", label: "Lab orders", hint: "Send, track and receive lab work and tests", clinicOnly: true },
  { key: "pharmacy", label: "Pharmacy", hint: "Dispense medicines from prescriptions, batches and expiry", clinicOnly: true },
];

/** Permissions that make sense for this kind of business. */
export function permsFor(type: BusinessType) {
  return PERMS.filter((p) => !p.clinicOnly || type === "clinic");
}

export const ALL_PERMS: Perm[] = PERMS.map((p) => p.key);

export interface RolePreset {
  title: string;
  perms: Perm[];
}

/** Ready-made jobs. The owner can still tick or untick any permission. */
export function rolePresets(type: BusinessType): RolePreset[] {
  const manager: RolePreset = { title: "Manager", perms: ALL_PERMS };
  const cashier: RolePreset = { title: "Cashier", perms: ["billing", "settle", "shift", "customers"] };
  const accountant: RolePreset = { title: "Accountant", perms: ["reports"] };
  if (type === "retail")
    return [manager, cashier, { title: "Sales staff", perms: ["billing"] }, { title: "Store keeper", perms: ["billing", "menu", "stock"] }, accountant];
  if (type === "clinic")
    return [
      manager,
      { title: "Front desk", perms: ["billing", "settle", "shift", "customers"] },
      { title: "Doctor", perms: ["billing", "clinical", "prescribe", "lab"] },
      { title: "Nurse / assistant", perms: ["billing", "clinical"] },
      { title: "Pharmacy", perms: ["billing", "settle", "pharmacy", "stock"] },
      { title: "Lab", perms: ["lab"] },
      accountant,
    ];
  if (type === "lodge")
    return [manager, { title: "Front desk", perms: ["billing", "settle", "shift", "customers"] }, { title: "Housekeeping", perms: ["billing"] }, accountant];
  if (type === "salon")
    return [manager, { title: "Receptionist", perms: ["billing", "settle", "shift", "customers"] }, { title: "Stylist", perms: ["billing"] }, accountant];
  return [manager, cashier, { title: "Waiter", perms: ["billing"] }, { title: "Kitchen", perms: ["kitchen"] }, accountant];
}
