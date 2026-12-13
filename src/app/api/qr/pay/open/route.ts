import { NextResponse } from "next/server";
import { ensureOrder, getPay, ready } from "@/lib/qr-pay-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Try paying again for an order whose payment was not finished. */
export async function POST(request: Request) {
  if (!ready()) return NextResponse.json({ error: "Online payment is not available." }, { status: 503 });
  const { key } = (await request.json().catch(() => ({}))) as { key?: string };
  try {
    const p = key ? await getPay(key) : null;
    if (!p) return NextResponse.json({ error: "Order not found" }, { status: 404 });
    if (p.status !== "unpaid") return NextResponse.json({ status: p.status });
    if (!p.fresh) return NextResponse.json({ error: "This order is too old to pay now. Please order again." }, { status: 410 });
    return NextResponse.json(await ensureOrder(p));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not open the payment" }, { status: 502 });
  }
}
