"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { ChangePasswordButton } from "@/components/auth/PasswordTools";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useStaff } from "@/lib/staff-context";
import { NAV_GROUPS, navFor } from "@/lib/nav";

/** Everything in the app, grouped, as friendly coloured tiles (phones reach most pages from here). */
export default function MorePage() {
  const { restaurant, settings, can, isOwner, title, email } = useStaff();
  const { items } = navFor({ restaurant, settings, can, isOwner });

  return (
    <div className="p-4 md:p-6 lg:p-8 flex flex-col gap-5 max-w-4xl">
      <header className="flex items-center gap-3">
        <span className="size-12 rounded-2xl bg-brand text-white font-display font-extrabold grid place-items-center text-lg">
          {restaurant.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold truncate">{restaurant.name}</h1>
          <p className="text-sm text-muted truncate">{title} · {email}</p>
        </div>
      </header>

      {NAV_GROUPS.map((g) => {
        const list = items.filter((i) => i.group === g.key);
        if (!list.length) return null;
        return (
          <section key={g.key} aria-labelledby={`grp-${g.key}`} className="flex flex-col gap-2">
            <h2 id={`grp-${g.key}`} className="px-1 text-xs font-bold uppercase tracking-wider text-muted">{g.key}</h2>
            <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {list.map(({ href, label, help, icon: Icon, tone, badge }) => (
                <li key={href}>
                  <Link href={href} className="h-full min-h-[104px] bg-white rounded-[20px] p-3.5 flex flex-col gap-2 shadow-[var(--shadow-card)] hover:-translate-y-0.5 transition-transform">
                    <span className="flex items-center justify-between">
                      <span className="size-10 rounded-xl grid place-items-center" style={{ background: tone.soft, color: tone.fg }}>
                        <Icon size={20} aria-hidden />
                      </span>
                      {badge ? <span className="min-w-6 h-6 px-1.5 rounded-full bg-brand text-white text-xs font-bold grid place-items-center">{badge}</span> : <ChevronRight size={16} className="text-muted" aria-hidden />}
                    </span>
                    <span className="font-bold leading-tight">{label}</span>
                    <span className="text-xs text-muted leading-snug line-clamp-2">{help}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <section aria-labelledby="grp-screen" className="flex flex-col gap-2">
        <h2 id="grp-screen" className="px-1 text-xs font-bold uppercase tracking-wider text-muted">Screen</h2>
        <ThemeToggle />
      </section>

      <ChangePasswordButton className="min-h-12 rounded-2xl bg-white shadow-[var(--shadow-card)] font-semibold flex items-center justify-center gap-2" />
    </div>
  );
}
