/**
 * Country of the signed-in business: money, tax names, phone format, time zone.
 * The software provider picks India or UAE per business in the Control Center.
 */
export type Country = "IN" | "AE";

export interface CountryInfo {
  code: Country;
  currency: "INR" | "AED";
  symbol: string;
  numberLocale: string;
  timeZone: string;
  taxName: "GST" | "VAT";
  taxIdName: "GSTIN" | "TRN";
  itemCodeName: string;
  phoneCode: string;
  phoneHint: string;
  decimals: number;
}

export const COUNTRIES: Record<Country, CountryInfo> = {
  IN: { code: "IN", currency: "INR", symbol: "₹", numberLocale: "en-IN", timeZone: "Asia/Kolkata", taxName: "GST", taxIdName: "GSTIN", itemCodeName: "HSN / SAC", phoneCode: "91", phoneHint: "10-digit mobile", decimals: 0 },
  AE: { code: "AE", currency: "AED", symbol: "AED ", numberLocale: "en-AE", timeZone: "Asia/Dubai", taxName: "VAT", taxIdName: "TRN", itemCodeName: "Item code", phoneCode: "971", phoneHint: "05X XXX XXXX", decimals: 2 },
};

let current: CountryInfo = COUNTRIES.IN;

export function setCountry(c: string | null | undefined) {
  current = COUNTRIES[(c === "AE" ? "AE" : "IN") as Country];
}

export function loc(): CountryInfo {
  return current;
}

export const EMIRATES: { key: string; label: string; ar: string }[] = [
  { key: "abu_dhabi", label: "Abu Dhabi", ar: "أبوظبي" },
  { key: "dubai", label: "Dubai", ar: "دبي" },
  { key: "sharjah", label: "Sharjah", ar: "الشارقة" },
  { key: "ajman", label: "Ajman", ar: "عجمان" },
  { key: "umm_al_quwain", label: "Umm Al Quwain", ar: "أم القيوين" },
  { key: "ras_al_khaimah", label: "Ras Al Khaimah", ar: "رأس الخيمة" },
  { key: "fujairah", label: "Fujairah", ar: "الفجيرة" },
];

export const TAX_CATEGORIES: { key: "standard" | "zero" | "exempt" | "out_of_scope"; label: string; hint: string }[] = [
  { key: "standard", label: "Standard 5%", hint: "Most goods and services" },
  { key: "zero", label: "Zero-rated 0%", hint: "e.g. exports, some health and education" },
  { key: "exempt", label: "Exempt", hint: "e.g. some financial services, residential rent" },
  { key: "out_of_scope", label: "Out of scope", hint: "Not a supply for VAT, e.g. a government fee passed on" },
];

/** WhatsApp/phone number with country code, digits only. */
export function intlPhone(phone: string, c: CountryInfo = current) {
  let d = phone.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith(c.phoneCode)) return d;
  if (d.startsWith("0")) d = d.slice(1);
  return c.phoneCode + d;
}

/** The phone number as the database stores it for this country, or null when it is not a valid mobile. */
export function normPhone(phone: string, c: CountryInfo = current): string | null {
  let d = phone.replace(/\D/g, "");
  if (c.code === "AE") {
    if (d.startsWith("00971")) d = d.slice(5);
    else if (d.startsWith("971")) d = d.slice(3);
    if (d.startsWith("0")) d = d.slice(1);
    return d.length === 9 && d.startsWith("5") ? "0" + d : null;
  }
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d.length === 10 ? d : null;
}

/** Time-zone offset of a zone on a given day, e.g. "+05:30" or "+04:00". */
export function zoneOffset(day: string, timeZone = current.timeZone) {
  const d = new Date(`${day}T12:00:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(d);
  const name = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = name.match(/GMT([+-]\d{2}):?(\d{2})?/);
  return m ? `${m[1]}:${m[2] ?? "00"}` : "+00:00";
}

/** VAT return periods: monthly, or quarters starting in a given month (FTA "stagger"). */
export function vatPeriod(date: Date, period: "monthly" | "quarterly", firstMonth: number) {
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  let startM = m;
  let startY = y;
  let len = 1;
  if (period === "quarterly") {
    len = 3;
    const off = (((m - firstMonth) % 3) + 3) % 3;
    startM = m - off;
    if (startM < 1) {
      startM += 12;
      startY -= 1;
    }
  }
  const from = new Date(Date.UTC(startY, startM - 1, 1));
  const to = new Date(Date.UTC(startY, startM - 1 + len, 0));
  const due = new Date(to);
  due.setUTCDate(due.getUTCDate() + 28);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { from: iso(from), to: iso(to), due: iso(due) };
}
