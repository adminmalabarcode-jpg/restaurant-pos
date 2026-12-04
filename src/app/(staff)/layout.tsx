"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BarChart3, BellRing, Landmark, ChefHat, ClipboardList, BookOpen, CalendarDays, FileText, Gift, LayoutGrid, LogOut, Package, Percent, RotateCcw, Truck, UserCog, Users, Menu as MoreIcon, ReceiptText, Settings as SettingsIcon, UtensilsCrossed, Wallet, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { StaffContext, type StaffContextValue } from "@/lib/staff-context";
import type { Restaurant, Settings, StaffRole } from "@/lib/types";
import { errorText } from "@/lib/format";
import { BUSINESS_TYPES, modulesOf, termsOf } from "@/lib/business";
import type { BusinessType } from "@/lib/types";
import { ALL_PERMS, type Perm } from "@/lib/permissions";
import { applyTheme } from "@/lib/theme";
import { bookingOf } from "@/lib/salon";
import { remindersOf } from "@/lib/reminders";
import { setCountry } from "@/lib/locale";
import { loyaltyOf } from "@/lib/loyalty";
import { useNotify } from "@/components/Notify";

type LoadState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "onboarding"; userId: string; email: string }
  | { kind: "removed"; email: string; business: string }
  | {
      kind: "ready";
      userId: string;
      email: string;
      role: StaffRole;
      title: string;
      perms: Perm[];
      restaurant: Restaurant;
      settings: Settings;
    };

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [openBills, setOpenBills] = useState(0);
  const [support, setSupport] = useState<{ support_name: string; support_phone: string | null; support_email: string | null } | null>(null);
  const { toast } = useNotify();

  const load = useCallback(async () => {
    try {
      const { data: auth } = await supabase.auth.getUser();
      const user = auth.user;
      if (!user) {
        router.replace("/login");
        return;
      }
      // Join any business that invited this email.
      const { data: joined } = await supabase.rpc("accept_invites");
      if (Number(joined) > 0) toast("You have joined a new business.");
      const [{ data: adminFlag }, { data: sup }] = await Promise.all([
        supabase.rpc("is_platform_admin"),
        supabase.from("platform_settings").select("support_name, support_phone, support_email").maybeSingle(),
      ]);
      setSupport(sup ?? null);
      const { data: members, error } = await supabase
        .from("staff_members")
        .select("role, title, perms, active, created_at, restaurant:restaurants(id, name, address, phone, gstin, business_type, status, valid_until, allowed_modules, max_staff, brand_color, sidebar_color, logo_url, upi_id, booking_slug, country, time_zone, emirate, name_ar, address_ar, vat_registered)")
        .eq("user_id", user.id)
        .order("active", { ascending: false })
        .order("created_at", { ascending: true })
        .limit(1);
      if (error) throw error;
      const member = members?.[0] as
        | { role: StaffRole; title: string | null; perms: Perm[] | null; active: boolean; restaurant: unknown }
        | undefined;
      if (!member) {
        if (adminFlag) {
          router.replace("/admin");
          return;
        }
        setState({ kind: "onboarding", userId: user.id, email: user.email ?? "" });
        return;
      }
      if (!member.active) {
        const r = member.restaurant as { name?: string } | null;
        setState({ kind: "removed", email: user.email ?? "", business: r?.name ?? "this business" });
        return;
      }
      const restaurant = member.restaurant as unknown as Restaurant;
      setCountry(restaurant.country);
      const { data: settings, error: sErr } = await supabase
        .from("restaurant_settings")
        .select("*")
        .eq("restaurant_id", restaurant.id)
        .single();
      if (sErr) throw sErr;
      setState({
        kind: "ready",
        userId: user.id,
        email: user.email ?? "",
        role: member.role,
        title: member.title ?? (member.role === "owner" ? "Owner" : "Staff"),
        perms: member.role === "owner" ? ALL_PERMS : (member.perms ?? []),
        restaurant,
        settings: { ...settings, gst_rate: Number(settings.gst_rate), delivery_fee: Number(settings.delivery_fee), modules: modulesOf(settings.modules), booking: bookingOf(settings.booking), loyalty: loyaltyOf(settings.loyalty), reminders: remindersOf(settings.reminders), service_charge_pct: Number(settings.service_charge_pct ?? 0), municipality_fee_pct: Number(settings.municipality_fee_pct ?? 0) } as Settings,
      });
    } catch (err) {
      setState({ kind: "error", message: errorText(err) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, router]);

  useEffect(() => {
    load();
  }, [load]);

  // This business's own colours.
  const brand = state.kind === "ready" ? state.restaurant.brand_color : null;
  const sidebar = state.kind === "ready" ? state.restaurant.sidebar_color : null;
  useEffect(() => {
    if (brand && sidebar) applyTheme(brand, sidebar);
  }, [brand, sidebar]);

  // Count of open + held bills for the nav badge.
  const restaurantId = state.kind === "ready" ? state.restaurant.id : null;
  useEffect(() => {
    if (!restaurantId) return;
    let alive = true;
    const refresh = async () => {
      const { count } = await supabase
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("restaurant_id", restaurantId)
        .in("status", ["open", "held"]);
      if (alive) setOpenBills(count ?? 0);
    };
    refresh();
    const channel = supabase
      .channel("orders-badge")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `restaurant_id=eq.${restaurantId}` }, refresh)
      .subscribe();
    return () => {
      alive = false;
      supabase.removeChannel(channel);
    };
  }, [restaurantId, pathname, supabase]);

  // Tell cashiers and waiters (anywhere except the kitchen screen) when food is ready.
  const [readyAlerts, setReadyAlerts] = useState<{ id: string; label: string }[]>([]);
  const onKitchen = pathname.startsWith("/kitchen");
  useEffect(() => {
    if (!restaurantId || onKitchen) return;
    const channel = supabase
      .channel("ready-alerts")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "kot_tickets", filter: `restaurant_id=eq.${restaurantId}` },
        (payload: { new: Record<string, unknown> }) => {
          const t = payload.new as { id: string; label: string; status: string; kind: string };
          if (t.status !== "ready" || t.kind !== "add") return;
          setReadyAlerts((a) => (a.some((x) => x.id === t.id) ? a : [...a, { id: t.id, label: t.label }]));
          if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(200);
          window.setTimeout(() => setReadyAlerts((a) => a.filter((x) => x.id !== t.id)), 15_000);
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [restaurantId, onKitchen, supabase]);

  // People who cannot make bills land on the screen they use (kitchen, open bills…).
  useEffect(() => {
    if (state.kind !== "ready" || state.role === "owner") return;
    const has = (p: Perm) => state.perms.includes(p);
    if (pathname.startsWith("/pos") && !has("billing")) {
      router.replace(has("kitchen") ? "/kitchen" : has("settle") ? "/held" : has("reports") ? "/reports" : "/more");
    }
  }, [state, pathname, router]);

  const ctx = useMemo<StaffContextValue | null>(() => {
    if (state.kind !== "ready") return null;
    return {
      userId: state.userId,
      email: state.email,
      role: state.role,
      title: state.title,
      perms: state.perms,
      isOwner: state.role === "owner",
      can: (p: Perm) => state.role === "owner" || state.perms.includes(p),
      restaurant: state.restaurant,
      settings: state.settings,
      reloadRestaurant: load,
      updateSettings: async (patch) => {
        const { error } = await supabase
          .from("restaurant_settings")
          .update(patch)
          .eq("restaurant_id", state.restaurant.id);
        if (error) throw error;
        setState((s) => (s.kind === "ready" ? { ...s, settings: { ...s.settings, ...patch } } : s));
      },
    };
  }, [state, supabase, load]);

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  if (state.kind === "loading") {
    return <div className="min-h-screen grid place-items-center text-muted">Loading…</div>;
  }
  if (state.kind === "error") {
    return (
      <div className="min-h-screen grid place-items-center p-6 text-center">
        <div className="flex flex-col gap-3 items-center">
          <p className="text-nonveg">{state.message}</p>
          <button onClick={load} className="min-h-11 px-4 rounded-xl border border-ink font-semibold">Try again</button>
        </div>
      </div>
    );
  }
  if (state.kind === "removed") {
    return (
      <div className="min-h-screen grid place-items-center p-6 text-center">
        <div className="flex flex-col gap-3 items-center max-w-sm">
          <h1 className="font-display text-xl font-bold">Access turned off</h1>
          <p className="text-muted">
            {state.email} no longer has access to {state.business}. Ask the owner to turn it back on.
          </p>
          <button onClick={signOut} className="min-h-11 px-4 rounded-xl border border-ink font-semibold">Sign out</button>
        </div>
      </div>
    );
  }
  if (state.kind === "onboarding") {
    return <Onboarding email={state.email} onDone={load} onSignOut={signOut} />;
  }

  // where: shown on both, only on the desktop rail, or only in the phone tab bar.
  const can = (p: Perm) => state.role === "owner" || state.perms.includes(p);
  const isOwner = state.role === "owner";
  const mods = state.settings.modules;
  const terms = termsOf(state.restaurant.business_type);
  const allowedMod = (k: string) => (state.restaurant.allowed_modules as unknown as Record<string, boolean> | undefined)?.[k] !== false;
  const stockOn = Boolean(mods.stock) && allowedMod("stock") && (can("stock") || can("menu"));
  const khataOn = Boolean(mods.khata) && allowedMod("khata") && (can("settle") || can("customers"));
  const customersOn = allowedMod("customers");
  const quotesOn = Boolean(mods.quotes) && allowedMod("quotes") && can("billing");
  const apptOn = Boolean(mods.appointments) && allowedMod("appointments") && can("billing");
  const remindersOn = allowedMod("customers") && (Boolean(mods.appointments) || Boolean(mods.loyalty)) && (can("billing") || can("customers"));
  const vatOn = state.restaurant.country === "AE" && can("reports") && allowedMod("reports");
  const commissionOn = Boolean(mods.appointments) && allowedMod("appointments") && can("reports") && allowedMod("reports");
  const offersOn = Boolean(mods.loyalty) && allowedMod("loyalty") && customersOn && (can("menu") || can("customers"));
  const returnsOn = Boolean(mods.returns) && allowedMod("returns") && (can("cancel_bill") || can("settle"));
  type NavItem = { href: string; label: string; short: string; icon: typeof ReceiptText; badge?: number; where: "both" | "desktop" | "mobile"; also?: string[] };

  // Phones show 5 tabs at most: Order, Bills and More, plus the most useful
  // of these for this business, in this order. The rest go under More.
  const core = (can("billing") ? 1 : 0) + (can("billing") || can("settle") ? 1 : 0) + 1;
  const optional: [string, boolean][] = [
    ["/calendar", apptOn],
    ["/tables", Boolean(mods.tables) && can("billing")],
    ["/kitchen", Boolean(mods.kitchen) && (can("kitchen") || can("billing"))],
    ["/khata", khataOn],
    ["/stock", stockOn],
    ["/customers", customersOn],
  ];
  const onPhone = new Set(optional.filter(([, on]) => on).slice(0, Math.max(0, 5 - core)).map(([h]) => h));
  const where = (h: string) => (onPhone.has(h) ? ("both" as const) : ("desktop" as const));

  const nav: NavItem[] = [
    ...(can("billing") ? [{ href: "/pos", label: "New order", short: "Order", icon: ReceiptText, where: "both" as const }] : []),
    ...(mods.tables && can("billing") ? [{ href: "/tables", label: "Tables", short: "Tables", icon: LayoutGrid, where: where("/tables") }] : []),
    ...(apptOn ? [{ href: "/calendar", label: "Appointments", short: "Calendar", icon: CalendarDays, where: where("/calendar") }] : []),
    ...(can("billing") || can("settle") ? [{ href: "/held", label: "Open bills", short: "Bills", icon: ClipboardList, badge: openBills, where: "both" as const }] : []),
    ...(mods.kitchen && (can("kitchen") || can("billing")) ? [{ href: "/kitchen", label: "Kitchen", short: "Kitchen", icon: ChefHat, where: where("/kitchen") }] : []),
    ...(khataOn ? [{ href: "/khata", label: "Khata (credit)", short: "Khata", icon: BookOpen, where: where("/khata") }] : []),
    ...(stockOn ? [{ href: "/stock", label: "Stock", short: "Stock", icon: Package, where: where("/stock") }] : []),
    ...(customersOn ? [{ href: "/customers", label: "Customers", short: "Customers", icon: Users, where: where("/customers") }] : []),
    ...(stockOn && can("stock") ? [{ href: "/purchases", label: "Purchases", short: "Purchases", icon: Truck, where: "desktop" as const }] : []),
    ...(quotesOn ? [{ href: "/quotes", label: "Quotations", short: "Quotes", icon: FileText, where: "desktop" as const }] : []),
    ...(quotesOn ? [{ href: "/challans", label: "Challans", short: "Challans", icon: Truck, where: "desktop" as const }] : []),
    ...(offersOn ? [{ href: "/offers", label: "Offers and loyalty", short: "Offers", icon: Gift, where: "desktop" as const }] : []),
    ...(returnsOn ? [{ href: "/returns", label: "Returns", short: "Returns", icon: RotateCcw, where: "desktop" as const }] : []),
    ...(remindersOn ? [{ href: "/reminders", label: "Client alerts", short: "Alerts", icon: BellRing, where: "desktop" as const }] : []),
    ...(vatOn ? [{ href: "/vat", label: "VAT return", short: "VAT", icon: Landmark, where: "desktop" as const }] : []),
    ...(commissionOn ? [{ href: "/commission", label: "Commission", short: "Commission", icon: Percent, where: "desktop" as const }] : []),
    ...(can("shift") ? [{ href: "/shift", label: "Cash shift", short: "Shift", icon: Wallet, where: "desktop" as const }] : []),
    ...(can("reports") && allowedMod("reports") ? [{ href: "/reports", label: "Reports", short: "Reports", icon: BarChart3, where: "desktop" as const }] : []),
    { href: "/menu", label: terms.catalog, short: terms.catalog, icon: UtensilsCrossed, where: "desktop" },
    ...(isOwner ? [{ href: "/staff", label: "Staff", short: "Staff", icon: UserCog, where: "desktop" as const }] : []),
    { href: "/settings", label: "Settings", short: "Settings", icon: SettingsIcon, where: "desktop" },
  ];
  // Everything not on the phone tab bar is reached from More.
  nav.push({ href: "/more", label: "More", short: "More", icon: MoreIcon, where: "mobile", also: nav.filter((n) => n.where === "desktop").map((n) => n.href) });
  const phoneTabs = nav.filter((n) => n.where !== "desktop").length;
  // Pages this person may open: every nav entry plus pages reached from More.
  const allowedPaths = [
    ...nav.flatMap((n) => [n.href, ...(n.also ?? [])]),
    "/more",
    "/settings",
    "/menu",
  ].filter((p, i, arr) => arr.indexOf(p) === i);
  const blockedOnMore = new Set<string>();
  if (!can("shift")) blockedOnMore.add("/shift");
  if (!(can("reports") && allowedMod("reports"))) blockedOnMore.add("/reports");
  if (!isOwner) blockedOnMore.add("/staff");
  if (!customersOn) blockedOnMore.add("/customers");
  if (!stockOn) blockedOnMore.add("/stock");
  if (!(stockOn && can("stock"))) blockedOnMore.add("/purchases");
  if (!khataOn) blockedOnMore.add("/khata");
  if (!quotesOn) {
    blockedOnMore.add("/quotes");
    blockedOnMore.add("/challans");
  }
  if (!returnsOn) blockedOnMore.add("/returns");
  if (!apptOn) blockedOnMore.add("/calendar");
  if (!commissionOn) blockedOnMore.add("/commission");
  if (!vatOn) blockedOnMore.add("/vat");
  if (!remindersOn) blockedOnMore.add("/reminders");
  if (!offersOn) blockedOnMore.add("/offers");
  const pathAllowed =
    !blockedOnMore.has("/" + pathname.split("/")[1]) &&
    allowedPaths.some((p) => pathname === p || pathname.startsWith(p + "/"));
  const firstPage = nav.find((n) => n.where !== "mobile")?.href ?? "/more";

  return (
    <StaffContext.Provider value={ctx}>
      <div className="min-h-screen flex flex-col md:flex-row">
        {/* Tablet/desktop: side rail. Phones: tab bar fixed to the bottom of the screen. */}
        <nav
          aria-label="Main"
          style={{ gridTemplateColumns: `repeat(${phoneTabs}, minmax(0, 1fr))` }}
          className="no-print fixed z-30 grid gap-1 p-1.5 inset-x-3 bottom-[calc(10px+env(safe-area-inset-bottom))] rounded-[22px] bg-white text-ink shadow-[0_10px_30px_rgba(22,21,26,0.14)] md:static md:z-auto md:inset-x-auto md:bottom-auto md:rounded-none md:shadow-none md:bg-sidebar md:text-sidebar-fg md:w-56 md:min-h-screen md:flex md:flex-col md:gap-1 md:p-3 shrink-0"
        >
          <div className="hidden md:flex items-center gap-2 font-display font-bold text-lg text-sidebar-accent px-2 pt-1 pb-4 min-w-0">
            {state.restaurant.logo_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={state.restaurant.logo_url} alt="" className="size-8 rounded-lg object-cover bg-white shrink-0" />
            )}
            <span className="truncate">{state.restaurant.name}</span>
          </div>
          {nav.map(({ href, label, short, icon: Icon, badge, where, also }) => {
            const active =
              pathname === href ||
              (href !== "/pos" && pathname.startsWith(href)) ||
              (also ?? []).some((p) => pathname.startsWith(p));
            const visibility = where === "desktop" ? "hidden md:flex" : where === "mobile" ? "flex md:hidden" : "flex";
            return (
              <Link
                key={href}
                href={href}
                aria-label={label}
                className={`${visibility} relative flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2.5 min-h-14 md:min-h-11 px-1 md:px-3 rounded-2xl md:rounded-xl text-[11px] md:text-sm transition-colors ${
                  active
                    ? "bg-brand-soft text-brand font-bold md:bg-brand md:text-white md:shadow-[0_6px_16px_rgba(0,0,0,0.18)]"
                    : "text-muted md:text-sidebar-fg md:opacity-80 md:hover:opacity-100 md:hover:bg-sidebar-hover"
                }`}
              >
                <Icon size={22} className="md:size-[18px]" aria-hidden />
                <span className="md:hidden text-[10px] leading-none">{short}</span>
                <span className="hidden md:inline">{label}</span>
                {badge ? (
                  <span className="absolute top-1 left-1/2 ml-2 md:static md:ml-auto bg-brand text-white md:bg-sidebar-accent md:text-ink rounded-full px-1.5 md:px-2 text-[10px] md:text-xs font-bold">
                    {badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
          <button
            onClick={signOut}
            className="hidden md:mt-auto md:flex items-center gap-2 px-3 min-h-11 rounded-xl text-sm whitespace-nowrap hover:bg-sidebar-hover"
          >
            <LogOut size={18} aria-hidden />
            Sign out
          </button>
        </nav>
        <div className="flex-1 min-w-0 pb-[calc(92px+env(safe-area-inset-bottom))] md:pb-0">
          <PlanBanner restaurant={state.restaurant} support={support} isOwner={isOwner} />
          {pathAllowed ? children : <NotAvailable to={firstPage} />}
        </div>
        {readyAlerts.length > 0 && (
          <div className="no-print fixed top-3 right-3 left-3 md:left-auto md:w-80 z-[60] flex flex-col gap-2" role="status">
            {readyAlerts.map((a) => (
              <div key={a.id} className="bg-ok text-white rounded-2xl shadow-lg px-4 py-3 flex items-center gap-3">
                <ChefHat size={22} aria-hidden />
                <div className="flex-1">
                  <div className="font-bold">{a.label}</div>
                  <div className="text-sm">Food is ready to serve</div>
                </div>
                <button
                  aria-label="Dismiss"
                  onClick={() => setReadyAlerts((x) => x.filter((y) => y.id !== a.id))}
                  className="size-9 grid place-items-center rounded-lg bg-white/20"
                >
                  <X size={16} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </StaffContext.Provider>
  );
}

function Onboarding({ email, onDone, onSignOut }: { email: string; onDone: () => void; onSignOut: () => void }) {
  const [name, setName] = useState("");
  const [sample, setSample] = useState(true);
  const [type, setType] = useState<BusinessType>("restaurant");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Enter your business name.");
      return;
    }
    setBusy(true);
    setError("");
    const { error } = await supabaseBrowser().rpc("create_restaurant", { p_name: name.trim(), p_with_sample: sample, p_business_type: type });
    setBusy(false);
    if (error) setError(errorText(error));
    else onDone();
  }

  return (
    <main className="min-h-screen grid place-items-center p-6">
      <form onSubmit={create} className="w-full max-w-md bg-white border border-line rounded-2xl p-6 flex flex-col gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">Start your 14-day free trial</h1>
          <p className="text-sm text-muted">
            Signed in as {email}. You will be the owner. All features are open during the trial; no card needed.
          </p>
          <p className="text-sm text-muted mt-1">Were you invited by your employer? Ask them to check the email they used for you.</p>

        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold mb-1">Type of business</legend>
          {BUSINESS_TYPES.map((b) => (
            <label
              key={b.value}
              className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${type === b.value ? "border-brand bg-brand-soft" : "border-line"}`}
            >
              <input type="radio" name="btype" checked={type === b.value} onChange={() => setType(b.value)} className="mt-1 size-4 accent-brand" />
              <span>
                <span className="block font-semibold">{b.label}</span>
                <span className="block text-sm text-muted">{b.blurb}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Business name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-h-11 border border-line rounded-xl px-3 font-normal text-base"
            placeholder="Hotel Malabar"
          />
        </label>
        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} className="size-5 accent-brand" />
          Add sample data: {termsOf(type).sampleHint}{type === "restaurant" ? " and 12 tables" : ""} (edit or delete later)
        </label>
        {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
        <button disabled={busy} className="min-h-12 rounded-xl bg-brand text-white font-bold disabled:opacity-60">
          {busy ? "Creating…" : "Start free trial"}
        </button>
        <button type="button" onClick={onSignOut} className="text-sm text-muted underline">Sign out</button>
      </form>
    </main>
  );
}

type Support = { support_name: string; support_phone: string | null; support_email: string | null } | null;

/** Trial days left, expiry warning, or a locked notice. */
function PlanBanner({ restaurant, support, isOwner }: { restaurant: Restaurant; support: Support; isOwner: boolean }) {
  const until = restaurant.valid_until ? new Date(restaurant.valid_until) : null;
  const msLeft = until ? until.getTime() - Date.now() : Infinity;
  const daysLeft = Math.ceil(msLeft / 86_400_000);
  const contact = support
    ? [support.support_phone, support.support_email].filter(Boolean).join(" · ")
    : "";
  const who = support?.support_name || "your software provider";

  let tone = "";
  let text = "";
  if (restaurant.status === "suspended") {
    tone = "bg-nonveg text-white";
    text = `This account is paused. Billing is locked; you can still see reports. Contact ${who}.`;
  } else if (until && msLeft <= 0) {
    tone = "bg-nonveg text-white";
    text = restaurant.status === "trial"
      ? `Your free trial has ended. Billing is locked; your data is safe. Contact ${who} to continue.`
      : `Your plan expired on ${until.toLocaleDateString("en-IN")}. Billing is locked; your data is safe. Contact ${who} to renew.`;
  } else if (restaurant.status === "trial" && until) {
    tone = daysLeft <= 3 ? "bg-amber-400 text-ink" : "bg-brand-soft text-ink border-b border-brand-line";
    text = `Free trial: ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left.${isOwner ? ` Contact ${who} to continue after the trial.` : ""}`;
  } else if (until && daysLeft <= 7 && isOwner) {
    tone = "bg-amber-400 text-ink";
    text = `Your plan ends in ${daysLeft} ${daysLeft === 1 ? "day" : "days"} (${until.toLocaleDateString("en-IN")}). Contact ${who} to renew.`;
  }
  if (!text) return null;
  return (
    <div role="status" className={`no-print px-4 py-2.5 text-sm font-medium ${tone}`}>
      {text}
      {contact && <span className="block sm:inline sm:ml-2 font-semibold">{contact}</span>}
    </div>
  );
}

/** Shown when a page's feature is off for this business or this person. */
function NotAvailable({ to }: { to: string }) {
  const router = useRouter();
  useEffect(() => {
    const t = window.setTimeout(() => router.replace(to), 1800);
    return () => window.clearTimeout(t);
  }, [router, to]);
  return (
    <div className="p-8 flex flex-col items-center text-center gap-3">
      <p className="font-semibold">This feature is not turned on for you.</p>
      <p className="text-sm text-muted">Taking you back…</p>
      <Link href={to} className="min-h-11 px-4 rounded-xl border border-ink font-semibold grid place-items-center">Go back now</Link>
    </div>
  );
}
