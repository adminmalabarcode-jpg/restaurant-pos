import { NextResponse } from "next/server";
import { rzpConfigured, rzpKeyId, rzpTestMode } from "@/lib/razorpay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Whether online payment is set up, and in which mode. Shows no keys except the public key id. */
export async function GET() {
  return NextResponse.json({
    configured: rzpConfigured(),
    test: rzpTestMode(),
    keyId: rzpConfigured() ? rzpKeyId() : null,
    webhook: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
    token: Boolean(process.env.BILLING_TOKEN),
  });
}
