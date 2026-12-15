import type { SupabaseClient } from "@supabase/supabase-js";
import { loc, normPhone } from "@/lib/locale";
import { fmtQty } from "@/lib/business";

export type OrderLine = { item_id: string; name: string; qty: number; unit?: string | null };

/** WhatsApp link to a phone number with a message ready to send. */
export function waLink(phone: string | null | undefined, text: string) {
  const local = phone ? normPhone(phone) : null;
  const cc = loc().phoneCode;
  const digits = local ? cc + local.replace(/^0/, "") : "";
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** Keep the order (so it can become a purchase in one tap) and open WhatsApp with the list. */
export async function sendOrder(supabase: SupabaseClient, rid: string, shop: string, sup: { id: string; name: string; phone: string | null }, lines: OrderLine[]) {
  const list = lines.filter((l) => l.qty > 0);
  const { error } = await supabase.rpc("make_purchase_order", { p_restaurant: rid, p_supplier: sup.id, p_items: list.map((l) => ({ item_id: l.item_id, qty: l.qty })) });
  if (error) throw error;
  const text = [`Order from ${shop}`, "", ...list.map((l, i) => `${i + 1}. ${l.name} — ${fmtQty(l.qty)}${l.unit && l.unit !== "nos" ? ` ${l.unit}` : ""}`), "", "Please confirm the price and when you can send it. Thank you."].join("\n");
  window.open(waLink(sup.phone, text), "_blank", "noopener");
}
