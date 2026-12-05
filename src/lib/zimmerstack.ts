/**
 * ZimmerStack Connect (channel manager) — server only.
 * Sends free-room counts and prices to Booking.com, Agoda and other sites, and checks the
 * signature of the bookings it sends back. Keys come from Vercel environment variables:
 *   ZS_API_KEY            partner key (zsk_test_… on the sandbox, zsk_live_… later)
 *   ZS_WEBHOOK_SECRET     whsec_… from the webhook endpoint
 *   CHANNEL_INGEST_TOKEN  random secret shared with the database functions
 *   CRON_SECRET           protects the daily check
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const BASE = "https://api.zimmerstack.com/api/v1/connect-api/v1";

export class ZsError extends Error {
  constructor(message: string, public status: number, public body?: unknown) {
    super(message);
  }
}

export function zsConfigured() {
  return Boolean(process.env.ZS_API_KEY);
}

/** One call to ZimmerStack. `propertyId` is sent as X-ZS-Property (needed with a partner key). */
export async function zs<T = unknown>(method: string, path: string, opts: { propertyId?: number | string | null; body?: unknown; idempotencyKey?: string } = {}): Promise<T> {
  const key = process.env.ZS_API_KEY;
  if (!key) throw new ZsError("The channel manager key is not set up yet (ZS_API_KEY).", 503);
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, Accept: "application/json" };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.propertyId) headers["X-ZS-Property"] = String(opts.propertyId);
  if (opts.idempotencyKey) headers["x-idempotency-key"] = opts.idempotencyKey;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!res.ok) {
    const msg = (json as { message?: string; error?: { message?: string } } | null)?.error?.message
      ?? (json as { message?: string } | null)?.message
      ?? `Channel manager answered ${res.status}`;
    throw new ZsError(msg, res.status, json);
  }
  return json as T;
}

/** Standard Webhooks check: HMAC-SHA256 over "id.timestamp.body", key = base64 after "whsec_". */
export function verifyWebhook(rawBody: string, headers: Headers, secret: string, toleranceSec = 300): boolean {
  const id = headers.get("webhook-id");
  const ts = headers.get("webhook-timestamp");
  const sigHeader = headers.get("webhook-signature");
  if (!id || !ts || !sigHeader || !secret) return false;
  const now = Math.floor(Date.now() / 1000);
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(now - t) > toleranceSec) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${rawBody}`).digest();
  return sigHeader.split(" ").some((part) => {
    const sig = part.split(",")[1];
    if (!sig) return false;
    const given = Buffer.from(sig, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** Supabase as nobody: the database functions check CHANNEL_INGEST_TOKEN themselves. */
export function anonDb() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Supabase as the signed-in person who called our route (their row rules apply). */
export function userDb(accessToken: string) {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

type Cell = { zs_room_type_id: number | null; zs_rate_plan_id: number | null; date: string; available: number; rate: number };

/** Joins runs of nights with the same value into date ranges, to keep requests small. */
function ranges(cells: Cell[], idKey: "zs_room_type_id" | "zs_rate_plan_id", valueKey: "available" | "rate") {
  const byId = new Map<number, Cell[]>();
  for (const c of cells) {
    const id = c[idKey];
    if (!id) continue;
    if (!byId.has(id)) byId.set(id, []);
    byId.get(id)!.push(c);
  }
  const items: { id: number; dateFrom: string; dateTo: string; value: number }[] = [];
  for (const [id, list] of byId) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    let cur: { id: number; dateFrom: string; dateTo: string; value: number } | null = null;
    for (const c of list) {
      const v = Number(c[valueKey]);
      const nextDay = cur ? new Date(Date.parse(cur.dateTo + "T00:00:00Z") + 86400000).toISOString().slice(0, 10) : "";
      if (cur && cur.value === v && nextDay === c.date) cur.dateTo = c.date;
      else {
        if (cur) items.push(cur);
        cur = { id, dateFrom: c.date, dateTo: c.date, value: v };
      }
    }
    if (cur) items.push(cur);
  }
  return items;
}

function chunks<T>(xs: T[], n: number) {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/** Sends free rooms and prices for every matched room type from `from` to `to` (inclusive). */
export async function pushNumbers(propertyId: number | string, cells: Cell[], currency: string, withRates = true) {
  const avail = ranges(cells, "zs_room_type_id", "available").map((r) => ({ roomTypeId: r.id, dateFrom: r.dateFrom, dateTo: r.dateTo, available: Math.max(0, Math.floor(r.value)) }));
  for (const part of chunks(avail, 500)) await zs("PUT", "/availability", { propertyId, body: { updates: part } });
  if (withRates) {
    const rates = ranges(cells, "zs_rate_plan_id", "rate").map((r) => ({ ratePlanId: r.id, dateFrom: r.dateFrom, dateTo: r.dateTo, rate: Number(r.value.toFixed(2)), currency }));
    for (const part of chunks(rates, 500)) await zs("PUT", "/rates", { propertyId, body: { updates: part } });
  }
  return { ranges: avail.length };
}

export function isoDay(d: Date) {
  return d.toISOString().slice(0, 10);
}
export function addDays(day: string, n: number) {
  return isoDay(new Date(Date.parse(day + "T00:00:00Z") + n * 86400000));
}
export function todayIn(tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
