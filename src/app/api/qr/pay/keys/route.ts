import { NextResponse } from "next/server";
import { userDb } from "@/lib/zimmerstack";
import { RzpError, billingToken, rzpWith, sealSecret } from "@/lib/razorpay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Owner saves the restaurant's own Razorpay keys. We check them with Razorpay first, then store the
 * secret sealed. An empty keyId removes them (online modes fall back to pay at the counter).
 */
export async function POST(request: Request) {
  const access = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!access) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (billingToken().length < 32) return NextResponse.json({ error: "Online payment is not available yet." }, { status: 503 });
  const b = (await request.json().catch(() => ({}))) as { restaurantId?: string; keyId?: string; keySecret?: string };
  if (!b.restaurantId) return NextResponse.json({ error: "Missing business" }, { status: 400 });
  const keyId = (b.keyId ?? "").trim();
  const secret = (b.keySecret ?? "").trim();
  let sealed = "";
  if (keyId) {
    if (!/^rzp_(test|live)_[A-Za-z0-9]{8,32}$/.test(keyId)) return NextResponse.json({ error: "The Key ID starts with rzp_test_ or rzp_live_" }, { status: 400 });
    if (secret.length < 10) return NextResponse.json({ error: "Paste the Key Secret too" }, { status: 400 });
    try {
      await rzpWith(keyId, secret, "GET", "/orders?count=1");
    } catch (e) {
      const msg = e instanceof RzpError && e.status === 401 ? "Razorpay did not accept these keys. Copy both again from Razorpay → Account & Settings → API Keys." : e instanceof Error ? e.message : "Could not reach Razorpay";
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    sealed = sealSecret(secret);
  }
  const { error } = await userDb(access).rpc("qr_pay_keys_save", { p_rid: b.restaurantId, p_key_id: keyId, p_secret_enc: sealed });
  if (error) return NextResponse.json({ error: error.message }, { status: 403 });
  return NextResponse.json({ ok: true, test: keyId.startsWith("rzp_test_") });
}
