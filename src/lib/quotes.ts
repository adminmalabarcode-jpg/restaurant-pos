export interface QuoteRow {
  id: string;
  quote_no: number;
  customer_name: string | null;
  customer_phone: string | null;
  site_address: string | null;
  status: "draft" | "sent" | "accepted" | "billed" | "cancelled";
  total: number;
  valid_until: string | null;
  created_at: string;
}

export const QUOTE_STATUS: Record<QuoteRow["status"], [string, string]> = {
  draft: ["Draft", "bg-track text-ink-2"],
  sent: ["Sent", "bg-[#EAF0FF] text-[#2546B8]"],
  accepted: ["Agreed", "bg-[#E7F6EC] text-[#16743A]"],
  billed: ["Billed", "bg-brand-soft text-brand"],
  cancelled: ["Cancelled", "bg-[#FDECEC] text-[#B42318]"],
};
