import type { LoyaltySettings } from "./types";

export const DEFAULT_LOYALTY: LoyaltySettings = { on: false, earn_per_100: 5, point_value: 0.1, min_redeem: 100, max_pct: 20 };

export function loyaltyOf(l: Partial<LoyaltySettings> | null | undefined): LoyaltySettings {
  const x = { ...DEFAULT_LOYALTY, ...(l ?? {}) };
  return { ...x, earn_per_100: Number(x.earn_per_100), point_value: Number(x.point_value), min_redeem: Number(x.min_redeem), max_pct: Number(x.max_pct) };
}

/** What the client has, for the settle screen. Amounts in rupees. */
export interface ClientBenefits {
  name: string;
  points: number;
  loyalty: LoyaltySettings | null; // null = points off
  membership: { id: string; name: string; pct: number; eligible: { lineId: string; amount: number }[] } | null;
  packs: { id: string; name: string; lineId: string; lineName: string; unitPrice: number; qty: number; left: number }[];
}

export interface BenefitChoice {
  packs: string[]; // client_offer ids in use
  membership: boolean;
  points: number;
}

/** Same sums as settle_order on the server, in paise. */
export function benefitAmounts(b: ClientBenefits, c: BenefitChoice, subtotal: number, manual: number) {
  const P = (n: number) => Math.round(n * 100);
  const cover: Record<string, number> = {};
  let packP = 0;
  for (const p of b.packs) {
    if (!c.packs.includes(p.id)) continue;
    const use = Math.min(Math.floor(p.qty), p.left);
    if (use <= 0) continue;
    const a = P(p.unitPrice * use);
    cover[p.lineId] = (cover[p.lineId] ?? 0) + a;
    packP += a;
  }
  let memP = 0;
  if (c.membership && b.membership) {
    const base = b.membership.eligible.reduce((s, l) => s + P(l.amount) - (cover[l.lineId] ?? 0), 0);
    memP = Math.round((base * b.membership.pct) / 100);
  }
  let capP = 0;
  let maxPoints = 0;
  if (b.loyalty) {
    capP = Math.round((Math.max(P(subtotal) - packP - memP - P(manual), 0) * b.loyalty.max_pct) / 100);
    maxPoints = b.loyalty.point_value > 0 ? Math.min(b.points, Math.floor(capP / P(b.loyalty.point_value) + 1e-9)) : 0;
    if (maxPoints < b.loyalty.min_redeem) maxPoints = 0;
  }
  const pts = Math.min(c.points, maxPoints);
  const ptsP = b.loyalty ? P(pts * b.loyalty.point_value) : 0;
  return { packP, memP, pts, ptsP, maxPoints, totalP: packP + memP + ptsP };
}
