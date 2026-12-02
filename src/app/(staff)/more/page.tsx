"use client";

import Link from "next/link";
import { BarChart3, ChevronRight, Settings, UtensilsCrossed, Wallet } from "lucide-react";
import { canManage, useStaff } from "@/lib/staff-context";

export default function MorePage() {
  const { restaurant, role } = useStaff();
  const links = [
    { href: "/shift", label: "Cash shift", help: "Open, cash in/out, close and count", icon: Wallet },
    ...(canManage(role) ? [{ href: "/reports", label: "Day-end report", help: "Sales, payments, top items, CSV", icon: BarChart3 }] : []),
    { href: "/menu", label: "Menu", help: "Dishes, photos, sold out", icon: UtensilsCrossed },
    { href: "/settings", label: "Settings", help: "Printing, GST, tables, sign out", icon: Settings },
  ];
  return (
    <div className="p-4 flex flex-col gap-3 max-w-xl">
      <h1 className="font-display text-2xl font-bold">{restaurant.name}</h1>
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
    </div>
  );
}
