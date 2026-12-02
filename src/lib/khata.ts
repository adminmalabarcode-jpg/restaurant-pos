import { money } from "./format";

/** wa.me link with the message filled in. Indian 10-digit numbers get +91. */
export function whatsappLink(phone: string, text: string) {
  let d = phone.replace(/\D/g, "");
  if (d.length === 10) d = "91" + d;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

export function reminderText(opts: { name: string | null; business: string; balance: number; upi?: string | null; overdueDays?: number }) {
  const who = opts.name ? `Hello ${opts.name},` : "Hello,";
  const late = opts.overdueDays && opts.overdueDays > 0 ? ` It is ${opts.overdueDays} days past the due date.` : "";
  const upi = opts.upi ? ` You can pay by UPI to ${opts.upi}.` : "";
  return `${who} your balance with ${opts.business} is ${money(opts.balance)}.${late}${upi} Thank you.`;
}

export interface KhataRow {
  id: string;
  name: string | null;
  phone: string;
  gstin: string | null;
  credit_limit: number | null;
  credit_days: number;
  balance: number;
  due_since: string | null;
  overdue_days: number;
  last_payment: string | null;
}
