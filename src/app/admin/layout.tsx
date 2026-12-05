"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Building2, LayoutDashboard, LogOut, Settings2, ShieldCheck } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { normalizeBiz, type Biz } from "@/lib/admin";
import { AdminContext } from "@/components/admin/AdminContext";
import { useNotify } from "@/components/Notify";
import { toneByKey } from "@/lib/palette";

const NAV = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true, tone: "grape" },
  { href: "/admin/businesses", label: "Businesses", icon: Building2, exact: false, tone: "coral" },
  { href: "/admin/settings", label: "Settings", icon: Settings2, exact: false, tone: "sky" },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/admin/login") return <>{children}</>;
  return <AdminShell>{children}</AdminShell>;
}

function AdminShell({ children }: { children: React.ReactNode }) {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const pathname = usePathname();
  const { toast } = useNotify();
  const [email, setEmail] = useState("");
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [businesses, setBusinesses] = useState<Biz[]>([]);

  const reload = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_list_businesses");
    if (error) toast(errorText(error), "error");
    else setBusinesses(((data ?? []) as Biz[]).map(normalizeBiz));
    setLoading(false);
  }, [supabase, toast]);

  useEffect(() => {
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return router.replace("/admin/login");
      const { data: ok } = await supabase.rpc("is_platform_admin");
      if (!ok) return router.replace("/admin/login?denied=1");
      setEmail(auth.user.email ?? "");
      setReady(true);
      reload();
    })();
  }, [supabase, router, reload]);

  const ctx = useMemo(() => ({ email, businesses, loading, reload }), [email, businesses, loading, reload]);

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/admin/login");
  }

  if (!ready) {
    return (
      <div className="min-h-screen grid place-items-center bg-sand">
        <div className="flex items-center gap-3 text-slate-500">
          <span className="size-5 rounded-full border-2 border-[#6532B8] border-t-transparent animate-spin" aria-hidden />
          Opening Control Center…
        </div>
      </div>
    );
  }

  const isActive = (href: string, exact: boolean) => (exact ? pathname === href : pathname.startsWith(href));

  return (
    <AdminContext.Provider value={ctx}>
      <div className="min-h-screen bg-sand text-slate-900 md:flex">
        {/* Tablet/laptop side bar */}
        <aside className="hidden md:flex md:w-[92px] lg:w-64 shrink-0 flex-col bg-white border-r border-line md:sticky md:top-0 md:h-screen">
          <div className="flex items-center gap-3 px-4 lg:px-5 h-20 justify-center lg:justify-start">
            <span className="size-11 rounded-2xl bg-gradient-to-br from-[#8C5CF0] to-[#3B86F0] grid place-items-center text-white shadow-[0_10px_22px_-10px_#6532B8] shrink-0">
              <ShieldCheck size={22} aria-hidden />
            </span>
            <div className="leading-tight hidden lg:block">
              <div className="font-display font-extrabold">Control Center</div>
              <div className="text-xs text-muted">Super admin</div>
            </div>
          </div>
          <nav aria-label="Control Center" className="flex-1 p-3 flex flex-col gap-1">
            {NAV.map(({ href, label, icon: Icon, exact, tone }) => {
              const on = isActive(href, exact);
              const t = toneByKey(tone);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-label={label}
                  aria-current={on ? "page" : undefined}
                  className={`flex flex-col lg:flex-row items-center gap-1 lg:gap-3 px-2 py-2 lg:py-0 lg:min-h-11 rounded-2xl lg:rounded-xl text-[11px] lg:text-sm font-semibold transition-colors ${on ? "" : "text-slate-600 hover:bg-sand"}`}
                  style={on ? { background: t.soft, color: t.fg } : undefined}
                >
                  <span className="size-9 lg:size-8 rounded-xl lg:rounded-lg grid place-items-center" style={{ background: on ? "#fff" : t.soft, color: t.fg }}>
                    <Icon size={18} aria-hidden />
                  </span>
                  <span className="lg:flex-1">{label}</span>
                  {href === "/admin/businesses" && businesses.length > 0 && (
                    <span className="hidden lg:inline text-xs rounded-full bg-white px-2 py-0.5 font-bold shadow-sm">{businesses.length}</span>
                  )}
                </Link>
              );
            })}
          </nav>
          <div className="p-3 border-t border-line">
            <div className="flex flex-col lg:flex-row items-center gap-2 lg:gap-3 px-1 py-1">
              <span className="size-9 rounded-full bg-[#EFE6FF] text-[#6532B8] font-bold grid place-items-center uppercase shrink-0">
                {email.slice(0, 1)}
              </span>
              <span className="hidden lg:block flex-1 min-w-0 text-xs text-muted truncate">{email}</span>
              <button onClick={signOut} aria-label="Sign out" className="size-9 grid place-items-center rounded-xl text-muted hover:bg-sand">
                <LogOut size={17} />
              </button>
            </div>
          </div>
        </aside>

        {/* Phone top bar */}
        <header className="md:hidden sticky top-0 z-30 bg-white/90 backdrop-blur px-4 pt-[env(safe-area-inset-top)] shadow-[0_1px_0_var(--color-line)]">
          <div className="h-14 flex items-center gap-3">
            <span className="size-9 rounded-xl bg-gradient-to-br from-[#8C5CF0] to-[#3B86F0] grid place-items-center text-white">
              <ShieldCheck size={18} aria-hidden />
            </span>
            <span className="font-display font-extrabold flex-1">Control Center</span>
            <button onClick={signOut} aria-label="Sign out" className="size-10 grid place-items-center rounded-xl text-muted hover:bg-sand">
              <LogOut size={18} />
            </button>
          </div>
        </header>

        <main className="flex-1 min-w-0 pb-[calc(96px+env(safe-area-inset-bottom))] md:pb-0">{children}</main>

        {/* Phone floating tab bar */}
        <nav
          aria-label="Control Center"
          className="md:hidden fixed z-30 inset-x-3 bottom-[calc(10px+env(safe-area-inset-bottom))] grid grid-cols-3 gap-1 p-1.5 rounded-[26px] bg-white shadow-[var(--shadow-float)]"
        >
          {NAV.map(({ href, label, icon: Icon, exact, tone }) => {
            const on = isActive(href, exact);
            const t = toneByKey(tone);
            return (
              <Link key={href} href={href} aria-current={on ? "page" : undefined}
                className={`min-h-[58px] flex flex-col items-center justify-center gap-1 rounded-[20px] text-[11px] font-semibold ${on ? "font-bold" : "text-muted"}`}
                style={on ? { background: t.soft, color: t.fg } : undefined}>
                <Icon size={21} aria-hidden />
                {label}
              </Link>
            );
          })}
        </nav>
      </div>
    </AdminContext.Provider>
  );
}
