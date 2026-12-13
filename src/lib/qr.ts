import qrcode from "qrcode-generator";
import type { QrSettings } from "@/lib/types";

export const QR_DEFAULTS: QrSettings = { mode: "off", confirm: true, call_waiter: true };
export const qrSettingsOf = (q: Partial<QrSettings> | null | undefined): QrSettings => ({ ...QR_DEFAULTS, ...(q ?? {}) });

/** The address printed on a table card. */
export const tableLink = (origin: string, token: string) => `${origin.replace(/\/$/, "")}/q/${token}`;

/** A QR code as one SVG path (dark modules), sized in module units with a 4-module quiet zone. */
export function qrPath(text: string) {
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
  return { d, size: n + 8 };
}

export interface QrLine { menu_item_id: string; name: string; qty: number; price: number; note?: string }
export interface QrOrderRow {
  id: string;
  table_id: string;
  status: "unpaid" | "pending" | "accepted" | "rejected";
  items: QrLine[];
  note: string;
  guest_name: string;
  total: number;
  pay: "counter" | "online";
  created_at: string;
  decided_at: string | null;
}
export interface QrCallRow { id: string; table_id: string; created_at: string; done_at: string | null }
