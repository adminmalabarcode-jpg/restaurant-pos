import { NextResponse } from "next/server";
import { userDb } from "@/lib/zimmerstack";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MODEL = "google/gemini-2.5-flash";
const GATEWAY = "https://ai-gateway.vercel.sh/v1/chat/completions";

const PROMPT = `You read supplier bills (purchase invoices) for a small Indian or UAE business.
Return ONLY a JSON object, no other text, in this shape:
{
  "supplier_name": string | null,
  "supplier_gstin": string | null,
  "bill_no": string | null,
  "bill_date": "YYYY-MM-DD" | null,
  "items": [
    { "name": string, "qty": number, "unit": string | null, "unit_cost": number, "tax_rate": number | null, "barcode": string | null, "hsn": string | null, "batch": string | null, "expiry": "YYYY-MM" | null, "mrp": number | null }
  ],
  "subtotal": number | null,
  "tax_total": number | null,
  "grand_total": number | null
}
Rules:
- One entry per line item on the bill. Skip totals, discounts rows, round-off and tax summary rows.
- unit_cost is the price of ONE unit BEFORE tax (taxable value / qty when the bill shows both). Never include GST/VAT in unit_cost.
- tax_rate is the GST or VAT percent for that line (e.g. 5, 12, 18). For CGST+SGST add them (9+9 = 18).
- unit in short form: nos, kg, g, litre, ml, box, pack, m, bag, etc. null if not shown.
- Dates on Indian bills are day-month-year.
- For medicines, batch is the batch/lot number, expiry the expiry month (EXP 08/27 = "2027-08"), mrp the printed MRP per unit. null when not shown.
- If something cannot be read, use null. Do not guess numbers that are not on the bill.`;

type Scan = {
  supplier_name: string | null;
  supplier_gstin: string | null;
  bill_no: string | null;
  bill_date: string | null;
  items: { name: string; qty: number; unit: string | null; unit_cost: number; tax_rate: number | null; barcode: string | null; hsn: string | null; batch?: string | null; expiry?: string | null; mrp?: number | null }[];
  subtotal: number | null;
  tax_total: number | null;
  grand_total: number | null;
};

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : null;
};

/** Body: { restaurantId, path } — path is a file the person just uploaded to purchase-bills. */
export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { restaurantId?: string; path?: string };
  if (!body.restaurantId || !body.path) return NextResponse.json({ error: "Missing file" }, { status: 400 });

  const db = userDb(token);
  // Permission check (stock), daily limit, and a record of the scan.
  const { error: permErr } = await db.rpc("note_bill_scan", { p_restaurant: body.restaurantId, p_path: body.path });
  if (permErr) return NextResponse.json({ error: permErr.message }, { status: 403 });

  const { data: file, error: dlErr } = await db.storage.from("purchase-bills").download(body.path);
  if (dlErr || !file) return NextResponse.json({ error: "Could not open the uploaded bill." }, { status: 400 });
  const type = file.type || (body.path.endsWith(".pdf") ? "application/pdf" : "image/jpeg");
  const b64 = Buffer.from(await file.arrayBuffer()).toString("base64");
  const dataUrl = `data:${type};base64,${b64}`;

  const key = process.env.AI_GATEWAY_API_KEY || request.headers.get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN;
  if (!key) return NextResponse.json({ error: "Bill reading is not switched on for this site yet." }, { status: 503 });

  const part =
    type === "application/pdf"
      ? { type: "file", file: { filename: "bill.pdf", file_data: dataUrl } }
      : { type: "image_url", image_url: { url: dataUrl } };

  let res: Response;
  try {
    res = await fetch(GATEWAY, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, part] }],
      }),
    });
  } catch {
    return NextResponse.json({ error: "Could not reach the bill reader. Try again." }, { status: 502 });
  }
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    console.error("bill scan gateway", res.status, t.slice(0, 500));
    const off = res.status === 401 || res.status === 403 || res.status === 402;
    return NextResponse.json(
      { error: off ? (t.includes("customer_verification_required") ? "Bill reading needs a one-time card check in Vercel (AI Gateway) before it can start." : "Bill reading is not switched on for this site yet.") : "The bill reader is busy. Try again in a minute." },
      { status: 502 },
    );
  }
  const out = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const text = out.choices?.[0]?.message?.content ?? "";
  let scan: Scan;
  try {
    scan = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as Scan;
  } catch {
    return NextResponse.json({ error: "Could not read this bill. Try a clearer photo." }, { status: 422 });
  }
  const items = (Array.isArray(scan.items) ? scan.items : [])
    .map((i) => ({
      name: String(i?.name ?? "").trim().slice(0, 120),
      qty: num(i?.qty) ?? 0,
      unit: i?.unit ? String(i.unit).toLowerCase().trim().slice(0, 12) : null,
      unit_cost: num(i?.unit_cost) ?? 0,
      tax_rate: num(i?.tax_rate),
      barcode: i?.barcode ? String(i.barcode).replace(/\s/g, "").slice(0, 40) : null,
      hsn: i?.hsn ? String(i.hsn).replace(/\s/g, "").slice(0, 12) : null,
      batch: i?.batch ? String(i.batch).trim().toUpperCase().slice(0, 40) : null,
      expiry: typeof i?.expiry === "string" && /^\d{4}-\d{2}/.test(i.expiry) ? i.expiry.slice(0, 7) : null,
      mrp: num(i?.mrp),
    }))
    .filter((i) => i.name && i.qty > 0)
    .slice(0, 200);
  const date = typeof scan.bill_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(scan.bill_date) ? scan.bill_date : null;
  return NextResponse.json({
    ok: true,
    scan: {
      supplier_name: scan.supplier_name ? String(scan.supplier_name).slice(0, 120) : null,
      supplier_gstin: scan.supplier_gstin ? String(scan.supplier_gstin).slice(0, 20) : null,
      bill_no: scan.bill_no ? String(scan.bill_no).slice(0, 40) : null,
      bill_date: date,
      items,
      subtotal: num(scan.subtotal),
      tax_total: num(scan.tax_total),
      grand_total: num(scan.grand_total),
    },
  });
}
