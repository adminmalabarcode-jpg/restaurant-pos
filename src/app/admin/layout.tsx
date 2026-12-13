"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { ADMIN_ROLE_LABEL, adminMay, normalizeBiz, type AdminAction, type AdminRole, type Biz } from "@/lib/admin";
import { AdminContext } from "@/components/admin/AdminContext";
import { useNotify } from "@/components/Notify";
import { ForcePasswordChange } from "@/components/auth/ForcePasswordChange";

const NAV = [
  { href: "/admin", label: "Overview", exact: true },
  { href: "/admin/businesses", label: "Businesses", exact: false },
  { href: "/admin/support", label: "Support", exact: false },
  { href: "/admin/billing", label: "Billing", exact: false },
  { href: "/admin/leads", label: "Leads", exact: false },
  { href: "/admin/roles", label: "Roles and rights", exact: false },
  { href: "/admin/features", label: "Features", exact: false },
  { href: "/admin/team", label: "Admin team", exact: false },
  { href: "/admin/settings", label: "Settings", exact: false },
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
  const [role, setRole] = useState<AdminRole | null>(null);
  const [mustChange, setMustChange] = useState(false);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [businesses, setBusinesses] = useState<Biz[]>([]);
  const [supportOpen, setSupportOpen] = useState(0);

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
      const [{ data: r }, { data: login }] = await Promise.all([supabase.rpc("platform_role"), supabase.rpc("my_login")]);
      if (!r) return router.replace("/admin/login?denied=1");
      setEmail(auth.user.email ?? "");
      setRole(r as AdminRole);
      setMustChange(Boolean((login as { must_change?: boolean } | null)?.must_change));
      setReady(true);
      reload();
    })();
  }, [supabase, router, reload]);

  // Requests waiting for a reply (Support badge). Sales admins do not handle support.
  const handlesSupport = role === "owner" || role === "support";
  useEffect(() => {
    if (!handlesSupport) return;
    const refresh = () =>
      supabase.rpc("admin_support_counts").then(({ data }) => setSupportOpen(Number((data as { open?: number } | null)?.open ?? 0)));
    refresh();
    const ch = supabase
      .channel("admin-support-badge")
      .on("postgres_changes", { event: "*", schema: "public", table: "support_tickets" }, refresh)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [supabase, handlesSupport]);

  // Pop-up and sound when a business writes, while the Control Center is open (if this browser allows it).
  useEffect(() => {
    if (!handlesSupport) return;
    const ch = supabase
      .channel("admin-support-alerts")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "support_messages" }, (payload: { new: Record<string, unknown> }) => {
        const m = payload.new as { ticket_id: number; from_support: boolean; internal: boolean; author_name: string; body: string };
        if (m.from_support || m.internal) return;
        try {
          const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.frequency.value = 880;
          g.gain.setValueAtTime(0.15, ctx.currentTime);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
          o.connect(g).connect(ctx.destination);
          o.start();
          o.stop(ctx.currentTime + 0.4);
        } catch {
          /* no sound */
        }
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          const n = new Notification(`Support #${m.ticket_id} · ${m.author_name || "A business"}`, { body: m.body || "Sent a photo", tag: `support-${m.ticket_id}` });
          n.onclick = () => {
            window.focus();
            router.push("/admin/support");
          };
        }
        toast(`New message on support #${m.ticket_id}`);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [supabase, handlesSupport, router, toast]);

  const may = useCallback((a: AdminAction) => adminMay(role, a), [role]);
  const ctx = useMemo(() => ({ email, businesses, loading, reload, role, may }), [email, businesses, loading, reload, role, may]);

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/admin/login");
  }

  if (!ready) {
    return (
      <div className="min-h-screen grid place-items-center bg-sand">
        <div className="flex items-center gap-3 text-muted">
          <span className="size-5 rounded-full border-2 border-[#f97316] border-t-transparent animate-spin" aria-hidden />
          Opening Control Center…
        </div>
      </div>
    );
  }

  if (mustChange) return <ForcePasswordChange onDone={() => setMustChange(false)} />;

  const isActive = (href: string, exact: boolean) => (exact ? pathname === href : pathname.startsWith(href));

  return (
    <AdminContext.Provider value={ctx}>
      <div className="min-h-screen bg-sand text-ink px-3 md:px-4 pt-3 pb-10">
        <header className="max-w-[1360px] mx-auto bg-[#161616] text-white rounded-[20px] min-h-16 px-3 md:pl-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-2 sticky top-3 z-30">
          <Link href="/admin" className="flex items-center gap-2.5 shrink-0">
            <span className="size-9 rounded-[11px] bg-[#f97316] text-[#161616] grid place-items-center font-extrabold text-sm">MC</span>
            <strong className="text-base">Control Center</strong>
          </Link>
          <nav aria-label="Control Center" className="order-3 md:order-none basis-full md:basis-auto md:flex-1 flex gap-1 overflow-x-auto md:justify-center -mx-1 px-1 pb-0.5">
            {NAV.filter((n) => n.href !== "/admin/support" || handlesSupport).map(({ href, label, exact }) => {
              const on = isActive(href, exact);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={on ? "page" : undefined}
                  className={`h-10 px-4 rounded-full flex items-center text-sm whitespace-nowrap ${on ? "bg-[#f97316] text-[#161616] font-bold" : "text-white font-semibold hover:bg-white/10"}`}
                >
                  {label}
                  {href === "/admin/support" && supportOpen > 0 && (
                    <span className={`ml-2 min-w-5 h-5 px-1.5 rounded-full text-[11px] font-extrabold grid place-items-center ${on ? "bg-[#161616] text-white" : "bg-[#f97316] text-[#161616]"}`}>{supportOpen}</span>
                  )}
                  {href === "/admin/businesses" && businesses.length > 0 && (
                    <span className={`ml-2 min-w-5 h-5 px-1.5 rounded-full text-[11px] font-extrabold grid place-items-center ${on ? "bg-[#161616] text-white" : "bg-white/15"}`}>{businesses.length}</span>
                  )}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto md:ml-0 flex items-center gap-2">
            {role && <span className="hidden sm:inline text-xs font-bold px-2.5 py-1 rounded-full bg-[#f97316]/20 text-[#fdba74]">{ADMIN_ROLE_LABEL[role]}</span>}
            <span title={email} className="size-10 rounded-full bg-[#2b2b2b] grid place-items-center font-bold uppercase">{email.slice(0, 1)}</span>
            <button onClick={signOut} aria-label="Sign out" className="size-10 grid place-items-center rounded-full bg-white/10 hover:bg-white/20">
              <LogOut size={17} />
            </button>
          </div>
        </header>
        <main className="max-w-[1360px] mx-auto pt-6">{children}</main>
      </div>
    </AdminContext.Provider>
  );
}
