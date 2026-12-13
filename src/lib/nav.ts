import type { LucideIcon } from "lucide-react";
import {
  BarChart3, BedDouble, House, BellRing, BookOpen, CalendarDays, CalendarRange, Globe, BedSingle, SearchCheck, ChefHat, ClipboardList, FileText, Gift, Landmark, LayoutGrid, Package,
  Percent, ReceiptText, RotateCcw, Settings as SettingsIcon, Truck, UserCog, Users, UtensilsCrossed, Wallet,
  ListOrdered, Stethoscope, NotebookPen, FlaskConical, Pill, ShieldCheck, ClipboardCheck, Smartphone, LifeBuoy, CreditCard, QrCode,
} from "lucide-react";
import { clinicOf } from "@/lib/clinic";
import type { Restaurant, Settings } from "@/lib/types";
import type { Perm } from "@/lib/permissions";
import { termsOf } from "@/lib/business";
import { loc } from "@/lib/locale";
import { toneByKey, type Tone } from "@/lib/palette";

export type NavGroup = "Sell" | "Customers" | "Stock" | "Money" | "Setup";
export const NAV_GROUPS: { key: NavGroup; tone: string }[] = [
  { key: "Sell", tone: "coral" },
  { key: "Customers", tone: "grape" },
  { key: "Stock", tone: "teal" },
  { key: "Money", tone: "mint" },
  { key: "Setup", tone: "sky" },
];

export type NavItem = {
  href: string;
  label: string;
  short: string;
  help: string;
  icon: LucideIcon;
  group: NavGroup;
  tone: Tone;
  badge?: number;
};

type Input = {
  restaurant: Restaurant;
  settings: Settings;
  can: (p: Perm) => boolean;
  isOwner: boolean;
  openBills?: number;
  /** Replies from support not read yet. */
  supportUnread?: number;
  /** Guest QR orders and waiter calls waiting for staff. */
  qrWaiting?: number;
};

/** Every page this person can use, in menu order, with the rules for who sees what. */
export function navFor({ restaurant, settings, can, isOwner, openBills = 0, supportUnread = 0, qrWaiting = 0 }: Input) {
  const mods = settings.modules;
  const terms = termsOf(restaurant.business_type);
  const allowedMod = (k: string) => (restaurant.allowed_modules as unknown as Record<string, boolean> | undefined)?.[k] !== false;
  const reportsOn = can("reports") && allowedMod("reports");
  const stockOn = Boolean(mods.stock) && allowedMod("stock") && (can("stock") || can("menu"));
  const khataOn = Boolean(mods.khata) && allowedMod("khata") && (can("settle") || can("customers"));
  const customersOn = allowedMod("customers");
  const quotesOn = Boolean(mods.quotes) && allowedMod("quotes") && can("billing");
  const apptOn = Boolean(mods.appointments) && allowedMod("appointments") && can("billing");
  const remindersOn = customersOn && (Boolean(mods.appointments) || Boolean(mods.loyalty)) && (can("billing") || can("customers"));
  const vatOn = restaurant.country === "AE" && reportsOn;
  const commissionOn = Boolean(mods.appointments) && allowedMod("appointments") && reportsOn;
  const offersOn = Boolean(mods.loyalty) && allowedMod("loyalty") && customersOn && (can("menu") || can("customers"));
  const returnsOn = Boolean(mods.returns) && allowedMod("returns") && (can("cancel_bill") || can("settle"));
  const tablesOn = Boolean(mods.tables) && can("billing");
  const kitchenOn = Boolean(mods.kitchen) && (can("kitchen") || can("billing"));
  const qrOn = qrOrderingOn(restaurant, settings) && (can("billing") || can("settle"));
  const roomsOn = Boolean(mods.rooms) && allowedMod("rooms") && (can("billing") || can("settle"));
  const roomSetupOn = Boolean(mods.rooms) && allowedMod("rooms") && can("settings");

  const g = (group: NavGroup) => toneByKey(NAV_GROUPS.find((x) => x.key === group)!.tone);
  const item = (on: boolean, href: string, label: string, short: string, help: string, icon: LucideIcon, group: NavGroup, badge?: number): NavItem[] =>
    on ? [{ href, label, short, help, icon, group, tone: g(group), badge }] : [];

  if (restaurant.business_type === "clinic") return clinicNav({ settings, can, isOwner, reportsOn, customersOn, item, supportUnread });

  const homeOn = reportsOn;
  const items: NavItem[] = [
    ...item(homeOn, "/home", "Home", "Home", "Today at a glance: sales, money in, what needs you", House, "Sell"),
    ...item(roomsOn, "/rooms", "Front desk", "Rooms", "Arrivals, in house, leaving, rooms to clean", BedDouble, "Sell"),
    ...item(roomsOn, "/rooms/find", "Find a room", "Find", "Free rooms and prices for any dates", SearchCheck, "Sell"),
    ...item(roomsOn, "/rooms/calendar", "Bookings", "Bookings", "Room calendar, all sites in one place", CalendarRange, "Sell"),
    ...item(can("billing"), "/pos", "New order", "Order", "Make a bill", ReceiptText, "Sell"),
    ...item(tablesOn, "/tables", "Tables", "Tables", "Who is sitting where", LayoutGrid, "Sell"),
    ...item(apptOn, "/calendar", "Appointments", "Calendar", "Calendar, walk-ins, online bookings", CalendarDays, "Sell"),
    ...item(can("billing") || can("settle"), "/held", "Open bills", "Bills", "Bills waiting for payment", ClipboardList, "Sell", openBills),
    ...item(qrOn, "/qr-orders", "Table orders", "QR", "Orders and calls from guests' phones", QrCode, "Sell", qrWaiting || undefined),
    ...item(kitchenOn, "/kitchen", "Kitchen", "Kitchen", "Orders to cook and serve", ChefHat, "Sell"),
    ...item(quotesOn, "/quotes", "Quotations", "Quotes", "Quotes that turn into bills", FileText, "Sell"),
    ...item(quotesOn, "/challans", "Delivery challans", "Challans", "Vehicle, driver, site delivery", Truck, "Sell"),
    ...item(returnsOn, "/returns", "Returns", "Returns", "Credit notes, refunds, exchange", RotateCcw, "Sell"),
    ...item(customersOn, "/customers", "Customers", "Customers", `Phone, ${loc().taxIdName}, visits and spend`, Users, "Customers"),
    ...item(khataOn, "/khata", "Khata (credit)", "Khata", "Who owes you, collect, remind", BookOpen, "Customers"),
    ...item(offersOn, "/offers", "Offers and loyalty", "Offers", "Packages, memberships, points", Gift, "Customers"),
    ...item(remindersOn, "/reminders", "Client alerts", "Alerts", "Booking reminders, birthdays, rebook", BellRing, "Customers"),
    ...item(stockOn, "/stock", "Stock", "Stock", "Counts, low-stock alerts, adjust", Package, "Stock"),
    ...item(stockOn && can("stock"), "/purchases", "Purchases", "Purchases", "Supplier bills, dues, payments", Truck, "Stock"),
    ...item(true, "/menu", terms.catalog, terms.catalog, `${terms.items}, prices, ${loc().taxName}, photos`, UtensilsCrossed, "Stock"),
    ...item(can("shift"), "/shift", "Cash shift", "Shift", "Open, cash in/out, close and count", Wallet, "Money"),
    ...item(reportsOn, "/reports", "Reports", "Reports", "Sales, payments, top items, CSV", BarChart3, "Money"),
    ...item(vatOn, "/vat", "VAT return", "VAT", "Form 201 figures, due dates", Landmark, "Money"),
    ...item(commissionOn, "/commission", "Commission", "Commission", "Monthly sales per stylist", Percent, "Money"),
    ...item(roomSetupOn, "/rooms/channels", "Online bookings", "Online", "Booking.com, Agoda and more", Globe, "Setup"),
    ...item(roomSetupOn, "/rooms/setup", "Rooms and prices", "Rooms", "Room types, numbers, prices by date", BedSingle, "Setup"),
    ...item(isOwner, "/staff", "Staff", "Staff", "Logins, jobs and permissions", UserCog, "Setup"),
    ...item(true, "/settings", "Settings", "Settings", "Features, printing, tax, colours", SettingsIcon, "Setup"),
    ...item(isOwner, "/plan", "Plan and billing", "Plan", "Pay for Malabar Code, invoices", CreditCard, "Setup"),
    ...item(true, "/help", "Help and support", "Help", "Ask for help, see replies from support", LifeBuoy, "Setup", supportUnread || undefined),
  ];

  // Phones: Home, then the pages used most in this kind of business, then More.
  const has = (h: string) => items.some((i) => i.href === h);
  const order = roomsOn
    ? ["/home", "/rooms", "/rooms/find", "/rooms/calendar", "/pos"]
    : ["/home", "/pos", "/tables", "/calendar", "/held", "/kitchen", "/khata", "/stock", "/customers"];
  const phoneTabs = order.filter(has).slice(0, 5);
  // Laptops: these show as pills in the top bar; everything is also in More.
  const primary = [...order, "/held", "/kitchen", "/reports"].filter((h, i, all) => has(h) && all.indexOf(h) === i).slice(0, 7);

  const allowed = (pathname: string) => {
    const first = "/" + (pathname.split("/")[1] ?? "");
    return first === "/more" || items.some((i) => i.href === first || (first === "/rooms" && i.href.startsWith("/rooms")));
  };

  const firstPage = items.find((i) => i.href !== "/home")?.href ?? "/more";
  return { items, phoneTabs, primary, allowed, firstPage: homeOn ? "/home" : firstPage };
}

/** True when this nav entry is the page being shown. */
export function isActive(href: string, pathname: string) {
  if (href === "/rooms") return pathname === "/rooms" || pathname.startsWith("/rooms/stay");
  return pathname === href || pathname.startsWith(href + "/");
}

type ItemFn = (on: boolean, href: string, label: string, short: string, help: string, icon: LucideIcon, group: NavGroup, badge?: number) => NavItem[];

/** Clinic / hospital menu. What shows depends on the person's rights and the clinic's add-ons. */
function clinicNav({ settings, can, isOwner, reportsOn, customersOn, item, supportUnread = 0 }: { settings: Settings; can: (p: Perm) => boolean; isOwner: boolean; reportsOn: boolean; customersOn: boolean; item: ItemFn; supportUnread?: number }) {
  const addons = clinicOf(settings).addons;
  const desk = can("billing") || can("settle");
  const doctor = can("prescribe");
  const items: NavItem[] = [
    ...item(desk || can("clinical"), "/clinic/queue", "Today's queue", "Queue", "Tokens for every doctor, call next, walk-ins", ListOrdered, "Sell"),
    ...item(doctor, "/clinic/doctor", "My patients", "My queue", "Your own queue, next patient, allergies", Smartphone, "Sell"),
    ...item(can("billing"), "/clinic/appointments", "Appointments", "Calendar", "Calendar per doctor, online bookings, recalls", CalendarDays, "Sell"),
    ...item(doctor, "/clinic/consult", "Consultation", "Consult", "Complaint, diagnosis, chart, prescription", Stethoscope, "Sell"),
    ...item(desk, "/clinic/billing", "Billing", "Billing", "Bills, payments, insurance", ReceiptText, "Sell"),
    ...item(customersOn && (desk || can("clinical")), "/clinic/patients", "Patients", "Patients", "Records, visits, files, balances", Users, "Customers"),
    ...item(Boolean(addons.lab) && (can("lab") || doctor), "/clinic/lab", "Lab orders", "Lab", "Crowns, dentures, tests: sent, due, received", FlaskConical, "Stock"),
    ...item(Boolean(addons.pharmacy) && (can("pharmacy") || can("stock")), "/clinic/pharmacy", "Pharmacy", "Pharmacy", "Dispense from Rx, stock, batch and expiry", Pill, "Stock"),
    ...item(can("menu"), "/menu", "Services & fees", "Services", "Consultation, procedures, packages, medicines", NotebookPen, "Stock"),
    ...item(can("shift"), "/shift", "Cash shift", "Shift", "Open, cash in/out, close and count", Wallet, "Money"),
    ...item(reportsOn, "/clinic/reports", "Reports", "Reports", "Revenue by doctor, doctor share, dues", BarChart3, "Money"),
    ...item(isOwner, "/clinic/setup", "Getting started", "Start", "Six steps to open the front desk", ClipboardCheck, "Setup"),
    ...item(can("settings"), "/clinic/doctors", "Doctors", "Doctors", "Logins, timings, fees, share", UserCog, "Setup"),
    ...item(isOwner, "/staff", "Staff", "Staff", "Logins, jobs and permissions", Users, "Setup"),
    ...item(true, "/settings", "Settings", "Settings", "Clinic details, printing, tax, colours", SettingsIcon, "Setup"),
    ...item(isOwner, "/plan", "Plan and billing", "Plan", "Pay for Malabar Code, invoices", CreditCard, "Setup"),
    ...item(true, "/help", "Help and support", "Help", "Ask for help, see replies from support", LifeBuoy, "Setup", supportUnread || undefined),
  ];
  const has = (h: string) => items.some((i) => i.href === h);
  const order = doctor && !desk
    ? ["/clinic/doctor", "/clinic/consult", "/clinic/patients", "/clinic/appointments"]
    : ["/clinic/queue", "/clinic/appointments", "/clinic/patients", "/clinic/billing", "/clinic/doctor", "/clinic/consult"];
  const phoneTabs = order.filter(has).slice(0, 4);
  const primary = [...order, "/clinic/reports"].filter((h, i, all) => has(h) && all.indexOf(h) === i).slice(0, 7);
  const allowed = (pathname: string) =>
    pathname === "/more" || pathname.startsWith("/more/") || items.some((i) => pathname === i.href || pathname.startsWith(i.href + "/"));
  const firstPage = items[0]?.href ?? "/more";
  return { items, phoneTabs, primary, allowed, firstPage };
}

/** QR table ordering is on when the Control Center allows it and the owner picked a mode. */
export function qrOrderingOn(restaurant: Restaurant, settings: Settings) {
  const allowed = (restaurant.allowed_modules as unknown as Record<string, boolean> | undefined)?.qr_order === true;
  return allowed && restaurant.business_type === "restaurant" && (settings.qr?.mode ?? "off") !== "off";
}
