"use client";

import { ForcePasswordChange } from "@/components/auth/ForcePasswordChange";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChefHat, X } from "lucide-react";
import { navFor, qrOrderingOn, SHOP_GROUP_LABEL } from "@/lib/nav";
import { SideBar, PhoneNav } from "@/components/shell/Shell";
import { AlertsProvider } from "@/lib/useAlerts";
import { supabaseBrowser } from "@/lib/supabase/client";
import { StaffContext, type StaffContextValue } from "@/lib/staff-context";
import type { Restaurant, Settings, StaffRole } from "@/lib/types";
import { errorText } from "@/lib/format";
import { BUSINESS_TYPES, modulesOf, termsOf } from "@/lib/business";
import type { BusinessType } from "@/lib/types";
import { ALL_PERMS, type Perm } from "@/lib/permissions";
import { applyTheme } from "@/lib/theme";
import { useSystemThemeFollow } from "@/components/ThemeToggle";
import { bookingOf } from "@/lib/salon";
import { remindersOf } from "@/lib/reminders";
import { setCountry } from "@/lib/locale";
import { loyaltyOf } from "@/lib/loyalty";
import { useNotify } from "@/components/Notify";

type LoadState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "onboarding"; userId: string; email: string }
  | { kind: "password" }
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
  const [supportUnread, setSupportUnread] = useState(0);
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
      const { data: login } = await supabase.rpc("my_login");
      if ((login as { must_change?: boolean } | null)?.must_change) {
        setState({ kind: "password" });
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
        .select("role, title, perms, active, created_at, restaurant:restaurants(id, name, address, phone, gstin, business_type, status, valid_until, allowed_modules, max_staff, brand_color, sidebar_color, logo_url, upi_id, booking_slug, country, time_zone, emirate, name_ar, address_ar, vat_registered, plan_id, plan_cycle)")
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
  const reapplyTheme = useCallback(() => {
    if (brand && sidebar) applyTheme(brand, sidebar);
  }, [brand, sidebar]);
  useEffect(() => {
    reapplyTheme();
  }, [reapplyTheme]);
  useSystemThemeFollow(reapplyTheme);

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
        .in("status", ["open", "held"])
        .is("stay_id", null);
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

  // Replies from support that nobody here has read yet (menu badge).
  useEffect(() => {
    if (!restaurantId) return;
    let alive = true;
    const refresh = async () => {
      const { data } = await supabase.rpc("support_unread", { p_rid: restaurantId });
      if (alive) setSupportUnread(Number(data ?? 0));
    };
    refresh();
    const channel = supabase
      .channel("support-badge")
      .on("postgres_changes", { event: "*", schema: "public", table: "support_tickets", filter: `restaurant_id=eq.${restaurantId}` }, refresh)
      .subscribe();
    return () => {
      alive = false;
      supabase.removeChannel(channel);
    };
  }, [restaurantId, supabase]);

  // Remember the last screen (sent with a help request) and report app errors to support.
  useEffect(() => {
    if (!pathname.startsWith("/help")) {
      try {
        window.sessionStorage.setItem("mc:lastPage", pathname);
      } catch {
        /* private mode */
      }
    }
  }, [pathname]);
  useEffect(() => {
    if (!restaurantId) return;
    const report = (message: string, detail: string) => {
      if (!message || /ResizeObserver|Script error|Load failed|NetworkError|Failed to fetch/i.test(message)) return;
      supabase
        .rpc("log_client_error", { p_rid: restaurantId, p_page: window.location.pathname, p_message: message.slice(0, 500), p_detail: detail.slice(0, 3000), p_agent: navigator.userAgent })
        .then(() => undefined, () => undefined);
    };
    const onError = (e: ErrorEvent) => report(e.message, e.error?.stack ?? `${e.filename}:${e.lineno}`);
    const onRejection = (e: PromiseRejectionEvent) => {
      const r = e.reason as { message?: string; stack?: string } | string | undefined;
      report(typeof r === "string" ? r : (r?.message ?? ""), typeof r === "string" ? "" : (r?.stack ?? ""));
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, [restaurantId, supabase]);

  // Guest orders and waiter calls from table QR codes: count for the menu badge, ring on new ones.
  const [qrWaiting, setQrWaiting] = useState(0);
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const qrOn = state.kind === "ready" && qrOrderingOn(state.restaurant, state.settings);
  useEffect(() => {
    if (!restaurantId || !qrOn) return;
    const count = async () => {
      const [{ count: a }, { count: b }] = await Promise.all([
        supabase.from("qr_orders").select("id", { count: "exact", head: true }).eq("restaurant_id", restaurantId).eq("status", "pending"),
        supabase.from("qr_calls").select("id", { count: "exact", head: true }).eq("restaurant_id", restaurantId).is("done_at", null).gt("created_at", new Date(Date.now() - 30 * 60_000).toISOString()),
      ]);
      setQrWaiting((a ?? 0) + (b ?? 0));
    };
    count();
    const ring = (text: string) => {
      count();
      if (window.location.pathname.startsWith("/qr-orders")) return; // that page rings itself
      toastRef.current(text);
      try {
        navigator.vibrate?.([150, 80, 150]);
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
        [880, 660].forEach((f, i) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.frequency.value = f;
          const t = ctx.currentTime + i * 0.2;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
          o.connect(g).connect(ctx.destination);
          o.start(t);
          o.stop(t + 0.4);
        });
      } catch {
        /* no sound */
      }
    };
    const channel = supabase
      .channel("qr-waiting")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "qr_orders", filter: `restaurant_id=eq.${restaurantId}` }, (p: { new: Record<string, unknown> }) => {
        if ((p.new as { status: string }).status === "pending") ring("New order from a table. Open Table orders.");
        else count();
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "qr_calls", filter: `restaurant_id=eq.${restaurantId}` }, () => ring("A table is calling a waiter."))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "qr_orders", filter: `restaurant_id=eq.${restaurantId}` }, () => count())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "qr_calls", filter: `restaurant_id=eq.${restaurantId}` }, () => count())
      .subscribe();
    const id = window.setInterval(count, 60_000);
    return () => {
      window.clearInterval(id);
      supabase.removeChannel(channel);
    };
  }, [restaurantId, qrOn, supabase]);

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
    if (state.kind !== "ready") return;
    // Clinics have their own screens; the shop home and POS are not used there.
    if (state.restaurant.business_type === "clinic" && (pathname === "/home" || pathname.startsWith("/pos"))) {
      const has = (p: Perm) => state.role === "owner" || state.perms.includes(p);
      router.replace(has("billing") || has("settle") || has("clinical") ? "/clinic/queue" : has("prescribe") ? "/clinic/doctor" : "/more");
      return;
    }
    if (state.role === "owner") return;
    const has = (p: Perm) => state.perms.includes(p);
    if (pathname === "/home" && !has("reports")) {
      router.replace(has("billing") ? "/pos" : has("kitchen") ? "/kitchen" : has("settle") ? "/held" : "/more");
      return;
    }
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
      supportUnread,
      updateSettings: async (patch) => {
        const { error } = await supabase
          .from("restaurant_settings")
          .update(patch)
          .eq("restaurant_id", state.restaurant.id);
        if (error) throw error;
        setState((s) => (s.kind === "ready" ? { ...s, settings: { ...s.settings, ...patch } } : s));
      },
    };
  }, [state, supabase, load, supportUnread]);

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
  if (state.kind === "password") {
    return <ForcePasswordChange onDone={load} />;
  }
  if (state.kind === "onboarding") {
    return <Onboarding email={state.email} onDone={load} onSignOut={signOut} />;
  }

  const can = (p: Perm) => state.role === "owner" || state.perms.includes(p);
  const isOwner = state.role === "owner";
  const { items: nav, phoneTabs, allowed, firstPage } = navFor({ restaurant: state.restaurant, settings: state.settings, can, isOwner, openBills, supportUnread, qrWaiting });
  const pathAllowed = allowed(pathname);
  const tabs = phoneTabs.map((h) => nav.find((n) => n.href === h)!).filter(Boolean);

  return (
    <StaffContext.Provider value={ctx}>
      <AlertsProvider>
      <div className="min-h-screen bg-sand md:flex">
        <SideBar nav={nav} firstPage={firstPage} onSignOut={signOut} groupLabels={state.restaurant.business_type === "retail" ? SHOP_GROUP_LABEL : undefined} />

        <div className="flex-1 min-w-0 pb-[var(--tabbar-space)] md:pt-3">
          <PlanBanner restaurant={state.restaurant} support={support} isOwner={isOwner} />
          {pathAllowed ? children : <NotAvailable to={firstPage} />}
        </div>

        <PhoneNav tabs={tabs} billHref={nav.some((n) => n.href === "/pos") ? "/pos" : undefined} moreBadge={tabs.some((t) => t.href === "/help") ? 0 : supportUnread} />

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
      </AlertsProvider>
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
      <form onSubmit={create} className="w-full max-w-md bg-white rounded-[24px] p-6 flex flex-col gap-4">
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
      : `Your plan expired on ${until.toLocaleDateString("en-IN")}. Billing is locked; your data is safe. Renew in Plan and billing.`;
  } else if (restaurant.status === "trial" && until) {
    tone = daysLeft <= 3 ? "bg-amber-400 text-ink" : "bg-brand-soft text-ink border-b border-brand-line";
    text = `Free trial: ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left.${isOwner ? ` Choose a plan in Plan and billing to continue after the trial.` : ""}`;
  } else if (until && daysLeft <= 7 && isOwner) {
    tone = "bg-amber-400 text-ink";
    text = `Your plan ends in ${daysLeft} ${daysLeft === 1 ? "day" : "days"} (${until.toLocaleDateString("en-IN")}). Renew in Plan and billing.`;
  }
  if (!text) return null;
  return (
    <div role="status" className={`no-print px-4 py-2.5 text-sm font-medium ${tone}`}>
      {text}
      {isOwner && restaurant.status !== "suspended" ? (
        <Link href="/plan" className="block sm:inline sm:ml-2 font-bold underline">Pay now in Plan and billing</Link>
      ) : (
        contact && <span className="block sm:inline sm:ml-2 font-semibold">{contact}</span>
      )}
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
