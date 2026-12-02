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

const NAV = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/businesses", label: "Businesses", icon: Building2, exact: false },
  { href: "/admin/settings", label: "Settings", icon: Settings2, exact: false },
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
      <div className="min-h-screen grid place-items-center bg-slate-50">
        <div className="flex items-center gap-3 text-slate-500">
          <span className="size-5 rounded-full border-2 border-indigo-600 border-t-transparent animate-spin" aria-hidden />
          Opening Control Center…
        </div>
      </div>
    );
  }

  const isActive = (href: string, exact: boolean) => (exact ? pathname === href : pathname.startsWith(href));

  return (
    <AdminContext.Provider value={ctx}>
      <div className="min-h-screen bg-slate-50 text-slate-900 md:flex">
        {/* Desktop side bar */}
        <aside className="hidden md:flex md:w-64 shrink-0 flex-col bg-slate-950 text-slate-300 md:sticky md:top-0 md:h-screen">
          <div className="flex items-center gap-3 px-5 h-16 border-b border-white/10">
            <span className="size-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 grid place-items-center text-white shadow-lg shadow-indigo-900/40">
              <ShieldCheck size={20} aria-hidden />
            </span>
            <div className="leading-tight">
              <div className="font-display font-bold text-white">Control Center</div>
              <div className="text-xs text-slate-400">Super admin</div>
            </div>
          </div>
          <nav aria-label="Control Center" className="flex-1 p-3 flex flex-col gap-1">
            {NAV.map(({ href, label, icon: Icon, exact }) => {
              const on = isActive(href, exact);
              return (
                <Link
                  key={href}
                  href={href}
                  className={`flex items-center gap-3 px-3 min-h-11 rounded-xl text-sm font-medium transition-colors ${
                    on ? "bg-white/10 text-white" : "hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <Icon size={18} className={on ? "text-indigo-400" : ""} aria-hidden />
                  <span className="flex-1">{label}</span>
                  {href === "/admin/businesses" && businesses.length > 0 && (
                    <span className="text-xs rounded-full bg-white/10 px-2 py-0.5">{businesses.length}</span>
                  )}
                </Link>
              );
            })}
          </nav>
          <div className="p-3 border-t border-white/10">
            <div className="flex items-center gap-3 px-2 py-2">
              <span className="size-9 rounded-full bg-indigo-500/20 text-indigo-300 font-semibold grid place-items-center uppercase">
                {email.slice(0, 1)}
              </span>
              <span className="flex-1 min-w-0 text-xs truncate">{email}</span>
              <button onClick={signOut} aria-label="Sign out" className="size-9 grid place-items-center rounded-lg hover:bg-white/10">
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </aside>

        {/* Phone top bar */}
        <header className="md:hidden sticky top-0 z-30 bg-slate-950 text-white px-4 pt-[env(safe-area-inset-top)]">
          <div className="h-14 flex items-center gap-3">
            <span className="size-8 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 grid place-items-center">
              <ShieldCheck size={18} aria-hidden />
            </span>
            <span className="font-display font-bold flex-1">Control Center</span>
            <button onClick={signOut} aria-label="Sign out" className="size-10 grid place-items-center rounded-lg hover:bg-white/10">
              <LogOut size={18} />
            </button>
          </div>
        </header>

        <main className="flex-1 min-w-0 pb-[calc(72px+env(safe-area-inset-bottom))] md:pb-0">{children}</main>

        {/* Phone bottom tabs */}
        <nav
          aria-label="Control Center"
          className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 grid grid-cols-3 pb-[env(safe-area-inset-bottom)]"
        >
          {NAV.map(({ href, label, icon: Icon, exact }) => {
            const on = isActive(href, exact);
            return (
              <Link key={href} href={href} className={`min-h-16 flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${on ? "text-indigo-600" : "text-slate-500"}`}>
                <span className={`px-4 py-1 rounded-full ${on ? "bg-indigo-50" : ""}`}>
                  <Icon size={20} aria-hidden />
                </span>
                {label}
              </Link>
            );
          })}
        </nav>
      </div>
    </AdminContext.Provider>
  );
}
