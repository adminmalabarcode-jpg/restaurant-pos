"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, ChevronRight, Rocket, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { termsOf } from "@/lib/business";

type Step = { key: string; label: string; hint: string; href: string; done: boolean };

/** First-week checklist on Home for the owner. Each step ticks itself from the business's own data. Clinics have /clinic/setup instead. */
export function GettingStarted() {
  const supabase = supabaseBrowser();
  const { restaurant, settings, isOwner } = useStaff();
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [hidden, setHidden] = useState(true);
  const key = `mc:getting-started:${restaurant.id}`;

  useEffect(() => {
    try {
      setHidden(window.localStorage.getItem(key) === "hidden");
    } catch {
      setHidden(false);
    }
  }, [key]);

  useEffect(() => {
    if (!isOwner || restaurant.business_type === "clinic") return;
    const rid = restaurant.id;
    const lodge = restaurant.business_type === "lodge" || settings.modules.rooms;
    const head = { count: "exact" as const, head: true };
    Promise.all([
      supabase.from("menu_items").select("id", head).eq("restaurant_id", rid),
      supabase.from("staff_members").select("user_id", head).eq("restaurant_id", rid),
      supabase.from("orders").select("id", head).eq("restaurant_id", rid),
      lodge ? supabase.from("rooms").select("id", head).eq("restaurant_id", rid) : Promise.resolve({ count: 0 }),
    ]).then(([items, staff, orders, rooms]) => {
      const t = termsOf(restaurant.business_type);
      const list: Step[] = [
        { key: "details", label: "Business details", hint: "Address and phone print on every bill", href: "/settings", done: Boolean(restaurant.address && restaurant.phone) },
        { key: "logo", label: "Logo and colours", hint: "Your logo on bills and screens", href: "/settings", done: Boolean(restaurant.logo_url) },
        ...(lodge ? [{ key: "rooms", label: "Rooms and prices", hint: "Room types and room numbers", href: "/rooms/setup", done: (rooms.count ?? 0) > 0 }] : []),
        { key: "items", label: `Add your ${t.items.toLowerCase()}`, hint: "With prices and tax", href: "/menu", done: (items.count ?? 0) >= 3 },
        { key: "staff", label: "Add your staff", hint: "Each person gets their own login", href: "/staff", done: (staff.count ?? 0) >= 2 },
        { key: "bill", label: "Make a test bill", hint: "Print it to check the printer", href: "/pos", done: (orders.count ?? 0) > 0 },
      ];
      setSteps(list);
    });
  }, [supabase, restaurant, settings.modules.rooms, isOwner]);

  if (!isOwner || hidden || !steps) return null;
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;

  function hide() {
    try {
      window.localStorage.setItem(key, "hidden");
    } catch {
      /* private mode */
    }
    setHidden(true);
  }

  return (
    <section aria-labelledby="gs-h" className="bg-white rounded-[24px] p-5 flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <span className="size-10 rounded-2xl bg-brand-soft text-brand grid place-items-center shrink-0">
          <Rocket size={18} aria-hidden />
        </span>
        <div className="flex-1 min-w-0">
          <h2 id="gs-h" className="font-bold text-lg">Getting started</h2>
          <p className="text-sm text-muted">
            {done} of {steps.length} done. Finish these and you are ready to bill.
          </p>
        </div>
        <button onClick={hide} aria-label="Hide getting started" className="size-9 grid place-items-center rounded-full hover:bg-sand text-muted">
          <X size={16} />
        </button>
      </div>
      <div className="h-2 rounded-full bg-track overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} aria-label="Steps done">
        <div className="h-full bg-brand rounded-full transition-all" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.key}>
            <Link href={s.href} className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 ${s.done ? "bg-sand/50" : "bg-sand hover:bg-track"}`}>
              <span className={`size-7 rounded-full grid place-items-center text-xs font-extrabold shrink-0 ${s.done ? "bg-ok text-white" : "bg-white text-ink"}`}>
                {s.done ? <Check size={14} aria-label="Done" /> : i + 1}
              </span>
              <span className="flex-1 min-w-0">
                <span className={`block text-sm font-bold ${s.done ? "line-through text-muted" : ""}`}>{s.label}</span>
                <span className="block text-xs text-muted truncate">{s.hint}</span>
              </span>
              {!s.done && <ChevronRight size={16} className="text-muted" aria-hidden />}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
