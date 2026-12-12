"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, ChevronDown, LayoutGrid, LogOut, Search } from "lucide-react";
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

/** Laptop and tablet: one dark bar on top with the main pages as pills, everything else under More. */
export function TopBar({ nav, primary, firstPage, onSignOut }: { nav: NavItem[]; primary: string[]; firstPage: string; onSignOut: () => void }) {
  const pathname = usePathname();
  const { restaurant, email, title } = useStaff();
  const more = usePopover();
  const bell = usePopover();
  const me = usePopover();
  const [search, setSearch] = useState(false);
  const { alerts } = useAlerts();
  const pills = nav.filter((n) => primary.includes(n.href));
  const moreActive = !pills.some((p) => isActive(p.href, pathname));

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

  const round = "size-10 grid place-items-center rounded-full bg-sidebar-hover hover:opacity-80 transition-opacity";
  return (
    <div className="no-print hidden md:block sticky top-0 z-30 px-3 pt-3 bg-sand">
      <header className="bg-sidebar text-sidebar-fg rounded-[20px] min-h-16 pl-3 pr-2 py-2 flex items-center gap-3">
        <Link href={firstPage} className="flex items-center gap-2.5 shrink-0 rounded-xl pr-2 min-h-11">
          <BusinessMark />
          <span className="hidden xl:block font-bold max-w-[180px] truncate">{restaurant.name}</span>
        </Link>

        <nav aria-label="Main" className="flex-1 min-w-0 flex items-center justify-center gap-1 overflow-x-auto no-scrollbar">
          {pills.map((n, i) => {
            const on = isActive(n.href, pathname);
            return (
              <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined}
                className={`${i >= 4 ? "hidden lg:flex" : "flex"} shrink-0 items-center gap-2 h-10 px-4 rounded-full text-sm font-semibold transition-colors ${on ? "bg-bright text-on-bright" : "opacity-85 hover:bg-sidebar-hover"}`}>
                {n.label}
                {n.badge ? <span className={`min-w-5 h-5 px-1.5 rounded-full text-[11px] font-extrabold grid place-items-center ${on ? "bg-sidebar text-sidebar-fg" : "bg-bright text-on-bright"}`}>{n.badge}</span> : null}
              </Link>
            );
          })}
          <div ref={more.box} className="relative shrink-0">
            <button onClick={() => more.setOpen(!more.open)} aria-expanded={more.open} aria-haspopup="menu"
              className={`flex items-center gap-1.5 h-10 pl-4 pr-3 rounded-full text-sm font-semibold transition-colors ${moreActive ? "bg-bright text-on-bright" : "opacity-85 hover:bg-sidebar-hover"}`}>
              More <ChevronDown size={16} aria-hidden className={more.open ? "rotate-180 transition-transform" : "transition-transform"} />
            </button>
            {more.open && (
              <div role="menu" className="fixed left-1/2 -translate-x-1/2 top-[84px] w-[min(880px,calc(100vw-24px))] max-h-[calc(100vh-110px)] overflow-auto bg-white text-ink rounded-[24px] shadow-[var(--shadow-float)] p-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {NAV_GROUPS.map((g) => {
                  const list = nav.filter((n) => n.group === g.key);
                  if (!list.length) return null;
                  return (
                    <div key={g.key} className="flex flex-col gap-1">
                      <span className="px-3 text-[11px] font-extrabold uppercase tracking-wider text-muted">{g.key}</span>
                      {list.map((n) => {
                        const Icon = n.icon;
                        const on = isActive(n.href, pathname);
                        return (
                          <Link key={n.href} role="menuitem" href={n.href} aria-current={on ? "page" : undefined}
                            className={`grid grid-cols-[40px_minmax(0,1fr)] items-center gap-3 min-h-14 px-2 rounded-2xl ${on ? "bg-brand-soft" : "hover:bg-sand"}`}>
                            <span className={`size-10 rounded-xl grid place-items-center ${on ? "bg-brand text-white" : "bg-sand text-ink-2"}`}><Icon size={19} aria-hidden /></span>
                            <span className="min-w-0">
                              <span className="flex items-center gap-2 font-bold text-sm">{n.label}{n.badge ? <span className="min-w-5 h-5 px-1.5 rounded-full bg-brand text-white text-[11px] grid place-items-center">{n.badge}</span> : null}</span>
                              <span className="block text-xs text-muted truncate">{n.help}</span>
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </nav>

        <div className="flex items-center gap-1.5 shrink-0">
          <button onClick={() => setSearch(true)} aria-label="Search (Ctrl K)" title="Search · Ctrl K" className={round}><Search size={18} aria-hidden /></button>
          <div ref={bell.box} className="relative">
            <button onClick={() => bell.setOpen(!bell.open)} aria-expanded={bell.open} aria-label={alerts.length ? `Alerts, ${alerts.length}` : "Alerts"} className={`${round} relative`}>
              <Bell size={18} aria-hidden />
              {alerts.length > 0 && <span className="absolute top-2 right-2.5 size-2 rounded-full bg-bright" />}
            </button>
            {bell.open && (
              <div className="absolute right-0 top-12 w-[360px] bg-white text-ink rounded-[24px] shadow-[var(--shadow-float)] p-2">
                <div className="px-3 py-2 font-bold">Needs you</div>
                <AlertList onPick={() => bell.setOpen(false)} />
              </div>
            )}
          </div>
          <ThemeToggle compact className="!size-10 !rounded-full bg-sidebar-hover hover:opacity-80" />
          <div ref={me.box} className="relative">
            <button onClick={() => me.setOpen(!me.open)} aria-expanded={me.open} aria-label={`Account: ${email}`}
              className="size-10 rounded-full bg-bright text-on-bright font-extrabold uppercase grid place-items-center">{email.slice(0, 1)}</button>
            {me.open && (
              <div className="absolute right-0 top-12 w-72 bg-white text-ink rounded-[24px] shadow-[var(--shadow-float)] p-2">
                <div className="px-3 py-2">
                  <div className="font-bold truncate">{email}</div>
                  <div className="text-sm text-muted">{title} · {restaurant.name}</div>
                </div>
                <button onClick={onSignOut} className="w-full min-h-11 px-3 rounded-2xl flex items-center gap-3 text-sm font-bold hover:bg-sand"><LogOut size={18} aria-hidden /> Sign out</button>
              </div>
            )}
          </div>
        </div>
      </header>
      {search && <SearchDialog nav={nav} onClose={() => setSearch(false)} />}
    </div>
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

/** Phones: a floating dark pill. The page you are on shows its name; the others are icons. */
export function PhoneNav({ tabs, moreBadge = 0 }: { tabs: NavItem[]; moreBadge?: number }) {
  const pathname = usePathname();
  const onMore = pathname.startsWith("/more") || !tabs.some((t) => isActive(t.href, pathname));
  const list = [...tabs.map((t) => ({ href: t.href, label: t.short, icon: t.icon, badge: t.badge, on: isActive(t.href, pathname) })), { href: "/more", label: "More", icon: LayoutGrid, badge: moreBadge, on: onMore }];
  return (
    <nav aria-label="Main" className="no-print md:hidden fixed z-30 left-1/2 -translate-x-1/2 bottom-[calc(12px+env(safe-area-inset-bottom))] bg-sidebar text-sidebar-fg rounded-full p-1.5 flex items-center gap-1 shadow-[var(--shadow-float)] max-w-[calc(100vw-24px)]">
      {list.map((n) => {
        const Icon = n.icon;
        return (
          <Link key={n.href} href={n.href} aria-label={n.label} aria-current={n.on ? "page" : undefined}
            className={`relative h-[52px] rounded-full flex items-center justify-center gap-2 transition-all ${n.on ? "bg-bright text-on-bright px-4" : "w-[52px] opacity-80"}`}>
            <Icon size={21} aria-hidden />
            {n.on && <span className="text-sm font-bold whitespace-nowrap">{n.label}</span>}
            {n.badge ? <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-bright text-on-bright text-[10px] font-extrabold grid place-items-center ring-2 ring-sidebar">{n.badge}</span> : null}
          </Link>
        );
      })}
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
