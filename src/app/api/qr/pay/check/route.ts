import { NextResponse } from "next/server";
import { check, getPay, ready } from "@/lib/qr-pay-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The guest page asks this while a payment is unfinished: if Razorpay has the money, the order goes through. */
export async function POST(request: Request) {
  if (!ready()) return NextResponse.json({ status: "unpaid" });
  const { key } = (await request.json().catch(() => ({}))) as { key?: string };
  try {
    const p = key ? await getPay(key) : null;
    if (!p) return NextResponse.json({ error: "Order not found" }, { status: 404 });
    return NextResponse.json(await check(p));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not check the payment" }, { status: 502 });
  }
}
