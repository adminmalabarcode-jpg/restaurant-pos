"use client";

import Link from "next/link";
import { loc } from "@/lib/locale";
import { ChangePasswordButton } from "@/components/auth/PasswordTools";
import { BarChart3, BellRing, Landmark, BookOpen, CalendarDays, Percent, Gift, ChevronRight, FileText, RotateCcw, Package, Settings, Truck, UserCog, Users, UtensilsCrossed, Wallet } from "lucide-react";
import { termsOf } from "@/lib/business";
import { useStaff } from "@/lib/staff-context";

export default function MorePage() {
  const { restaurant, can, isOwner, settings, title, email } = useStaff();
  const terms = termsOf(restaurant.business_type);
  const m = settings.modules;
  const links = [
    ...(can("shift") ? [{ href: "/shift", label: "Cash shift", help: "Open, cash in/out, close and count", icon: Wallet }] : []),
    ...(can("reports") && restaurant.allowed_modules?.reports !== false ? [{ href: "/reports", label: "Day-end report", help: "Sales, payments, top items, CSV", icon: BarChart3 }] : []),
    ...(restaurant.allowed_modules?.customers !== false ? [{ href: "/customers", label: "Customers", help: `Phone, ${loc().taxIdName}, visits and spend`, icon: Users }] : []),
    ...(m.appointments && restaurant.allowed_modules?.appointments !== false && can("billing")
      ? [{ href: "/calendar", label: "Appointments", help: "Calendar, walk-ins, online bookings", icon: CalendarDays }]
      : []),
    ...(restaurant.country === "AE" && can("reports") && restaurant.allowed_modules?.reports !== false
      ? [{ href: "/vat", label: "VAT return", help: "Form 201 figures, due dates, accountant file", icon: Landmark }]
      : []),
    ...(restaurant.allowed_modules?.customers !== false && (m.appointments || m.loyalty) && (can("billing") || can("customers"))
      ? [{ href: "/reminders", label: "Client alerts", help: "Booking reminders, birthdays, rebook on WhatsApp", icon: BellRing }]
      : []),
    ...(m.appointments && restaurant.allowed_modules?.appointments !== false && can("reports") && restaurant.allowed_modules?.reports !== false
      ? [{ href: "/commission", label: "Stylist commission", help: "Monthly sales and commission per stylist", icon: Percent }]
      : []),
    ...(m.loyalty && restaurant.allowed_modules?.loyalty !== false && restaurant.allowed_modules?.customers !== false && (can("menu") || can("customers"))
      ? [{ href: "/offers", label: "Offers and loyalty", help: "Packages, memberships, points", icon: Gift }]
      : []),
    ...(m.quotes && restaurant.allowed_modules?.quotes !== false && can("billing")
      ? [
          { href: "/quotes", label: "Quotations", help: "Quotes that turn into bills", icon: FileText },
          { href: "/challans", label: "Delivery challans", help: "Vehicle, driver, site delivery", icon: Truck },
        ]
      : []),
    ...(m.returns && restaurant.allowed_modules?.returns !== false && (can("cancel_bill") || can("settle"))
      ? [{ href: "/returns", label: "Returns", help: "Credit notes, refunds, exchange", icon: RotateCcw }]
      : []),
    ...(m.khata && restaurant.allowed_modules?.khata !== false && (can("settle") || can("customers"))
      ? [{ href: "/khata", label: "Khata (credit)", help: "Who owes you, collect, remind", icon: BookOpen }]
      : []),
    ...(m.stock && restaurant.allowed_modules?.stock !== false && (can("stock") || can("menu"))
      ? [{ href: "/stock", label: "Stock", help: "Counts, low-stock alerts, adjust", icon: Package }]
      : []),
    ...(m.stock && restaurant.allowed_modules?.stock !== false && can("stock")
      ? [{ href: "/purchases", label: "Purchases and suppliers", help: "Supplier bills, dues, payments", icon: Truck }]
      : []),
    { href: "/menu", label: terms.catalog, help: `${terms.items}, prices, GST, photos`, icon: UtensilsCrossed },
    ...(isOwner ? [{ href: "/staff", label: "Staff", help: "Logins, jobs and what each person can do", icon: UserCog }] : []),
    { href: "/settings", label: "Settings", help: "Features, printing, GST, sign out", icon: Settings },
  ];
  return (
    <div className="p-4 flex flex-col gap-3 max-w-xl">
      <div>
        <h1 className="font-display text-2xl font-bold">{restaurant.name}</h1>
        <p className="text-sm text-muted">{email} · {title}</p>
      </div>
      <ul className="bg-white border border-line rounded-2xl divide-y divide-line">
        {links.map(({ href, label, help, icon: Icon }) => (
          <li key={href}>
            <Link href={href} className="flex items-center gap-3 p-4 min-h-16">
              <Icon size={22} className="text-brand" aria-hidden />
              <span className="flex-1">
                <span className="block font-semibold">{label}</span>
                <span className="block text-sm text-muted">{help}</span>
              </span>
              <ChevronRight size={18} className="text-muted" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      <ChangePasswordButton className="min-h-12 rounded-2xl bg-white border border-line font-semibold flex items-center justify-center gap-2" />
    </div>
  );
}
