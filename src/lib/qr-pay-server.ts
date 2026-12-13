import { anonDb } from "@/lib/zimmerstack";
import { billingToken, openSecret, rzpWith } from "@/lib/razorpay";

export type PayRow = {
  key: string;
  status: "unpaid" | "pending" | "accepted" | "rejected";
  rzp_order_id: string | null;
  amount: number;
  subunits: number;
  currency: string;
  name: string;
  table: string;
  key_id: string | null;
  secret_enc: string | null;
  fresh: boolean;
};

export const ready = () => billingToken().length >= 32;

export async function getPay(key: string): Promise<PayRow | null> {
  const { data, error } = await anonDb().rpc("qr_pay_get", { p_btoken: billingToken(), p_key: key });
  if (error) throw new Error(error.message);
  return (data as PayRow | null) ?? null;
}

export function keysOf(p: { key_id: string | null; secret_enc: string | null }) {
  if (!p.key_id || !p.secret_enc) throw new Error("This restaurant has not finished setting up online payment. Please pay at the counter.");
  return { keyId: p.key_id, secret: openSecret(p.secret_enc) };
}

/** A Razorpay order for this guest order, made once and reused on retry. */
export async function ensureOrder(p: PayRow) {
  const { keyId, secret } = keysOf(p);
  let orderId = p.rzp_order_id;
  if (!orderId) {
    const o = await rzpWith<{ id: string }>(keyId, secret, "POST", "/orders", {
      amount: p.subunits,
      currency: p.currency,
      receipt: `qr_${p.key.slice(0, 30)}`,
      payment_capture: 1,
      notes: { table: p.table, source: "Malabar Code QR order" },
    });
    orderId = o.id;
    const { error } = await anonDb().rpc("qr_pay_attach", { p_btoken: billingToken(), p_key: p.key, p_rzp_order: orderId });
    if (error) throw new Error(error.message);
  }
  return {
    key: p.key,
    keyId,
    orderId,
    amount: p.subunits,
    currency: p.currency,
    name: p.name,
    description: `Table ${p.table}`,
    test: keyId.startsWith("rzp_test_"),
  };
}

type Payment = { id: string; status: string; amount: number; currency: string; order_id: string };

/** Confirms a payment with Razorpay itself (captures it if only authorised), then makes the paid bill. */
export async function settle(p: PayRow, paymentId: string) {
  const { keyId, secret } = keysOf(p);
  let pay = await rzpWith<Payment>(keyId, secret, "GET", `/payments/${encodeURIComponent(paymentId)}`);
  if (pay.order_id !== p.rzp_order_id) throw new Error("This payment is for a different order");
  if (pay.status === "authorized") {
    pay = await rzpWith<Payment>(keyId, secret, "POST", `/payments/${encodeURIComponent(paymentId)}/capture`, { amount: pay.amount, currency: pay.currency });
  }
  if (pay.status !== "captured") return { status: "unpaid" as const };
  const { data, error } = await anonDb().rpc("qr_pay_done", { p_btoken: billingToken(), p_key: p.key, p_payment: pay.id, p_amount: pay.amount / 100 });
  if (error) throw new Error(error.message);
  return data as { status: string };
}

/** Looks for a finished payment on the Razorpay order (the guest closed the page after paying). */
export async function check(p: PayRow) {
  if (p.status !== "unpaid" || !p.rzp_order_id) return { status: p.status };
  const { keyId, secret } = keysOf(p);
  const list = await rzpWith<{ items: Payment[] }>(keyId, secret, "GET", `/orders/${encodeURIComponent(p.rzp_order_id)}/payments`);
  const hit = list.items.find((x) => x.status === "captured") ?? list.items.find((x) => x.status === "authorized");
  if (!hit) return { status: "unpaid" as const };
  return settle(p, hit.id);
}
