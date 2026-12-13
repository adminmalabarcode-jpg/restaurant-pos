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

// ---------- A restaurant's own Razorpay account (QR pay-first at the table) ----------

/** The key that seals each restaurant's Razorpay secret. Only Vercel has BILLING_TOKEN, so the database alone can't open it. */
const sealKey = () => crypto.createHash("sha256").update(`qr-pay:${billingToken()}`).digest();

export function sealSecret(plain: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", sealKey(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}

export function openSecret(sealed: string) {
  const [v, iv, tag, enc] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !enc) throw new Error("Payment keys need to be saved again");
  const d = crypto.createDecipheriv("aes-256-gcm", sealKey(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(enc, "base64")), d.final()]).toString("utf8");
}

export function verifySignatureWith(secret: string, orderId: string, paymentId: string, signature: string) {
  if (!secret || !orderId || !paymentId || !signature) return false;
  return safeEqual(hmac(secret, `${orderId}|${paymentId}`), signature);
}

export class RzpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Razorpay API with a restaurant's own keys. */
export async function rzpWith<T>(keyId: string, secret: string, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: { Authorization: "Basic " + Buffer.from(`${keyId}:${secret}`).toString("base64"), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { description?: string } };
  if (!res.ok) throw new RzpError(json.error?.description || `Razorpay error ${res.status}`, res.status);
  return json;
}
