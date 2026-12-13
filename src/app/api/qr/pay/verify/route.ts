import { NextResponse } from "next/server";
import { getPay, keysOf, ready, settle } from "@/lib/qr-pay-server";
import { verifySignatureWith } from "@/lib/razorpay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Razorpay Checkout finished: check the signature with the restaurant's secret, confirm with Razorpay, send to the kitchen. */
export async function POST(request: Request) {
  if (!ready()) return NextResponse.json({ error: "Online payment is not available." }, { status: 503 });
  const b = (await request.json().catch(() => ({}))) as { key?: string; razorpay_order_id?: string; razorpay_payment_id?: string; razorpay_signature?: string };
  try {
    const p = b.key ? await getPay(b.key) : null;
    if (!p) return NextResponse.json({ error: "Order not found" }, { status: 404 });
    if (p.status !== "unpaid") return NextResponse.json({ status: p.status });
    const { secret } = keysOf(p);
    if (b.razorpay_order_id !== p.rzp_order_id || !verifySignatureWith(secret, p.rzp_order_id ?? "", b.razorpay_payment_id ?? "", b.razorpay_signature ?? "")) {
      return NextResponse.json({ error: "We could not confirm this payment yet. If money was taken, your order will go through in a minute." }, { status: 400 });
    }
    return NextResponse.json(await settle(p, b.razorpay_payment_id ?? ""));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not confirm the payment" }, { status: 502 });
  }
}
