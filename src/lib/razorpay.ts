import crypto from "node:crypto";

/** Razorpay keys live only on the server (Vercel env). rzp_test_ keys = test mode: no real money. */
export const rzpKeyId = () => process.env.RAZORPAY_KEY_ID ?? "";
const rzpSecret = () => process.env.RAZORPAY_KEY_SECRET ?? "";
export const rzpConfigured = () => Boolean(rzpKeyId() && rzpSecret());
export const rzpTestMode = () => rzpKeyId().startsWith("rzp_test_");
export const billingToken = () => process.env.BILLING_TOKEN ?? "";

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
const hmac = (secret: string, data: string) => crypto.createHmac("sha256", secret).update(data).digest("hex");

/** Signature Razorpay Checkout returns after a payment: HMAC(order_id|payment_id, key secret). */
export function verifyPaymentSignature(orderId: string, paymentId: string, signature: string) {
  if (!rzpSecret() || !orderId || !paymentId || !signature) return false;
  return safeEqual(hmac(rzpSecret(), `${orderId}|${paymentId}`), signature);
}

/** Webhook signature: HMAC(raw body, webhook secret). */
export function verifyWebhookSignature(raw: string, signature: string | null) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET ?? "";
  if (!secret || !signature) return false;
  return safeEqual(hmac(secret, raw), signature);
}

export async function rzp<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: "Basic " + Buffer.from(`${rzpKeyId()}:${rzpSecret()}`).toString("base64"),
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { description?: string } };
  if (!res.ok) throw new Error(json.error?.description || `Razorpay error ${res.status}`);
  return json;
}
