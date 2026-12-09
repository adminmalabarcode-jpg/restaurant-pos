import type { AllowedModules, BusinessType } from "./types";

export interface Biz {
  id: string;
  name: string;
  business_type: BusinessType;
  status: "trial" | "active" | "suspended";
  valid_until: string | null;
  allowed_modules: AllowedModules;
  max_staff: number;
  created_at: string;
  owner_email: string | null;
  owner_pending: boolean;
  staff_count: number;
  bills_today: number;
  sales_today: number;
  last_bill_at: string | null;
  brand_color: string;
  logo_url: string | null;
  phone: string | null;
  address: string | null;
  item_count: number;
  bills_total: number;
  sales_30d: number;
  country: "IN" | "AE";
}

export const FEATURES: { key: keyof AllowedModules; label: string; hint: string }[] = [
  { key: "dine_in", label: "Dine-in", hint: "Orders for a table" },
  { key: "tables", label: "Tables screen", hint: "Floor view with table status" },
  { key: "kot", label: "KOT", hint: "Order tickets to the kitchen" },
  { key: "kitchen", label: "Kitchen screen", hint: "Live screen for cooks" },
  { key: "delivery", label: "Delivery", hint: "Address and delivery charge" },
  { key: "customers", label: "Customers", hint: "Customer list and history" },
  { key: "reports", label: "Reports", hint: "Day-end sales report" },
  { key: "stock", label: "Stock and purchases", hint: "Stock, suppliers, purchase bills" },
  { key: "khata", label: "Khata (credit)", hint: "Credit sales, limits, reminders" },
  { key: "quotes", label: "Quotations and challans", hint: "Quotes to bills, delivery challans" },
  { key: "returns", label: "Returns and credit notes", hint: "Sales returns, refunds" },
  { key: "appointments", label: "Appointments", hint: "Salon calendar and online booking" },
  { key: "loyalty", label: "Loyalty and packages", hint: "Points, packs, memberships" },
  { key: "rooms", label: "Rooms and front desk", hint: "Bookings, check-in, Booking.com and Agoda" },
  { key: "consent", label: "Guest consent forms", hint: "Hotels send forms to guests to sign online" },
];

export const DEFAULT_FEATURES: Record<BusinessType, AllowedModules> = {
  restaurant: { dine_in: true, tables: true, kot: true, kitchen: true, delivery: true, customers: true, reports: true, stock: true, khata: true, quotes: true, returns: true, appointments: true, loyalty: true, rooms: false, consent: false },
  retail: { dine_in: false, tables: false, kot: false, kitchen: false, delivery: true, customers: true, reports: true, stock: true, khata: true, quotes: true, returns: true, appointments: true, loyalty: true, rooms: false, consent: false },
  salon: { dine_in: false, tables: false, kot: false, kitchen: false, delivery: false, customers: true, reports: true, stock: true, khata: true, quotes: true, returns: true, appointments: true, loyalty: true, rooms: false, consent: false },
  lodge: { dine_in: true, tables: true, kot: true, kitchen: true, delivery: false, customers: true, reports: true, stock: true, khata: true, quotes: false, returns: false, appointments: false, loyalty: true, rooms: true, consent: false },
  clinic: { dine_in: false, tables: false, kot: false, kitchen: false, delivery: false, customers: true, reports: true, stock: true, khata: false, quotes: false, returns: true, appointments: true, loyalty: false, rooms: false, consent: true },
};

export const TYPE_LABEL: Record<BusinessType, string> = { restaurant: "Restaurant", retail: "Shop", salon: "Salon", lodge: "Lodge / Hotel", clinic: "Clinic / Hospital" };

/** Tables need dine-in; the kitchen screen needs KOT. */
export function toggleFeature(a: AllowedModules, k: keyof AllowedModules): AllowedModules {
  const n = { ...a, [k]: !a[k] };
  if (k === "dine_in" && !n.dine_in) n.tables = false;
  if (k === "tables" && n.tables) n.dine_in = true;
  if (k === "kot" && !n.kot) n.kitchen = false;
  if (k === "kitchen" && n.kitchen) n.kot = true;
  return n;
}

/** yyyy-mm-dd, some days/months after today (or after a future end date, when extending). */
export function dateIn({ days = 0, months = 0 }: { days?: number; months?: number }, from?: string | null) {
  const base = from && new Date(from).getTime() > Date.now() ? new Date(from) : new Date();
  base.setMonth(base.getMonth() + months);
  base.setDate(base.getDate() + days);
  return base.toLocaleDateString("en-CA");
}
export function endOfDay(d: string) {
  return d ? new Date(`${d}T23:59:59`).toISOString() : null;
}
export function daysLeft(b: Pick<Biz, "valid_until">) {
  return b.valid_until ? Math.ceil((new Date(b.valid_until).getTime() - Date.now()) / 86_400_000) : null;
}
export function isLocked(b: Pick<Biz, "status" | "valid_until">) {
  return b.status === "suspended" || (b.valid_until !== null && new Date(b.valid_until).getTime() <= Date.now());
}

export type Health = "paid" | "trial" | "ending" | "expired" | "paused";
export function healthOf(b: Biz): Health {
  if (b.status === "suspended") return "paused";
  if (isLocked(b)) return "expired";
  const d = daysLeft(b);
  if (b.status === "trial") return "trial";
  if (d !== null && d <= 7) return "ending";
  return "paid";
}
export const HEALTH: Record<Health, { label: string; pill: string; dot: string }> = {
  paid: { label: "Paid", pill: "bg-emerald-50 text-emerald-700 ring-emerald-600/20", dot: "bg-emerald-500" },
  trial: { label: "Trial", pill: "bg-sky-50 text-sky-700 ring-sky-600/20", dot: "bg-sky-500" },
  ending: { label: "Ending soon", pill: "bg-amber-50 text-amber-800 ring-amber-600/25", dot: "bg-amber-500" },
  expired: { label: "Expired", pill: "bg-rose-50 text-rose-700 ring-rose-600/20", dot: "bg-rose-500" },
  paused: { label: "Paused", pill: "bg-slate-100 text-slate-700 ring-slate-500/20", dot: "bg-slate-500" },
};

export function inr(n: number) {
  return "₹" + Math.round(n).toLocaleString("en-IN");
}
/** Money in the business's own currency (₹ or AED). */
export function cash(n: number, country: "IN" | "AE" = "IN") {
  return country === "AE" ? "AED " + Math.round(n).toLocaleString("en-AE") : inr(n);
}
export const COUNTRY_LABEL: Record<"IN" | "AE", string> = { IN: "India", AE: "UAE" };
export function relTime(iso: string | null) {
  if (!iso) return "never";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}
export function normalizeBiz(b: Biz): Biz {
  return {
    ...b,
    staff_count: Number(b.staff_count),
    bills_today: Number(b.bills_today),
    sales_today: Number(b.sales_today),
    item_count: Number(b.item_count),
    bills_total: Number(b.bills_total),
    sales_30d: Number(b.sales_30d),
    allowed_modules: { ...DEFAULT_FEATURES[b.business_type], ...(b.allowed_modules ?? {}) },
  };
}

// ---------- Control Center: admin roles, people, role templates ----------
export type AdminRole = "owner" | "support" | "sales";
export type AdminAction = "view" | "people" | "create" | "manage" | "roles" | "team";
export const ADMIN_ROLE_LABEL: Record<AdminRole, string> = { owner: "Owner", support: "Support", sales: "Sales" };
export function adminMay(role: AdminRole | null, action: AdminAction) {
  if (role === "owner") return true;
  if (role === "support") return action === "view" || action === "people";
  if (role === "sales") return action === "view" || action === "create";
  return false;
}

export interface Person {
  kind: "member" | "invite";
  user_id: string | null;
  invite_id: string | null;
  name: string | null;
  login: string;
  role: string;
  role_key: string | null;
  title: string | null;
  perms: string[];
  custom: boolean;
  active: boolean;
  must_change: boolean;
  last_sign_in_at: string | null;
  created_at: string;
}

export interface RoleTemplate {
  business_type: BusinessType;
  key: string;
  name: string;
  perms: string[];
  sort: number;
}

/** A temporary password that is easy to read out on the phone: Kx7-mango-42 */
export function tempPassword() {
  const words = ["mango", "river", "pepper", "lotus", "coconut", "monsoon", "cashew", "jasmine", "banyan", "harbor", "spice", "palm"];
  const rand = (n: number) => {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0] % n;
  };
  const letters = "ABCDEFGHJKMNPQRSTUVWXYZ";
  const lower = "abcdefghjkmnpqrstuvwxyz";
  return `${letters[rand(letters.length)]}${lower[rand(lower.length)]}${rand(10)}-${words[rand(words.length)]}-${10 + rand(90)}`;
}

/** Same rule the server uses: a 10-digit Indian mobile gets 91, a UAE 05x number gets 971. */
export function loginAddress(login: string) {
  const v = login.trim().toLowerCase();
  if (v.includes("@")) return v;
  let d = v.replace(/\D/g, "");
  if (d.length === 10 && /^[6-9]/.test(d)) d = "91" + d;
  else if (d.length === 10 && d.startsWith("05")) d = "971" + d.slice(1);
  if (d.length < 10 || d.length > 15) return null;
  return `${d}@phone.malabarcode.invalid`;
}

export const ACTION_LABEL: Record<string, string> = {
  "business.created": "Business created",
  "person.added": "Person added",
  "person.invited": "Invite sent",
  "person.changed": "Person changed",
  "person.removed": "Person removed",
  "person.invite_cancelled": "Invite cancelled",
  "person.password_reset": "Password reset",
  "role.saved": "Role saved",
  "role.deleted": "Role deleted",
  "team.added": "Admin added",
  "team.role": "Admin role changed",
  "team.removed": "Admin removed",
  "feature.saved": "Feature changed",
};
