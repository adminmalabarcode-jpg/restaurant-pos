import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { anonDb } from "@/lib/zimmerstack";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The demo form on malabarcode.com posts here (a different origin from the app).
const ORIGINS = new Set(["https://malabarcode.com", "https://www.malabarcode.com", "https://app.malabarcode.com"]);
function cors(origin: string | null) {
  const h: Record<string, string> = { Vary: "Origin" };
  if (origin && ORIGINS.has(origin)) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type";
  }
  return h;
}

export function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: cors(request.headers.get("origin")) });
}

/** Website demo request → a new lead in Control Center → Leads (and an alert if alerts are on). */
export async function POST(request: Request) {
  const headers = cors(request.headers.get("origin"));
  const b = (await request.json().catch(() => ({}))) as Record<string, string | undefined>;
  // Bots fill every field; people never see this one.
  if (b.website) return NextResponse.json({ ok: true }, { headers });
  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0]!.trim();
  const ipHash = crypto.createHash("sha256").update(`${ip}|${process.env.BILLING_TOKEN ?? "mc"}`).digest("hex").slice(0, 32);
  const { error } = await anonDb().rpc("lead_submit", {
    p_name: b.name ?? "", p_phone: b.phone ?? "", p_business: b.business ?? "", p_type: b.type ?? "",
    p_city: b.city ?? "", p_message: b.message ?? "", p_ip_hash: ipHash,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400, headers });
  return NextResponse.json({ ok: true }, { headers });
}
