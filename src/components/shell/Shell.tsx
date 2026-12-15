"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, LayoutGrid, LogOut, Plus, Search } from "lucide-react";
import { NAV_GROUPS, isActive, type NavItem } from "@/lib/nav";
import { useStaff } from "@/lib/staff-context";
import { ALERT_DOT, useAlerts } from "@/lib/useAlerts";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SearchDialog } from "@/components/shell/SearchDialog";

/** Closes a popover on outside click, Escape and navigation. */
function usePopover() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", click);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return { open, setOpen, box };
}

export function BusinessMark({ size = 36 }: { size?: number }) {
  const { restaurant } = useStaff();
  const initials = restaurant.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return restaurant.logo_url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={restaurant.logo_url} alt="" style={{ width: size, height: size }} className="rounded-[11px] object-cover bg-white shrink-0" />
  ) : (
    <span style={{ width: size, height: size }} className="rounded-[11px] bg-bright text-on-bright font-extrabold grid place-items-center shrink-0 text-sm">{initials}</span>
  );
}

const GROUP_LABEL: Record<string, string> = { Sell: "Today", Customers: "Clients", Stock: "Stock", Money: "Money", Setup: "Business" };

/** Laptop and tablet: a dark side menu with every page, grouped; search, alerts and account at the foot. */
export function SideBar({ nav, firstPage, onSignOut, groupLabels }: { nav: NavItem[]; firstPage: string; onSignOut: () => void; groupLabels?: Record<string, string> }) {
  const pathname = usePathname();
  const { restaurant, email, title } = useStaff();
  const bell = usePopover();
  const me = usePopover();
  const [search, setSearch] = useState(false);
  const { alerts } = useAlerts();

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearch(true);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const foot = "size-10 grid place-items-center rounded-xl hover:bg-sidebar-hover transition-colors";
  return (
    <aside className="no-print hidden md:flex sticky top-0 h-screen w-[248px] lg:w-[260px] shrink-0 flex-col bg-sidebar text-sidebar-fg">
      <Link href={firstPage} className="flex items-center gap-3 px-5 pt-6 pb-4">
        <BusinessMark size={42} />
        <span className="min-w-0">
          <span className="block font-bold text-[15px] truncate">{restaurant.name}</span>
          <span className="block text-xs text-[#a89e92] truncate">{title}</span>
        </span>
      </Link>
      <nav aria-label="Main" className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 pb-4 flex flex-col gap-5">
        {NAV_GROUPS.map((g) => {
          const list = nav.filter((n) => n.group === g.key);
          if (!list.length) return null;
          return (
            <div key={g.key} className="flex flex-col gap-0.5">
              <span className="px-3 pb-1.5 text-[11px] font-bold tracking-[.12em] uppercase text-[#8c8276]">{(groupLabels ?? GROUP_LABEL)[g.key] ?? g.key}</span>
              {list.map((n) => {
                const Icon = n.icon;
                const on = isActive(n.href, pathname);
                return (
                  <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined} title={n.help}
                    className={`flex items-center gap-3 h-[42px] px-3 rounded-[14px] text-sm transition-colors ${on ? "bg-bright/15 text-sidebar-accent font-bold" : "font-semibold hover:bg-sidebar-hover"}`}>
                    <Icon size={18} aria-hidden />
                    <span className="flex-1 truncate">{n.label}</span>
                    {n.badge ? <span className={`min-w-5 h-5 px-1.5 rounded-full text-[11px] font-extrabold grid place-items-center ${on ? "bg-bright text-on-bright" : "bg-bright text-on-bright"}`}>{n.badge}</span> : null}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>
      <div className="border-t border-white/10 px-3 py-3 flex items-center gap-1">
        <button onClick={() => setSearch(true)} aria-label="Search (Ctrl K)" title="Search · Ctrl K" className={foot}><Search size={18} aria-hidden /></button>
        <div ref={bell.box} className="relative">
          <button onClick={() => bell.setOpen(!bell.open)} aria-expanded={bell.open} aria-label={alerts.length ? `Alerts, ${alerts.length}` : "Alerts"} className={`${foot} relative`}>
            <Bell size={18} aria-hidden />
            {alerts.length > 0 && <span className="absolute top-2 right-2.5 size-2 rounded-full bg-bright mc-pulse" />}
          </button>
          {bell.open && (
            <div className="absolute left-0 bottom-12 w-[360px] bg-white text-ink rounded-[24px] shadow-[var(--shadow-float)] p-2 z-40">
              <div className="px-3 py-2 font-bold">Needs you</div>
              <AlertList onPick={() => bell.setOpen(false)} />
            </div>
          )}
        </div>
        <ThemeToggle compact className="!size-10 !rounded-xl hover:bg-sidebar-hover" />
        <div ref={me.box} className="relative ml-auto">
          <button onClick={() => me.setOpen(!me.open)} aria-expanded={me.open} aria-label={`Account: ${email}`}
            className="size-10 rounded-xl bg-bright text-on-bright font-extrabold uppercase grid place-items-center">{email.slice(0, 1)}</button>
          {me.open && (
            <div className="absolute right-0 bottom-12 w-72 bg-white text-ink rounded-[24px] shadow-[var(--shadow-float)] p-2 z-40">
              <div className="px-3 py-2">
                <div className="font-bold truncate">{email}</div>
                <div className="text-sm text-muted">{title} · {restaurant.name}</div>
              </div>
              <button onClick={onSignOut} className="w-full min-h-11 px-3 rounded-2xl flex items-center gap-3 text-sm font-bold hover:bg-sand"><LogOut size={18} aria-hidden /> Sign out</button>
            </div>
          )}
        </div>
      </div>
      {search && <SearchDialog nav={nav} onClose={() => setSearch(false)} />}
    </aside>
  );
}

/** The alerts as a tappable list (top bar bell and the Home page share it). */
export function AlertList({ onPick, dark = false }: { onPick?: () => void; dark?: boolean }) {
  const { alerts, loaded, markSeen } = useAlerts();
  const events = alerts.filter((a) => a.event).map((a) => a.key);
  if (!loaded) return <p className={`px-3 py-4 text-sm ${dark ? "text-white/70" : "text-muted"}`}>Checking…</p>;
  if (!alerts.length) return <p className={`px-3 py-4 text-sm ${dark ? "text-white/70" : "text-muted"}`}>All clear. Nothing waiting for you.</p>;
  return (
    <ul className="flex flex-col">
      {events.length > 1 && (
        <li className="flex justify-end px-2 pb-1">
          <button onClick={() => markSeen(events)} className={`text-xs font-bold underline ${dark ? "text-white/80" : "text-muted"}`}>Mark all new as read</button>
        </li>
      )}
      {alerts.map((a) => (
        <li key={a.key}>
          <Link href={a.href} onClick={() => { if (a.event) markSeen([a.key]); onPick?.(); }}
            className={`grid grid-cols-[10px_minmax(0,1fr)] items-center gap-3 min-h-14 px-3 rounded-2xl ${dark ? "hover:bg-white/10" : "hover:bg-sand"}`}>
            <span className="size-2.5 rounded-full" style={{ background: ALERT_DOT[a.tone] }} />
            <span className="min-w-0">
              <span className="block text-sm font-bold">{a.event && <span className="mr-1.5 text-[10px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-[#22c55e]/15 text-[#15803d] align-middle">New</span>}{a.title}</span>
              <span className={`block text-xs truncate ${dark ? "text-white/70" : "text-muted"}`}>{a.sub}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Phones: a floating dark bar. Two tabs, a raised round New bill button in the middle, two more tabs. */
export function PhoneNav({ tabs, moreBadge = 0, billHref }: { tabs: NavItem[]; moreBadge?: number; billHref?: string }) {
  const pathname = usePathname();
  const onMore = pathname.startsWith("/more") || !tabs.some((t) => isActive(t.href, pathname));
  const rest = tabs.filter((t) => t.href !== billHref);
  const list = [...rest.slice(0, 3).map((t) => ({ href: t.href, label: t.short, icon: t.icon, badge: t.badge, on: isActive(t.href, pathname) })), { href: "/more", label: "More", icon: LayoutGrid, badge: moreBadge, on: onMore }];
  const left = billHref ? list.slice(0, 2) : list;
  const right = billHref ? list.slice(2) : [];
  const tab = (n: (typeof list)[number]) => {
    const Icon = n.icon;
    return (
      <Link key={n.href} href={n.href} aria-current={n.on ? "page" : undefined}
        className={`mc-tap flex flex-col items-center gap-1 text-[10px] ${n.on ? "text-sidebar-accent font-extrabold" : "text-[#a89e92] font-bold"}`}>
        <span className={`relative w-[52px] h-[30px] rounded-full grid place-items-center transition-colors ${n.on ? "bg-bright/20" : ""}`}>
          <Icon size={21} aria-hidden />
          {n.badge ? <span className="absolute -top-1 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full border-2 border-sidebar bg-bright text-on-bright text-[10px] font-extrabold grid place-items-center">{n.badge}</span> : null}
        </span>
        {n.label}
      </Link>
    );
  };
  return (
    <nav aria-label="Main" className="no-print md:hidden fixed z-30 left-3.5 right-3.5 bottom-[calc(14px+env(safe-area-inset-bottom))] h-[72px] px-1.5 rounded-[36px] bg-sidebar/95 backdrop-blur-md border border-white/10 shadow-[0_20px_44px_-18px_rgba(20,20,20,.7)] grid items-center"
      style={{ gridTemplateColumns: `repeat(${left.length + right.length + (billHref ? 1 : 0)}, minmax(0, 1fr))` }}>
      {left.map(tab)}
      {billHref && (
        <Link href={billHref} aria-label="New bill" className="mc-tap justify-self-center size-[60px] -mt-9 rounded-full border-4 border-sand bg-gradient-to-br from-bright to-brand text-white grid place-items-center shadow-[0_12px_26px_-8px_rgba(194,65,12,.75)]">
          <Plus size={24} strokeWidth={2.6} aria-hidden />
        </Link>
      )}
      {right.map(tab)}
    </nav>
  );
}

/** Phone headers: search and alerts as round buttons. */
export function PhoneTools({ nav }: { nav: NavItem[] }) {
  const [search, setSearch] = useState(false);
  const bell = usePopover();
  const { alerts } = useAlerts();
  return (
    <div className="flex items-center gap-2">
      <button onClick={() => setSearch(true)} aria-label="Search" className="size-11 rounded-full bg-white grid place-items-center"><Search size={19} aria-hidden /></button>
      <div ref={bell.box} className="relative">
        <button onClick={() => bell.setOpen(!bell.open)} aria-expanded={bell.open} aria-label={alerts.length ? `Alerts, ${alerts.length}` : "Alerts"} className="relative size-11 rounded-full bg-white grid place-items-center">
          <Bell size={19} aria-hidden />
          {alerts.length > 0 && <span className="absolute top-2.5 right-3 size-2 rounded-full bg-bright" />}
        </button>
        {bell.open && (
          <div className="absolute right-0 top-13 z-40 w-[min(340px,calc(100vw-24px))] bg-white rounded-[24px] shadow-[var(--shadow-float)] p-2">
            <AlertList onPick={() => bell.setOpen(false)} />
          </div>
        )}
      </div>
      {search && <SearchDialog nav={nav} onClose={() => setSearch(false)} />}
    </div>
  );
}
