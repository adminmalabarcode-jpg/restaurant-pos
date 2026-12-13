import { NextResponse } from "next/server";
import { anonDb } from "@/lib/zimmerstack";
import { billingToken } from "@/lib/razorpay";
import { ensureOrder, getPay, ready } from "@/lib/qr-pay-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Guest taps Pay: check the cart, work out the bill, open a Razorpay order on the restaurant's account. */
export async function POST(request: Request) {
  if (!ready()) return NextResponse.json({ error: "Online payment is not available. Please pay at the counter." }, { status: 503 });
  const b = (await request.json().catch(() => ({}))) as { token?: string; items?: unknown; note?: string; name?: string };
  if (!b.token || !Array.isArray(b.items)) return NextResponse.json({ error: "Add something to your order" }, { status: 400 });
  const { data, error } = await anonDb().rpc("qr_pay_start", { p_btoken: billingToken(), p_token: b.token, p_items: b.items, p_note: b.note ?? "", p_name: b.name ?? "" });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  try {
    const p = await getPay((data as { key: string }).key);
    if (!p) throw new Error("Order not found");
    return NextResponse.json(await ensureOrder(p));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not start the payment", key: (data as { key: string }).key }, { status: 502 });
  }
}
