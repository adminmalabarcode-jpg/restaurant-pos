"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { BellRing, Check, ChevronLeft, Minus, Plus, Search, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { loadRazorpay } from "@/lib/billing";

type Item = { id: string; name: string; description: string | null; price: number; is_veg: boolean | null; image_url: string | null; category_id: string | null };
type Menu = {
  error?: string;
  restaurant: { name: string; logo_url: string | null; brand_color: string | null; country: string | null };
  table: string;
  mode: "counter" | "first" | "choice";
  call_waiter: boolean;
  show_images: boolean;
  prices_include_tax: boolean;
  categories: { id: string; name: string }[];
  items: Item[];
};
type Stage = "unpaid" | "sent" | "confirmed" | "cooking" | "ready" | "served" | "rejected";
type Status = {
  stage: Stage;
  items: { name: string; qty: number; price: number }[];
  total: number;
  table: string;
  restaurant: string;
  token: number | null;
  reason: string;
  created_at: string;
  decided_at: string | null;
  ready_at: string | null;
  pay?: "counter" | "online";
  paid?: number | null;
};
type Checkout = { key: string; keyId: string; orderId: string; amount: number; currency: string; name: string; description: string; test: boolean };
type RzpCtor = new (o: Record<string, unknown>) => { open: () => void; on: (e: string, cb: (r: { error?: { description?: string } }) => void) => void };

const STEPS: { key: Stage; label: string; sub: string }[] = [
  { key: "sent", label: "Order sent", sub: "Waiting for the waiter" },
  { key: "confirmed", label: "Confirmed", sub: "Sent to the kitchen" },
  { key: "cooking", label: "Cooking", sub: "Being made fresh" },
  { key: "ready", label: "Ready", sub: "On its way to you" },
  { key: "served", label: "Served", sub: "Enjoy your meal" },
];
const ORDER: Stage[] = ["sent", "confirmed", "cooking", "ready", "served"];
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "");

function useMoney(country: string | null | undefined) {
  return useMemo(() => {
    const f = new Intl.NumberFormat(country === "AE" ? "en-AE" : "en-IN", { style: "currency", currency: country === "AE" ? "AED" : "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });
    return (n: number) => f.format(Number(n || 0));
  }, [country]);
}

/** A short chime and a buzz when the food is ready (needs one tap on the page first, which ordering gives). */
function celebrate() {
  try {
    navigator.vibrate?.([200, 100, 200, 100, 400]);
  } catch {
    /* no vibration */
  }
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [660, 880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      const t = ctx.currentTime + i * 0.18;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.2, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.55);
    });
  } catch {
    /* no sound */
  }
}

export default function GuestTablePage() {
  const supabase = supabaseBrowser();
  const { token } = useParams<{ token: string }>();
  const storeKey = `mc:qr:${token}`;
  const [menu, setMenu] = useState<Menu | null>(null);
  const [error, setError] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cat, setCat] = useState<string>("all");
  const [q, setQ] = useState("");
  const [view, setView] = useState<"menu" | "cart" | "status">("menu");
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [keys, setKeys] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<Record<string, Status>>({});
  const [party, setParty] = useState<Status | null>(null);
  const [called, setCalled] = useState(false);
  const [payHow, setPayHow] = useState<"online" | "counter">("online");
  const [testPay, setTestPay] = useState(false);
  const seenReady = useRef<Set<string>>(new Set());

  const money = useMoney(menu?.restaurant.country);
  const accent = menu?.restaurant.brand_color || "#C2410C";

  useEffect(() => {
    supabase.rpc("qr_menu", { p_token: token }).then(({ data, error: e }) => {
      if (e) return setError("Could not open the menu. Check the internet and scan again.");
      const m = data as Menu;
      if (m?.error) return setError(m.error);
      setMenu(m);
    });
    try {
      const saved = JSON.parse(window.localStorage.getItem(storeKey) || "[]") as { k: string; at: number }[];
      const fresh = saved.filter((x) => Date.now() - x.at < 6 * 3600_000);
      setKeys(fresh.map((x) => x.k));
      if (fresh.length) setView("status");
      const seen = JSON.parse(window.localStorage.getItem(`${storeKey}:seen`) || "[]") as string[];
      seenReady.current = new Set(seen);
    } catch {
      /* private mode */
    }
  }, [supabase, token, storeKey]);

  const poll = useCallback(async () => {
    if (!keys.length) return;
    const out: Record<string, Status> = {};
    await Promise.all(
      keys.map(async (k) => {
        let { data } = await supabase.rpc("qr_status", { p_key: k });
        if ((data as Status | null)?.stage === "unpaid" && Date.now() - new Date((data as Status).created_at).getTime() < 30 * 60_000) {
          const r = await fetch("/api/qr/pay/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: k }) }).then((x) => x.json()).catch(() => null);
          if (r?.status && r.status !== "unpaid") ({ data } = await supabase.rpc("qr_status", { p_key: k }));
        }
        if (data) out[k] = data as Status;
      }),
    );
    setStatuses(out);
    for (const [k, s] of Object.entries(out)) {
      if ((s.stage === "ready" || s.stage === "served") && !seenReady.current.has(k)) {
        seenReady.current.add(k);
        try {
          window.localStorage.setItem(`${storeKey}:seen`, JSON.stringify([...seenReady.current]));
        } catch {
          /* private mode */
        }
        if (s.stage === "ready") {
          setParty(s);
          celebrate();
        }
      }
    }
  }, [keys, supabase, storeKey]);

  useEffect(() => {
    poll();
    if (!keys.length) return;
    const id = window.setInterval(poll, 5000);
    const vis = () => document.visibilityState === "visible" && poll();
    document.addEventListener("visibilitychange", vis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [poll, keys.length]);

  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (menu?.items ?? []).filter((i) => (cat === "all" || i.category_id === cat) && (!s || i.name.toLowerCase().includes(s)));
  }, [menu, cat, q]);
  const byId = useMemo(() => new Map((menu?.items ?? []).map((i) => [i.id, i])), [menu]);
  const lines = Object.entries(cart).filter(([, n]) => n > 0).map(([id, n]) => ({ item: byId.get(id)!, qty: n })).filter((l) => l.item);
  const count = lines.reduce((a, l) => a + l.qty, 0);
  const total = lines.reduce((a, l) => a + l.qty * Number(l.item.price), 0);
  const add = (id: string, d: number) => setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(50, (c[id] || 0) + d)) }));

  const remember = (k: string) => {
    setKeys((ks) => (ks.includes(k) ? ks : [k, ...ks]));
    try {
      const saved = JSON.parse(window.localStorage.getItem(storeKey) || "[]") as { k: string; at: number }[];
      if (!saved.some((x) => x.k === k)) window.localStorage.setItem(storeKey, JSON.stringify([{ k, at: Date.now() }, ...saved].slice(0, 10)));
    } catch {
      /* private mode */
    }
  };

  async function openCheckout(c: Checkout) {
    setTestPay(c.test);
    const ok = await loadRazorpay();
    const R = (window as unknown as { Razorpay?: RzpCtor }).Razorpay;
    if (!ok || !R) {
      setMsg("Could not open the payment window. Check the internet and tap Pay now again.");
      return;
    }
    const rzp = new R({
      key: c.keyId,
      order_id: c.orderId,
      amount: c.amount,
      currency: c.currency,
      name: c.name,
      description: c.description,
      theme: { color: accent },
      handler: async (r: Record<string, string>) => {
        setBusy(true);
        const res = await fetch("/api/qr/pay/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: c.key, ...r }) })
          .then((x) => x.json())
          .catch(() => ({ error: "Checking your payment…" }));
        setBusy(false);
        if (res.error) setMsg(res.error);
        poll();
      },
      modal: { ondismiss: () => poll() },
    });
    rzp.on("payment.failed", (e) => setMsg(e.error?.description || "Payment failed. No money was taken. Tap Pay now to try again."));
    rzp.open();
  }

  async function payOnline() {
    setBusy(true);
    setMsg("");
    const res = await fetch("/api/qr/pay/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, items: lines.map((l) => ({ menu_item_id: l.item.id, qty: l.qty })), note, name }),
    })
      .then((x) => x.json())
      .catch(() => ({ error: "Check the internet and try again." }));
    setBusy(false);
    if (res.key) {
      remember(res.key);
      setCart({});
      setNote("");
      setView("status");
    }
    if (res.error) return setMsg(res.error);
    openCheckout(res as Checkout);
  }

  async function payAgain(k: string) {
    setBusy(true);
    setMsg("");
    const res = await fetch("/api/qr/pay/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: k }) })
      .then((x) => x.json())
      .catch(() => ({ error: "Check the internet and try again." }));
    setBusy(false);
    if (res.error) return setMsg(res.error);
    if (res.status) return poll();
    openCheckout(res as Checkout);
  }

  const online = menu?.mode === "first" || (menu?.mode === "choice" && payHow === "online");

  async function place() {
    if (online) return payOnline();
    setBusy(true);
    setMsg("");
    const { data, error: e } = await supabase.rpc("qr_place", {
      p_token: token,
      p_items: lines.map((l) => ({ menu_item_id: l.item.id, qty: l.qty })),
      p_note: note,
      p_name: name,
    });
    setBusy(false);
    if (e) return setMsg(e.message);
    remember((data as { key: string }).key);
    setCart({});
    setNote("");
    setView("status");
  }

  async function callWaiter() {
    const { error: e } = await supabase.rpc("qr_call", { p_token: token });
    if (e) return setMsg(e.message);
    setCalled(true);
    window.setTimeout(() => setCalled(false), 120_000);
  }

  if (error) {
    return (
      <main className="min-h-dvh grid place-items-center bg-[#161616] text-[#f4f2ee] p-8 text-center">
        <div className="flex flex-col gap-3 max-w-sm">
          <h1 className="text-2xl font-extrabold">Sorry!</h1>
          <p className="opacity-80">{error}</p>
        </div>
      </main>
    );
  }
  if (!menu) {
    return <main className="min-h-dvh grid place-items-center bg-sand text-muted">Opening the menu…</main>;
  }

  const ordered = keys.map((k) => ({ k, s: statuses[k] })).filter((x) => x.s);

  return (
    <main className="min-h-dvh bg-sand text-ink max-w-xl mx-auto relative">
      <header className="bg-[#161616] text-[#f4f2ee] px-5 pt-5 pb-4 flex flex-col gap-3">
        <div className="flex items-center gap-3">
          {menu.restaurant.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={menu.restaurant.logo_url} alt="" className="size-11 rounded-2xl object-cover bg-white" />
          ) : (
            <span className="size-11 rounded-2xl grid place-items-center font-extrabold text-white" style={{ background: accent }}>
              {menu.restaurant.name.slice(0, 2).toUpperCase()}
            </span>
          )}
          <div className="flex-1 min-w-0">
            <h1 className="font-extrabold text-lg truncate">{menu.restaurant.name}</h1>
            <p className="text-[13px] opacity-75">You are at Table {menu.table}</p>
          </div>
          {menu.call_waiter && (
            <button onClick={callWaiter} disabled={called} className="h-10 px-3.5 rounded-full bg-white/15 text-[13px] font-bold inline-flex items-center gap-1.5 disabled:opacity-60">
              <BellRing size={15} aria-hidden /> {called ? "Coming" : "Call waiter"}
            </button>
          )}
        </div>
        {view === "menu" && (
          <label className="flex items-center gap-2.5 bg-white/10 rounded-2xl h-11 px-3.5">
            <Search size={16} aria-hidden />
            <span className="sr-only">Search the menu</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dishes" className="flex-1 bg-transparent outline-none text-sm placeholder:text-white/60" />
          </label>
        )}
        {view !== "menu" && (
          <button onClick={() => setView("menu")} className="self-start h-9 pl-1 pr-3 rounded-full text-sm font-semibold inline-flex items-center gap-1 opacity-90">
            <ChevronLeft size={18} aria-hidden /> Menu
          </button>
        )}
      </header>

      {msg && (
        <p role="alert" className="mx-4 mt-3 rounded-2xl bg-[#FDECEA] text-[#B42318] px-4 py-3 text-sm font-semibold flex gap-2">
          <span className="flex-1">{msg}</span>
          <button onClick={() => setMsg("")} aria-label="Close" className="shrink-0">
            <X size={16} />
          </button>
        </p>
      )}

      {view === "menu" && (
        <>
          {ordered.length > 0 && (
            <button onClick={() => setView("status")} className="mx-4 mt-3 w-[calc(100%-2rem)] rounded-2xl bg-white px-4 py-3 flex items-center gap-3 text-left">
              <span className="size-2.5 rounded-full animate-pulse" style={{ background: accent }} aria-hidden />
              <span className="flex-1 text-sm font-semibold">Your order: {ordered[0]!.s.stage === "unpaid" ? "payment not finished" : ordered[0]!.s.stage === "rejected" ? "not taken" : (STEPS.find((x) => x.key === ordered[0]!.s.stage)?.label ?? "Sent")}</span>
              <span className="text-sm font-bold" style={{ color: accent }}>See</span>
            </button>
          )}
          <nav aria-label="Categories" className="flex gap-2 px-4 pt-3 pb-1 overflow-x-auto">
            {[{ id: "all", name: "All" }, ...menu.categories].map((c) => (
              <button
                key={c.id}
                onClick={() => setCat(c.id)}
                aria-pressed={cat === c.id}
                className={`h-10 px-4 rounded-full text-[13px] font-bold whitespace-nowrap ${cat === c.id ? "bg-ink text-white" : "bg-white"}`}
              >
                {c.name}
              </button>
            ))}
          </nav>
          <ul className="px-4 pt-2 pb-32 flex flex-col gap-2.5">
            {items.map((i) => {
              const n = cart[i.id] || 0;
              return (
                <li key={i.id} className="bg-white rounded-[20px] p-3 flex gap-3 items-center">
                  {menu.show_images && i.image_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={i.image_url} alt="" className="size-[72px] rounded-2xl object-cover shrink-0" loading="lazy" />
                  )}
                  <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span className="flex items-center gap-1.5">
                      {i.is_veg !== null && (
                        <span aria-label={i.is_veg ? "Vegetarian" : "Non-vegetarian"} className={`size-3 rounded-[3px] border-[1.5px] grid place-items-center shrink-0 ${i.is_veg ? "border-veg" : "border-nonveg"}`}>
                          <span className={`size-1.5 rounded-full ${i.is_veg ? "bg-veg" : "bg-nonveg"}`} />
                        </span>
                      )}
                      <span className="font-bold text-[15px]">{i.name}</span>
                    </span>
                    {i.description && <span className="text-xs text-muted leading-snug line-clamp-2">{i.description}</span>}
                    <span className="font-extrabold text-[15px] mt-0.5">{money(i.price)}</span>
                  </div>
                  {n > 0 ? (
                    <div className="flex items-center rounded-full text-white shrink-0" style={{ background: accent }}>
                      <button onClick={() => add(i.id, -1)} aria-label={`One less ${i.name}`} className="w-9 h-10 grid place-items-center">
                        <Minus size={16} />
                      </button>
                      <span className="min-w-4 text-center font-extrabold" aria-live="polite">{n}</span>
                      <button onClick={() => add(i.id, 1)} aria-label={`One more ${i.name}`} className="w-9 h-10 grid place-items-center">
                        <Plus size={16} />
                      </button>
                    </div>
                  ) : (
                    <button onClick={() => add(i.id, 1)} className="h-10 px-5 rounded-full border-[1.5px] bg-white font-extrabold text-sm shrink-0" style={{ borderColor: accent, color: accent }}>
                      Add
                    </button>
                  )}
                </li>
              );
            })}
            {items.length === 0 && <li className="text-center text-muted py-10">Nothing here.</li>}
            <li className="text-xs text-muted px-1">{menu.prices_include_tax ? "Prices include tax." : "Tax is added to the bill."}</li>
          </ul>
          {count > 0 && (
            <div className="fixed bottom-4 inset-x-0 px-3 max-w-xl mx-auto">
              <button onClick={() => setView("cart")} className="w-full h-[60px] rounded-[20px] bg-ink text-white flex items-center gap-3 pl-5 pr-2 shadow-[0_12px_32px_rgba(20,20,20,.25)]">
                <span className="flex-1 flex flex-col text-left">
                  <span className="text-xs opacity-70">{count} {count === 1 ? "item" : "items"}</span>
                  <span className="font-extrabold text-[17px]">{money(total)}</span>
                </span>
                <span className="h-11 px-5 rounded-[14px] grid place-items-center font-extrabold text-sm" style={{ background: accent }}>
                  View order
                </span>
              </button>
            </div>
          )}
        </>
      )}

      {view === "cart" && (
        <section className="p-4 flex flex-col gap-3 pb-8" aria-label="Your order">
          <h2 className="text-xl font-extrabold px-1">Your order</h2>
          {lines.length === 0 ? (
            <p className="bg-white rounded-[20px] p-6 text-center text-muted">Nothing added yet.</p>
          ) : (
            <ul className="bg-white rounded-[20px] px-4 divide-y divide-line">
              {lines.map((l) => (
                <li key={l.item.id} className="flex items-center gap-3 py-3">
                  <span className="flex-1 font-semibold">{l.item.name}</span>
                  <span className="flex items-center rounded-full bg-sand">
                    <button onClick={() => add(l.item.id, -1)} aria-label={`One less ${l.item.name}`} className="w-9 h-9 grid place-items-center">
                      <Minus size={14} />
                    </button>
                    <span className="min-w-4 text-center font-bold">{l.qty}</span>
                    <button onClick={() => add(l.item.id, 1)} aria-label={`One more ${l.item.name}`} className="w-9 h-9 grid place-items-center">
                      <Plus size={14} />
                    </button>
                  </span>
                  <span className="w-20 text-right font-bold">{money(l.qty * Number(l.item.price))}</span>
                </li>
              ))}
            </ul>
          )}
          <label className="bg-white rounded-[20px] p-4 flex flex-col gap-1.5 text-[13px] font-bold">
            Note for the kitchen
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} rows={2} placeholder="Less spicy, no onion…" className="bg-sand rounded-xl px-3 py-2.5 font-normal text-sm resize-none outline-none" />
          </label>
          <label className="bg-white rounded-[20px] p-4 flex flex-col gap-1.5 text-[13px] font-bold">
            Your name (optional)
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="So we can call you" className="h-11 bg-sand rounded-xl px-3 font-normal text-sm outline-none" />
          </label>
          <div className="flex justify-between bg-white rounded-[20px] px-4 py-3.5 font-extrabold text-lg">
            <span>Total</span>
            <span>{money(total)}</span>
          </div>
          {menu.mode === "choice" && (
            <fieldset className="bg-white rounded-[20px] p-4 flex flex-col gap-2">
              <legend className="sr-only">How do you want to pay?</legend>
              <span className="text-[13px] font-bold">How do you want to pay?</span>
              {(
                [
                  ["online", "Pay now", "UPI or card. Goes straight to the kitchen."],
                  ["counter", "Pay at the counter", "After your meal. Cash, UPI or card."],
                ] as const
              ).map(([id, t, d]) => (
                <label key={id} className={`flex gap-3 rounded-2xl border-[1.5px] px-3.5 py-3 cursor-pointer ${payHow === id ? "bg-brand-soft" : "border-line"}`} style={payHow === id ? { borderColor: accent } : undefined}>
                  <input type="radio" name="pay-how" checked={payHow === id} onChange={() => setPayHow(id)} className="mt-1" style={{ accentColor: accent }} />
                  <span className="flex flex-col">
                    <span className="font-bold text-[15px]">{t}</span>
                    <span className="text-xs text-muted">{d}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <p className="rounded-2xl bg-brand-soft text-[#7c2d12] px-4 py-3 text-[13px]">
            {online
              ? `Pay by UPI or card. ${menu.prices_include_tax ? "" : "Tax and charges are added on the payment screen. "}Your order goes to the kitchen as soon as you pay.`
              : "Pay at the counter or to your waiter after your meal. Cash, UPI or card."}
          </p>
          <button onClick={place} disabled={busy || lines.length === 0} className="h-[58px] rounded-[18px] text-white font-extrabold text-base disabled:opacity-50" style={{ background: accent }}>
            {busy ? (online ? "Opening payment…" : "Sending…") : online ? `Pay ${menu.prices_include_tax ? money(total) : "now"}` : `Place order · ${money(total)}`}
          </button>
        </section>
      )}

      {view === "status" && (
        <section className="p-4 flex flex-col gap-3 pb-8" aria-label="Your orders" aria-live="polite">
          {testPay && <p className="rounded-2xl bg-[#FFF4E5] px-4 py-3 text-[13px]"><strong>Test mode:</strong> no real money. Pay with UPI ID success@razorpay.</p>}
          {ordered.length === 0 && <p className="bg-white rounded-[20px] p-6 text-center text-muted">Loading your order…</p>}
          {ordered.map(({ k, s }) => {
            const at = ORDER.indexOf(s.stage);
            return (
              <article key={k} className="bg-white rounded-[24px] p-4 flex flex-col gap-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-lg font-extrabold">
                    {s.stage === "unpaid" ? "Payment not finished" : s.stage === "rejected" ? "Order not taken" : s.stage === "ready" ? "Your food is ready!" : s.stage === "served" ? "Served. Enjoy!" : "Order on its way"}
                  </h2>
                  <span className="text-xs text-muted">{time(s.created_at)}</span>
                </div>
                {s.stage === "unpaid" ? (
                  <div className="flex flex-col gap-2">
                    <p className="text-sm text-muted">Your order is saved but not sent to the kitchen yet. If money was already taken, it will go through in a minute.</p>
                    {Date.now() - new Date(s.created_at).getTime() < 30 * 60_000 ? (
                      <button onClick={() => payAgain(k)} disabled={busy} className="h-12 rounded-2xl text-white font-extrabold disabled:opacity-50" style={{ background: accent }}>
                        {busy ? "Opening…" : `Pay now · ${money(s.total)}`}
                      </button>
                    ) : (
                      <p className="text-sm font-semibold">This order has expired. Please order again.</p>
                    )}
                  </div>
                ) : s.stage === "rejected" ? (
                  <p className="text-sm text-[#B42318]">{s.reason || "The restaurant could not take this order. Please ask a waiter."}</p>
                ) : (
                  <ol className="flex flex-col">
                    {STEPS.map((st, i) => {
                      const done = i < at || s.stage === "served";
                      const now = i === at && s.stage !== "served";
                      return (
                        <li key={st.key} className="flex gap-3">
                          <span className="flex flex-col items-center">
                            <span
                              className={`size-7 rounded-full grid place-items-center text-xs font-extrabold ${done ? "bg-ok text-white" : now ? "text-white" : "bg-track text-muted"} ${now ? "animate-pulse" : ""}`}
                              style={now ? { background: accent } : undefined}
                            >
                              {done ? <Check size={14} aria-label="Done" /> : i + 1}
                            </span>
                            {i < STEPS.length - 1 && <span className={`w-0.5 flex-1 min-h-4 ${done ? "bg-ok" : "bg-track"}`} />}
                          </span>
                          <span className="pb-3">
                            <span className={`block font-bold text-[15px] ${i > at && s.stage !== "served" ? "text-muted" : ""}`}>{st.label}</span>
                            <span className="block text-xs text-muted">{st.sub}</span>
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}
                <ul className="text-sm flex flex-col gap-1 border-t border-line pt-3">
                  {s.items.map((x, i) => (
                    <li key={i} className="flex justify-between">
                      <span>
                        {x.name} × {x.qty}
                      </span>
                      <span>{money(x.qty * x.price)}</span>
                    </li>
                  ))}
                  <li className="flex justify-between font-extrabold pt-1">
                    <span>{s.pay === "online" ? (s.paid ? "Paid online ✓" : "To pay (with tax)") : "Total"}</span>
                    <span>{money(s.paid ?? s.total)}</span>
                  </li>
                </ul>
              </article>
            );
          })}
          <button onClick={() => setView("menu")} className="h-[52px] rounded-2xl bg-ink text-white font-extrabold">
            Order more
          </button>
        </section>
      )}

      {party && <ReadyCelebration status={party} accent={accent} onClose={() => setParty(null)} />}
    </main>
  );
}

const BITS = Array.from({ length: 18 }, (_, i) => ({
  left: `${(i * 5.7 + 3) % 100}%`,
  color: ["#f97316", "#fde68a", "#22c55e", "#60a5fa", "#f472b6", "#ffffff"][i % 6],
  delay: `${(i * 0.21).toFixed(2)}s`,
}));

function ReadyCelebration({ status, accent, onClose }: { status: Status; accent: string; onClose: () => void }) {
  const what = status.items.map((x) => `${x.qty} ${x.name}`).join(", ");
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="ready-h" className="fixed inset-0 z-50 bg-[#161616] text-[#f4f2ee] flex flex-col items-center overflow-hidden">
      <style>{`
@keyframes mcLid{0%,20%{transform:translateY(0) rotate(0)}45%{transform:translateY(-70px) rotate(-14deg)}70%,100%{transform:translateY(-58px) rotate(-10deg)}}
@keyframes mcSteam{0%{opacity:0;transform:translateY(10px) scaleY(.6)}40%{opacity:.9}100%{opacity:0;transform:translateY(-46px) scaleY(1.2)}}
@keyframes mcPop{0%{transform:scale(.6);opacity:0}60%{transform:scale(1.08);opacity:1}100%{transform:scale(1)}}
@keyframes mcFall{0%{transform:translateY(-40px) rotate(0);opacity:0}10%{opacity:1}100%{transform:translateY(110vh) rotate(540deg);opacity:.9}}
@keyframes mcRing{0%,100%{transform:rotate(0)}20%{transform:rotate(-14deg)}40%{transform:rotate(12deg)}60%{transform:rotate(-8deg)}80%{transform:rotate(5deg)}}
.mc-lid{animation:mcLid 2.4s cubic-bezier(.3,1.4,.5,1) infinite alternate;transform-origin:30% 100%}
.mc-st{animation:mcSteam 1.8s ease-out infinite}
.mc-pop{animation:mcPop .7s cubic-bezier(.3,1.5,.5,1) both}
.mc-bit{position:absolute;top:0;width:10px;height:16px;border-radius:3px;animation:mcFall 3.2s linear infinite}
.mc-bell{animation:mcRing 1.2s ease-in-out infinite;transform-origin:50% 10%}
@media (prefers-reduced-motion: reduce){.mc-lid,.mc-st,.mc-bit,.mc-bell,.mc-pop{animation:none}}
`}</style>
      <div aria-hidden="true">
        {BITS.map((b, i) => (
          <span key={i} className="mc-bit" style={{ left: b.left, background: b.color, animationDelay: b.delay }} />
        ))}
      </div>
      <p className="mt-10 text-[13px] opacity-75">
        {status.restaurant} · Table {status.table}
      </p>
      <div role="img" aria-label="A plate with its lid lifting and steam rising" className="relative w-60 h-[230px] mt-8">
        <div className="absolute left-1/2 top-[58px] -ml-[60px] w-[120px] h-[70px]">
          {[18, 55, 92].map((x, i) => (
            <span key={x} className="mc-st absolute bottom-0 w-2.5 rounded-full bg-white/55" style={{ left: x, height: 44 + (i === 1 ? 10 : 0), animationDelay: `${0.2 + i * 0.45}s` }} />
          ))}
        </div>
        <div className="absolute left-[30px] right-[30px] top-[128px] h-10 rounded-[50%] bg-[#f97316]" />
        <div className="absolute left-[62px] right-[62px] top-[118px] h-[26px] rounded-[50%_50%_40%_40%] bg-[#fde68a]" />
        <div className="mc-lid absolute left-11 right-11 top-[50px] h-[86px]">
          <div className="absolute inset-x-0 bottom-0 top-3.5 rounded-t-[120px] rounded-b-[10px] bg-gradient-to-b from-[#e5e5e0] to-[#a8a8a0]" />
          <div className="absolute left-1/2 top-0 -ml-3 w-6 h-[18px] rounded-t-xl rounded-b bg-[#d6d6d0]" />
        </div>
      </div>
      <div className="mc-pop text-center px-7 flex flex-col gap-2.5">
        <span className="self-center inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#f97316]/20 text-[#fdba74] text-[13px] font-extrabold">
          <BellRing size={16} className="mc-bell" aria-hidden /> Ding!{status.token ? ` Token ${status.token}` : ""}
        </span>
        <h2 id="ready-h" className="text-[34px] leading-tight font-extrabold tracking-tight">
          Your food is ready!
        </h2>
        <p className="text-base leading-relaxed opacity-85">{what} {status.items.length === 1 && status.items[0]!.qty === 1 ? "is" : "are"} on the way to your table.</p>
      </div>
      <div className="mt-auto w-full max-w-xl px-5 pb-7">
        <button onClick={onClose} autoFocus className="w-full h-14 rounded-[18px] text-white font-extrabold text-base" style={{ background: accent }}>
          Yay, got it
        </button>
      </div>
    </div>
  );
}
