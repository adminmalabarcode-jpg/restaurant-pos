import type { SupabaseClient } from "@supabase/supabase-js";

export type TicketStatus = "open" | "waiting" | "resolved";
export type TicketCategory = "billing" | "printer" | "login" | "data" | "feature" | "other";

export interface Ticket {
  id: number;
  restaurant_id: string;
  subject: string;
  category: TicketCategory;
  priority: "normal" | "urgent";
  status: TicketStatus;
  opened_by_name: string;
  unread_client: boolean;
  unread_support: boolean;
  rating: number | null;
  context: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

export interface TicketMessage {
  id: number;
  ticket_id: number;
  author: string | null;
  author_name: string;
  from_support: boolean;
  internal: boolean;
  body: string;
  files: string[];
  created_at: string;
}

export const CATEGORIES: { key: TicketCategory; label: string; hint: string }[] = [
  { key: "billing", label: "Billing or payment", hint: "Bill total, tax, settle, refund" },
  { key: "printer", label: "Printer", hint: "Bill or KOT not printing" },
  { key: "login", label: "Login or staff", hint: "Password, staff access" },
  { key: "data", label: "Wrong data", hint: "Stock, reports or a record looks wrong" },
  { key: "feature", label: "New feature", hint: "Something you would like added" },
  { key: "other", label: "Something else", hint: "Anything else" },
];
export const categoryLabel = (k: string) => CATEGORIES.find((c) => c.key === k)?.label ?? "Something else";

export const STATUS: Record<TicketStatus, { label: string; client: string; cls: string }> = {
  open: { label: "Open", client: "With support", cls: "bg-[#FFF4E5] text-[#8A4B07]" },
  waiting: { label: "Waiting for business", client: "Reply from support", cls: "bg-[#E8F0FE] text-[#1A4DB3]" },
  resolved: { label: "Resolved", client: "Solved", cls: "bg-[#E7F6EC] text-[#16743A]" },
};

export const SUPPORT_BUCKET = "support-files";
export const SUPPORT_FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
export const SUPPORT_MAX_BYTES = 5 * 1024 * 1024;

export function fileProblem(f: File): string | null {
  if (!SUPPORT_FILE_TYPES.includes(f.type)) return "Use a photo (JPG, PNG, WebP) or a PDF.";
  if (f.size > SUPPORT_MAX_BYTES) return "File is too big. Use one under 5 MB.";
  return null;
}

/** Uploads screenshots into the business's folder and returns their paths. */
export async function uploadSupportFiles(supabase: SupabaseClient, restaurantId: string, files: File[]) {
  const paths: string[] = [];
  for (const f of files) {
    const ext = f.type === "application/pdf" ? "pdf" : (f.type.split("/")[1] ?? "jpg").replace("jpeg", "jpg");
    const path = `${restaurantId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await supabase.storage.from(SUPPORT_BUCKET).upload(path, f, { contentType: f.type, upsert: false });
    if (error) throw error;
    paths.push(path);
  }
  return paths;
}

/** What the support team needs to know about where the person was, collected without asking. */
export function deviceContext(page: string) {
  if (typeof window === "undefined") return { page };
  const nav = window.navigator as Navigator & { connection?: { effectiveType?: string } };
  return {
    page,
    url: window.location.pathname + window.location.search,
    agent: nav.userAgent,
    screen: `${window.screen.width}×${window.screen.height}`,
    window: `${window.innerWidth}×${window.innerHeight}`,
    online: nav.onLine,
    network: nav.connection?.effectiveType ?? null,
    language: nav.language,
    app_version: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
    at: new Date().toISOString(),
  };
}

/** A short device name for lists: "Chrome on Android". */
export function deviceName(agent: unknown) {
  const a = String(agent ?? "");
  if (!a) return "";
  const os = /Android/i.test(a) ? "Android" : /iPhone|iPad/i.test(a) ? "iPhone/iPad" : /Windows/i.test(a) ? "Windows" : /Mac OS/i.test(a) ? "Mac" : /Linux/i.test(a) ? "Linux" : "";
  const br = /Edg\//.test(a) ? "Edge" : /Chrome\//.test(a) ? "Chrome" : /Firefox\//.test(a) ? "Firefox" : /Safari\//.test(a) ? "Safari" : "Browser";
  return os ? `${br} on ${os}` : br;
}

/** WhatsApp link to the support number set in Control Center → Settings. */
export function supportWhatsApp(phone: string | null | undefined, text: string) {
  let d = String(phone ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 10) d = "91" + d;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}
