import type { BusinessType, Modules, OrderType } from "./types";

/** Words that change with the kind of business, so one app fits a hotel, a hardware shop or a salon. */
export interface Terms {
  business: string;
  catalog: string;   // nav label for the item list
  item: string;      // one thing you sell
  items: string;
  takeaway: string;  // the counter / walk-in order type
  sampleHint: string;
}

export const TERMS: Record<BusinessType, Terms> = {
  restaurant: { business: "Restaurant", catalog: "Menu", item: "Dish", items: "Dishes", takeaway: "Takeaway", sampleHint: "12 sample dishes with photos" },
  retail: { business: "Shop", catalog: "Products", item: "Product", items: "Products", takeaway: "Counter sale", sampleHint: "Cement, steel, sand, tiles and pipes with GST and HSN" },
  salon: { business: "Salon", catalog: "Services", item: "Service", items: "Services", takeaway: "Walk-in", sampleHint: "Haircut, beard, facial and a few products" },
  lodge: { business: "Hotel", catalog: "Items", item: "Item", items: "Items", takeaway: "Counter", sampleHint: "Standard, Deluxe and Suite rooms on two floors" },
  clinic: { business: "Clinic", catalog: "Services & fees", item: "Service", items: "Services", takeaway: "Walk-in", sampleHint: "Consultation, common procedures and a few medicines" },
};

export const BUSINESS_TYPES: { value: BusinessType; label: string; blurb: string }[] = [
  { value: "restaurant", label: "Restaurant / Café", blurb: "Tables, KOT, kitchen screen, delivery" },
  { value: "retail", label: "Shop / Hardware", blurb: "Counter sales, kg/bag/sq.ft, GST invoice" },
  { value: "salon", label: "Salon / Spa", blurb: "Services, walk-ins, customer list" },
  { value: "lodge", label: "Lodge / Hotel", blurb: "Rooms, check-in, Booking.com and Agoda" },
  { value: "clinic", label: "Clinic / Hospital", blurb: "Doctors, tokens, patient records, prescriptions" },
];

export const MODULE_LABELS: { key: keyof Modules; label: string; hint: string }[] = [
  { key: "dine_in", label: "Dine-in orders", hint: "Customers sit at a table" },
  { key: "tables", label: "Tables screen", hint: "Floor view with table status" },
  { key: "kot", label: "KOT", hint: "Send order tickets to the kitchen" },
  { key: "kitchen", label: "Kitchen screen", hint: "Live screen for cooks" },
  { key: "delivery", label: "Delivery", hint: "Address, delivery charge" },
  { key: "stock", label: "Stock and purchases", hint: "Stock counts, low-stock alerts, supplier bills" },
  { key: "khata", label: "Khata (credit)", hint: "Sell on credit, limits, collect later" },
  { key: "quotes", label: "Quotations and challans", hint: "Quotes that become bills, delivery challans" },
  { key: "returns", label: "Returns and credit notes", hint: "Take items back, refund or reduce khata" },
  { key: "appointments", label: "Appointments and online booking", hint: "Calendar per stylist, booking link for clients" },
  { key: "loyalty", label: "Loyalty, packages and memberships", hint: "Points on every bill, prepaid packs, member discounts" },
  { key: "rooms", label: "Rooms and front desk", hint: "Bookings, check-in, room bills, Booking.com and Agoda" },
  { key: "consent", label: "Guest consent forms", hint: "Guests read and sign your forms online before check-in" },
];

export const DEFAULT_MODULES: Modules = { dine_in: true, tables: true, kot: true, kitchen: true, delivery: true, stock: false, khata: false, quotes: false, returns: false, appointments: false, loyalty: false, rooms: false, consent: true };

export function modulesOf(m: Partial<Modules> | null | undefined): Modules {
  return { ...DEFAULT_MODULES, ...(m ?? {}) };
}

export function termsOf(t: BusinessType | null | undefined): Terms {
  return TERMS[t ?? "restaurant"] ?? TERMS.restaurant;
}

export function orderTypeLabel(type: OrderType, terms: Terms) {
  return type === "dine_in" ? "Dine-in" : type === "delivery" ? "Delivery" : terms.takeaway;
}

/** Order types this business uses, in tab order. Counter sale is always available. */
export function enabledOrderTypes(m: Modules): OrderType[] {
  const out: OrderType[] = [];
  if (m.dine_in) out.push("dine_in");
  out.push("takeaway");
  if (m.delivery) out.push("delivery");
  return out;
}

export const UNITS = ["nos", "kg", "g", "bag", "ton", "litre", "m", "ft", "sqft", "cft", "box", "set", "pair", "service", "plate"];

/** 2 → "2", 2.5 → "2.5", 1.125 → "1.125" */
export function fmtQty(q: number) {
  return Number(q).toFixed(3).replace(/\.?0+$/, "");
}

/** Quantity with unit, leaving out the default "nos". */
export function qtyWithUnit(q: number, unit?: string | null) {
  const u = unit && unit !== "nos" && unit !== "service" && unit !== "plate" ? ` ${unit}` : "";
  return `${fmtQty(q)}${u}`;
}

export const PRICE_LEVELS: { value: "retail" | "wholesale" | "contractor"; label: string }[] = [
  { value: "retail", label: "Retail" },
  { value: "wholesale", label: "Wholesale" },
  { value: "contractor", label: "Contractor" },
];

/** The item's price at a price level; falls back to the normal price. */
export function priceAt(i: { price: number; wholesale_price?: number | null; contractor_price?: number | null }, level: string) {
  if (level === "wholesale" && i.wholesale_price !== null && i.wholesale_price !== undefined) return Number(i.wholesale_price);
  if (level === "contractor" && i.contractor_price !== null && i.contractor_price !== undefined) return Number(i.contractor_price);
  return Number(i.price);
}
