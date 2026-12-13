import { NextResponse } from "next/server";
import { anonDb } from "@/lib/zimmerstack";
import { billingToken, verifyPaymentSignature } from "@/lib/razorpay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Razorpay Checkout finished. Check its signature, then mark the invoice paid and extend the plan. */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as { razorpay_order_id?: string; razorpay_payment_id?: string; razorpay_signature?: string };
  const orderId = b.razorpay_order_id ?? "";
  const paymentId = b.razorpay_payment_id ?? "";
  if (!verifyPaymentSignature(orderId, paymentId, b.razorpay_signature ?? "")) {
    return NextResponse.json({ error: "We could not confirm this payment. If money was taken, it will show here within a few minutes." }, { status: 400 });
  }
  const { data, error } = await anonDb().rpc("billing_order_paid", {
    p_token: billingToken(), p_order: orderId, p_payment: paymentId, p_amount: null, p_source: "checkout", p_payload: { payment_id: paymentId },
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}
