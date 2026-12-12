"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, LogOut } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { BusinessMark, PhoneTools } from "@/components/shell/Shell";
import { ChangePasswordButton } from "@/components/auth/PasswordTools";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useStaff } from "@/lib/staff-context";
import { NAV_GROUPS, navFor } from "@/lib/nav";

/** Everything in the app, grouped, as friendly coloured tiles (phones reach most pages from here). */
export default function MorePage() {
  const { restaurant, settings, can, isOwner, title, email, supportUnread } = useStaff();
  const { items } = navFor({ restaurant, settings, can, isOwner, supportUnread });
  const router = useRouter();
  async function signOut() {
    await supabaseBrowser().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="px-4 md:px-6 pt-4 md:pt-2 pb-8 flex flex-col gap-5 max-w-4xl w-full mx-auto">
      <header className="flex items-center gap-3">
        <BusinessMark size={48} />
        <div className="min-w-0 flex-1">
          <h1 className="font-display truncate">{restaurant.name}</h1>
          <p className="text-sm text-muted truncate">{title} · {email}</p>
        </div>
        <div className="md:hidden"><PhoneTools nav={items} /></div>
      </header>

      {NAV_GROUPS.map((g) => {
        const list = items.filter((i) => i.group === g.key);
        if (!list.length) return null;
        return (
          <section key={g.key} aria-labelledby={`grp-${g.key}`} className="flex flex-col gap-2">
            <h2 id={`grp-${g.key}`} className="px-1 text-xs font-bold uppercase tracking-wider text-muted">{g.key}</h2>
            <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {list.map(({ href, label, help, icon: Icon, badge }) => (
                <li key={href}>
                  <Link href={href} className="h-full min-h-[112px] bg-white rounded-[24px] p-4 flex flex-col gap-2 hover:shadow-[var(--shadow-float)] transition-shadow">
                    <span className="flex items-center justify-between">
                      <span className="size-10 rounded-full grid place-items-center bg-sand text-ink-2">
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

      <div className="grid sm:grid-cols-2 gap-2">
        <ChangePasswordButton className="min-h-12 rounded-full bg-white font-bold flex items-center justify-center gap-2" />
        <button onClick={signOut} className="min-h-12 rounded-full bg-white font-bold flex items-center justify-center gap-2 text-nonveg"><LogOut size={18} aria-hidden /> Sign out</button>
      </div>
    </div>
  );
}
