import { NextResponse } from "next/server";
import { anonDb } from "@/lib/zimmerstack";
import { billingToken, verifyWebhookSignature } from "@/lib/razorpay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Entity = { id?: string; order_id?: string; amount?: number; status?: string; error_description?: string };
type Event = { event?: string; payload?: { payment?: { entity?: Entity }; order?: { entity?: Entity } } };

/**
 * Razorpay webhook (Dashboard → Webhooks → https://app.malabarcode.com/api/billing/webhook,
 * events: payment.captured, order.paid, payment.failed). Backup for when the browser closes before /verify.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  if (!verifyWebhookSignature(raw, request.headers.get("x-razorpay-signature"))) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }
  let ev: Event;
  try {
    ev = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }
  const pay = ev.payload?.payment?.entity ?? {};
  const orderId = pay.order_id ?? ev.payload?.order?.entity?.id ?? "";
  const db = anonDb();
  const token = billingToken();

  if ((ev.event === "payment.captured" || ev.event === "order.paid") && orderId) {
    const { error } = await db.rpc("billing_order_paid", {
      p_token: token, p_order: orderId, p_payment: pay.id ?? null, p_amount: pay.amount ?? null, p_source: ev.event,
      p_payload: { payment_id: pay.id ?? null, amount: pay.amount ?? null, status: pay.status ?? null },
    });
    // 5xx makes Razorpay retry.
    if (error) return NextResponse.json({ error: "could not save" }, { status: 503 });
    return NextResponse.json({ ok: true });
  }
  await db.rpc("billing_log_event", {
    p_token: token, p_event: ev.event ?? "unknown", p_ref: orderId || pay.id || "", p_result: pay.error_description ?? pay.status ?? "",
    p_payload: { payment_id: pay.id ?? null, status: pay.status ?? null },
  });
  return NextResponse.json({ ok: true });
}
