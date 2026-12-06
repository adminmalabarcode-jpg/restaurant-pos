import type { LucideIcon } from "lucide-react";
import {
  BarChart3, BedDouble, House, BellRing, BookOpen, CalendarDays, CalendarRange, Globe, BedSingle, SearchCheck, ChefHat, ClipboardList, FileText, Gift, Landmark, LayoutGrid, Package,
  Percent, ReceiptText, RotateCcw, Settings as SettingsIcon, Truck, UserCog, Users, UtensilsCrossed, Wallet,
} from "lucide-react";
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
};

/** Every page this person can use, in menu order, with the rules for who sees what. */
export function navFor({ restaurant, settings, can, isOwner, openBills = 0 }: Input) {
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
  const roomsOn = Boolean(mods.rooms) && allowedMod("rooms") && (can("billing") || can("settle"));
  const roomSetupOn = Boolean(mods.rooms) && allowedMod("rooms") && can("settings");

  const g = (group: NavGroup) => toneByKey(NAV_GROUPS.find((x) => x.key === group)!.tone);
  const item = (on: boolean, href: string, label: string, short: string, help: string, icon: LucideIcon, group: NavGroup, badge?: number): NavItem[] =>
    on ? [{ href, label, short, help, icon, group, tone: g(group), badge }] : [];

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
  ];

  // Phones: Home, then the pages used most in this kind of business, then More.
  const has = (h: string) => items.some((i) => i.href === h);
  const order = roomsOn
    ? ["/home", "/rooms", "/rooms/find", "/rooms/calendar", "/pos"]
    : ["/home", "/pos", "/tables", "/calendar", "/held", "/kitchen", "/khata", "/stock", "/customers"];
  const phoneTabs = order.filter(has).slice(0, 4);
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
