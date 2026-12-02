export interface ShiftSummary {
  shift_id: string;
  status: "open" | "closed";
  opened_at: string;
  closed_at: string | null;
  opening_cash: number;
  payments: Record<string, number>;
  cash_sales: number;
  khata_cash?: number;
  cash_refunds?: number;
  cash_in: number;
  cash_out: number;
  expected_cash: number;
  bills: number;
  sales: number;
  discounts: number;
  open_bills: number;
  movements: { kind: "in" | "out"; amount: number; reason: string; at: string }[];
  counted_cash: number | null;
  difference: number | null;
  note: string | null;
}

export interface DayReport {
  day: string;
  totals: {
    bills: number;
    subtotal: number;
    discount: number;
    tax: number;
    delivery_fee: number;
    total: number;
    avg_bill: number;
    guests: number;
  };
  payments: Record<string, number>;
  order_types: Record<string, { bills: number; total: number }>;
  top_items: { name: string; qty: number; amount: number }[];
  hours: { hour: number; bills: number; total: number }[];
  cancelled: { bills: number; total: number };
  returns?: { count: number; total: number; cash: number };
  open_now: { bills: number; total: number };
  shifts: {
    id: string;
    status: string;
    opened_at: string;
    closed_at: string | null;
    opening_cash: number;
    expected_cash: number | null;
    counted_cash: number | null;
    difference: number | null;
  }[];
}

export const METHOD_LABEL: Record<string, string> = { cash: "Cash", upi: "UPI", card: "Card", online: "Online", credit: "Credit (khata)" };

export function hourLabel(h: number): string {
  const suffix = h < 12 ? "am" : "pm";
  const n = h % 12 === 0 ? 12 : h % 12;
  return `${n}${suffix}`;
}
