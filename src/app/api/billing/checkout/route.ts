import { NextResponse } from "next/server";
import { anonDb, userDb } from "@/lib/zimmerstack";
import { billingToken, rzp, rzpConfigured, rzpKeyId, rzpTestMode } from "@/lib/razorpay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Prepared = { invoice_id: string; subunits: number; currency: string; plan_name: string; cycle: string; total: number; buyer: { name?: string; phone?: string } };

/**
 * Owner or manager starts paying for a plan. Body: { restaurantId, planId, cycle }.
 * 1. billing_prepare (as them) checks the role and works out price + GST, and opens an invoice.
 * 2. We create a Razorpay order for exactly that amount and tie it to the invoice.
 * 3. The browser opens Razorpay Checkout with the order.
 */
export async function POST(request: Request) {
  const access = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!access) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!rzpConfigured() || !billingToken()) {
    return NextResponse.json({ error: "Online payment is not set up yet. Pay by bank transfer or UPI and tell support." }, { status: 503 });
  }
  const body = (await request.json().catch(() => ({}))) as { restaurantId?: string; planId?: string; cycle?: string };
  if (!body.restaurantId || !body.planId || !body.cycle) return NextResponse.json({ error: "Pick a plan" }, { status: 400 });

  const { data, error } = await userDb(access).rpc("billing_prepare", { p_rid: body.restaurantId, p_plan: body.planId, p_cycle: body.cycle });
  if (error) return NextResponse.json({ error: error.message }, { status: 403 });
  const p = data as Prepared;

  try {
    const order = await rzp<{ id: string; amount: number; currency: string }>("POST", "/orders", {
      amount: p.subunits,
      currency: p.currency,
      receipt: p.invoice_id.slice(0, 40),
      notes: { invoice_id: p.invoice_id, restaurant_id: body.restaurantId, plan: body.planId, cycle: body.cycle },
    });
    const { error: aErr } = await anonDb().rpc("billing_attach_order", { p_token: billingToken(), p_invoice: p.invoice_id, p_order: order.id });
    if (aErr) throw new Error(aErr.message);
    return NextResponse.json({
      keyId: rzpKeyId(),
      test: rzpTestMode(),
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      description: `${p.plan_name} plan · ${p.cycle === "year" ? "1 year" : "1 month"}`,
      prefill: { name: p.buyer?.name ?? "", contact: p.buyer?.phone ?? "" },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not start the payment" }, { status: 502 });
  }
}
