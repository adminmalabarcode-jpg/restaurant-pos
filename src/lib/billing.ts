export interface SaasPlan {
  id: string;
  name: string;
  country: "IN" | "AE";
  currency: "INR" | "AED";
  price_month: number;
  price_year: number;
  max_staff: number | null;
  blurb: string;
  features: string[];
  active: boolean;
  sort: number;
}

export interface SaasInvoice {
  id: string;
  invoice_no: string | null;
  restaurant_id: string;
  plan_id: string;
  plan_name: string;
  cycle: "month" | "year";
  period_start: string | null;
  period_end: string | null;
  currency: string;
  amount: number;
  tax_rate: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  status: "due" | "paid" | "void";
  method: string | null;
  reference: string | null;
  rzp_payment_id: string | null;
  buyer: { name?: string; address?: string | null; gstin?: string | null; phone?: string | null; country?: string };
  seller: { name?: string; address?: string | null; gstin?: string | null; state_code?: string; email?: string | null; phone?: string | null };
  created_at: string;
  paid_at: string | null;
}

export interface Quote {
  plan_id: string;
  plan_name: string;
  cycle: "month" | "year";
  currency: string;
  amount: number;
  tax_rate: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
}

const fmt = new Map<string, Intl.NumberFormat>();
/** ₹1,199 or AED 215 (whole amounts without decimals). */
export function price(n: number | string, currency: string) {
  const v = Number(n ?? 0);
  const whole = Number.isInteger(v);
  const key = `${currency}:${whole}`;
  let f = fmt.get(key);
  if (!f) {
    f = new Intl.NumberFormat(currency === "AED" ? "en-AE" : "en-IN", { style: "currency", currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
    fmt.set(key, f);
  }
  return f.format(v);
}

export const METHOD_LABEL: Record<string, string> = { razorpay: "Online (Razorpay)", bank: "Bank transfer", upi: "UPI", cash: "Cash", free: "Free period" };

/** Loads Razorpay Checkout once. */
export function loadRazorpay(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if ((window as unknown as { Razorpay?: unknown }).Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}
