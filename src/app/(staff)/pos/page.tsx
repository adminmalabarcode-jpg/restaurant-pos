"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { loc, normPhone } from "@/lib/locale";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ChevronRight, KeyRound, Minus, Plus, Search, StickyNote, Trash2, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money } from "@/lib/format";
import type { Appointment, ClientOffer, Stylist, PriceLevel, CartLine, Category, DiningArea, DiningTable, MenuItem, Order, OrderItem, OrderType } from "@/lib/types";
import { PRICE_LEVELS, enabledOrderTypes, fmtQty, orderTypeLabel, priceAt, termsOf } from "@/lib/business";
import { MenuCard } from "@/components/pos/MenuCard";
import { sendClientPin } from "@/components/salon/ClientLoginCard";
import { StylistAvatar } from "@/components/salon/StylistAvatar";
import { SettleDialog, type CreditCustomer, type PaymentInput } from "@/components/pos/SettleDialog";
import { useNotify } from "@/components/Notify";
import { usePrintQueue } from "@/components/PrintQueue";
import type { ClientBenefits } from "@/lib/loyalty";

interface Customer {
  name: string;
  phone: string;
  address: string;
  guests: string;
  gstin: string;
}
const EMPTY_CUSTOMER: Customer = { name: "", phone: "", address: "", guests: "", gstin: "" };

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const phoneDigits = (p: string) => p.replace(/[^0-9+]/g, "");

/** Quantity box for items sold by weight or length (2.5 kg, 12.75 sqft). */
function DecimalQty({ value, label, onChange }: { value: number; label: string; onChange: (n: number) => void }) {
  const [text, setText] = useState(fmtQty(value));
  useEffect(() => {
    if (Number(text) !== value) setText(fmtQty(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      aria-label={`Quantity of ${label}`}
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        const t = e.target.value.replace(/[^0-9.]/g, "");
        setText(t);
        const n = Number(t);
        if (t !== "" && !Number.isNaN(n)) onChange(r3(n));
      }}
      onBlur={() => setText(fmtQty(value))}
      className="w-16 min-h-9 text-center font-semibold text-sm outline-none"
    />
  );
}

interface SettleState {
  orderId: string;
  title: string;
  subtotal: number;
  deliveryFee: number;
  taxSum: number;
  gstLabel: string;
  credit?: CreditCustomer | null;
  client?: ClientBenefits | null;
}

function newKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random());
}

function PosScreen() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const params = useSearchParams();
  const { restaurant, settings, can } = useStaff();
  const { toast } = useNotify();
  const canSettle = can("settle");
  const mods = settings.modules;
  const terms = termsOf(restaurant.business_type);
  const typeTabs = enabledOrderTypes(mods);
  const defaultType = typeTabs[0];
  const isRestaurant = restaurant.business_type === "restaurant";
  const { enqueue, frame } = usePrintQueue();

  // Menu data
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [areas, setAreas] = useState<DiningArea[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [loading, setLoading] = useState(true);

  // Current bill
  const [orderId, setOrderId] = useState<string | null>(null);
  const [billNo, setBillNo] = useState<number | null>(null);
  const [orderType, setOrderType] = useState<OrderType>(defaultType);
  const [tableId, setTableId] = useState<string>("");
  const [customer, setCustomer] = useState<Customer>(EMPTY_CUSTOMER);
  const [orderNote, setOrderNote] = useState("");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [noteOpen, setNoteOpen] = useState<Record<string, boolean>>({});
  const [priceLevel, setPriceLevel] = useState<PriceLevel>("retail");
  const [quoteId, setQuoteId] = useState<string | null>(null);
  const [apptId, setApptId] = useState<string | null>(null);
  // Salons: who did each service (for commission).
  const [stylists, setStylists] = useState<Stylist[]>([]);
  const [lineStylist, setLineStylist] = useState<string>("");
  // After payment: offer to send a client login PIN to clients who have none.
  const [pinOffer, setPinOffer] = useState<{ id: string; name: string | null; phone: string } | null>(null);
  const [pinBusy, setPinBusy] = useState(false);

  // UI
  const [cat, setCat] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [settle, setSettle] = useState<SettleState | null>(null);

  // Remind the cashier to open a cash shift before billing.
  const [shiftOpen, setShiftOpen] = useState(true);
  useEffect(() => {
    supabase
      .from("shifts")
      .select("id")
      .eq("restaurant_id", restaurant.id)
      .eq("status", "open")
      .maybeSingle()
      .then(({ data }: { data: { id: string } | null }) => setShiftOpen(Boolean(data)));
  }, [supabase, restaurant.id]);

  useEffect(() => {
    if (!mods.appointments) return;
    supabase
      .from("stylists")
      .select("*")
      .eq("restaurant_id", restaurant.id)
      .eq("active", true)
      .order("sort")
      .order("name")
      .then(({ data }: { data: unknown }) => setStylists((data ?? []) as Stylist[]));
  }, [supabase, restaurant.id, mods.appointments]);

  // ---- Load menu, tables ----
  useEffect(() => {
    let alive = true;
    (async () => {
      const [c, m, a, t] = await Promise.all([
        supabase.from("categories").select("*").eq("restaurant_id", restaurant.id).order("sort"),
        supabase.from("menu_items").select("*").eq("restaurant_id", restaurant.id).order("sort"),
        supabase.from("dining_areas").select("*").eq("restaurant_id", restaurant.id).order("sort"),
        supabase.from("dining_tables").select("*").eq("restaurant_id", restaurant.id).order("sort"),
      ]);
      if (!alive) return;
      const firstError = c.error || m.error || a.error || t.error;
      if (firstError) setError(errorText(firstError));
      setCategories((c.data ?? []) as Category[]);
      setItems(((m.data ?? []) as MenuItem[]).map((i) => ({ ...i, price: Number(i.price) })));
      setAreas((a.data ?? []) as DiningArea[]);
      setTables((t.data ?? []) as DiningTable[]);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [supabase, restaurant.id]);

  const resetBill = useCallback((keepType = true) => {
    setOrderId(null);
    setBillNo(null);
    if (!keepType) setOrderType(defaultType);
    setTableId("");
    setCustomer(EMPTY_CUSTOMER);
    setOrderNote("");
    setLines([]);
    setNoteOpen({});
    setError("");
    setPriceLevel("retail");
    setQuoteId(null);
    setApptId(null);
  }, [defaultType]);

  // ---- Open an existing bill (?order=) or preset a table (?table=) ----
  const paramOrder = params.get("order");
  const paramTable = params.get("table");
  const paramQuote = params.get("quote");
  const paramAppt = params.get("appt");
  useEffect(() => {
    if (paramAppt) {
      // Bill an appointment: its client and services, stylist noted on each line.
      (async () => {
        const { data: a, error: aErr } = await supabase.from("appointments").select("*, stylist:stylists(name)").eq("id", paramAppt).single();
        if (aErr || !a) return setError(errorText(aErr));
        const appt = a as Appointment & { stylist: { name: string } | null };
        if (appt.status === "done" || appt.status === "cancelled") return setError("This appointment is already closed.");
        resetBill();
        setOrderType(typeTabs.includes("takeaway") ? "takeaway" : defaultType);
        setCustomer({ ...EMPTY_CUSTOMER, name: appt.customer_name ?? "", phone: appt.customer_phone ?? "" });
        setApptId(appt.id);
        setLines(appt.services.map((sv) => ({ key: newKey(), menuItemId: sv.menu_item_id, name: sv.name, price: Number(sv.price), qty: 1, note: "", unit: "nos", stylistId: appt.stylist_id })));
        setLineStylist(appt.stylist_id ?? "");
        if (appt.note) setOrderNote(appt.note);
      })();
      return;
    }
    if (paramQuote) {
      // Turn a quotation into a bill: same customer, price level and items.
      (async () => {
        const [{ data: q, error: qErr }, { data: qi }] = await Promise.all([
          supabase.from("quotes").select("*").eq("id", paramQuote).single(),
          supabase.from("quote_items").select("*").eq("quote_id", paramQuote),
        ]);
        if (qErr || !q) return setError(errorText(qErr));
        const quote = q as { id: string; quote_no: number; status: string; customer_name: string | null; customer_phone: string | null; customer_gstin: string | null; site_address: string | null; price_level: PriceLevel; note: string | null };
        if (quote.status === "billed" || quote.status === "cancelled") return setError(`Quotation Q-${quote.quote_no} is already ${quote.status}.`);
        resetBill();
        setOrderType(typeTabs.includes("takeaway") ? "takeaway" : defaultType);
        setCustomer({ ...EMPTY_CUSTOMER, name: quote.customer_name ?? "", phone: quote.customer_phone ?? "", gstin: quote.customer_gstin ?? "", address: quote.site_address ?? "" });
        setOrderNote(quote.note ?? "");
        setPriceLevel(quote.price_level ?? "retail");
        setQuoteId(quote.id);
        setLines(
          ((qi ?? []) as { menu_item_id: string | null; name: string; unit_price: number; qty: number; unit: string }[])
            .filter((i) => i.menu_item_id)
            .map((i) => ({ key: newKey(), menuItemId: i.menu_item_id!, name: i.name, price: Number(i.unit_price), qty: Number(i.qty), note: "", unit: i.unit ?? "nos" })),
        );
        toast(`Quotation Q-${quote.quote_no} loaded. Prices are today's prices.`, "info");
      })();
      return;
    }
    if (paramOrder) {
      (async () => {
        const { data: o, error: oErr } = await supabase.from("orders").select("*").eq("id", paramOrder).single();
        const { data: its, error: iErr } = await supabase.from("order_items").select("*").eq("order_id", paramOrder);
        if (oErr || iErr || !o) {
          setError(errorText(oErr || iErr));
          return;
        }
        const order = o as Order;
        if (order.status === "settled" || order.status === "cancelled") {
          setError(`Bill #${order.bill_no} is already ${order.status}.`);
          return;
        }
        setOrderId(order.id);
        setBillNo(order.bill_no);
        setOrderType(order.order_type);
        setTableId(order.table_id ?? "");
        setCustomer({
          name: order.customer_name ?? "",
          phone: order.customer_phone ?? "",
          address: order.delivery_address ?? "",
          guests: order.guests ? String(order.guests) : "",
          gstin: order.customer_gstin ?? "",
        });
        setOrderNote(order.order_note ?? "");
        setPriceLevel(((order.price_level as PriceLevel) ?? "retail"));
        setLines(
          ((its ?? []) as OrderItem[])
            .filter((i) => i.menu_item_id)
            .map((i) => ({ key: newKey(), menuItemId: i.menu_item_id!, name: i.name, price: Number(i.unit_price), qty: Number(i.qty), note: i.note, unit: i.unit ?? "nos", stylistId: (i as OrderItem & { stylist_id?: string | null }).stylist_id ?? null })),
        );
      })();
    } else if (paramTable) {
      resetBill();
      setOrderType("dine_in");
      setTableId(paramTable);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramOrder, paramTable, paramQuote, paramAppt, supabase, resetBill]);

  // ---- Derived ----
  const catName = useMemo(() => Object.fromEntries(categories.map((c) => [c.id, c.name])), [categories]);
  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (i) =>
        i.is_available &&
        (cat === "all" || i.category_id === cat) &&
        (!q || i.name.toLowerCase().includes(q)),
    );
  }, [items, cat, search]);
  const qtyByItem = useMemo(() => {
    const m: Record<string, number> = {};
    lines.forEach((l) => (m[l.menuItemId] = (m[l.menuItemId] ?? 0) + l.qty));
    return m;
  }, [lines]);

  const itemById = useMemo(() => Object.fromEntries(items.map((i) => [i.id, i])), [items]);
  const rateOf = (menuItemId: string) => {
    const it = itemById[menuItemId];
    if (it?.tax_category && it.tax_category !== "standard") return 0;
    if (restaurant.country === "AE" && !restaurant.vat_registered) return 0;
    const r = it?.tax_rate;
    return r === null || r === undefined ? settings.gst_rate : Number(r);
  };
  const lineAmount = (l: CartLine) => Math.round(l.price * l.qty * 100) / 100;
  const subtotal = lines.reduce((s, l) => s + lineAmount(l), 0);
  // UAE: prices can hold VAT (and fees); otherwise tax and fees go on top. The server has the final figures.
  const incl = settings.prices_include_tax;
  const feePct = (Number(settings.service_charge_pct) || 0) + (Number(settings.municipality_fee_pct) || 0);
  // gift vouchers and other out-of-scope items carry no fees
  const feeOf = (menuItemId: string) => (itemById[menuItemId]?.tax_category === "out_of_scope" ? 0 : feePct);
  const fees = incl
    ? lines.reduce((s, l) => { const fp = feeOf(l.menuItemId); return s + (lineAmount(l) / ((1 + fp / 100) * (1 + rateOf(l.menuItemId) / 100))) * (fp / 100); }, 0)
    : lines.reduce((s, l) => s + (lineAmount(l) * feeOf(l.menuItemId)) / 100, 0);
  const tax = incl
    ? Math.round(lines.reduce((s, l) => { const r = rateOf(l.menuItemId); return s + lineAmount(l) - lineAmount(l) / (1 + r / 100); }, 0) * 100) / 100
    : Math.round(lines.reduce((s, l) => s + lineAmount(l) * (1 + feeOf(l.menuItemId) / 100) * rateOf(l.menuItemId), 0)) / 100;
  const rates = Array.from(new Set(lines.map((l) => rateOf(l.menuItemId))));
  const taxName = loc().taxName;
  const gstLabel = rates.length === 1 ? `${taxName} (${rates[0]}%)` : taxName;
  const deliveryFee = orderType === "delivery" ? settings.delivery_fee : 0;
  const total = incl ? subtotal + deliveryFee : subtotal + Math.round(fees * 100) / 100 + tax + deliveryFee;
  const serverMath = incl || feePct > 0 || restaurant.country === "AE";
  // Whole-number items count by quantity; kg / sq.ft lines count as one item each.
  const itemCount = lines.reduce((s, l) => s + (Number.isInteger(l.qty) ? l.qty : 1), 0);

  // Phones: the bill opens as a full-screen sheet with its buttons pinned to the bottom.
  const [sheetOpen, setSheetOpen] = useState(false);
  const table = tables.find((t) => t.id === tableId);

  // ---- Cart actions ----
  function addItem(item: MenuItem) {
    setLines((ls) => {
      const sid = lineStylist || null;
      const i = ls.findIndex((l) => l.menuItemId === item.id && l.note === "" && (l.stylistId ?? null) === sid);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, qty: r3(l.qty + 1) } : l));
      return [...ls, { key: newKey(), menuItemId: item.id, name: item.name, price: priceAt(item, priceLevel), qty: 1, note: "", unit: item.unit ?? "nos", stylistId: sid }];
    });
  }
  function changeQty(key: string, delta: number) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, qty: r3(l.qty + delta) } : l)).filter((l) => l.qty > 0));
  }
  function setQty(key: string, qty: number) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, qty } : l)));
  }

  // Fill in a returning customer's details from their phone number.
  async function lookupCustomer() {
    const phone = normPhone(customer.phone) ?? phoneDigits(customer.phone);
    if (phone.length < 8) return;
    const { data } = await supabase
      .from("customers")
      .select("name, gstin, address, price_level")
      .eq("restaurant_id", restaurant.id)
      .eq("phone", phone)
      .maybeSingle();
    if (!data) return;
    const c = data as { name: string | null; gstin: string | null; address: string | null; price_level?: PriceLevel };
    if (c.price_level && c.price_level !== "retail" && priceLevel === "retail") {
      changeLevel(c.price_level);
      toast(`${PRICE_LEVELS.find((p) => p.value === c.price_level)?.label} prices for this customer`, "info");
    }
    setCustomer((cur) => ({
      ...cur,
      name: cur.name || c.name || "",
      gstin: cur.gstin || c.gstin || "",
      address: cur.address || c.address || "",
    }));
  }
  function setLineNote(key: string, note: string) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, note } : l)));
  }

  const flash = (msg: string, kind: "ok" | "info" = "ok") => toast(msg, kind);

  // Price level (retail / wholesale / contractor) re-prices every line.
  const hasLevels = items.some((i) => i.wholesale_price !== null && i.wholesale_price !== undefined || i.contractor_price !== null && i.contractor_price !== undefined);
  function changeLevel(level: PriceLevel) {
    setPriceLevel(level);
    setLines((ls) => ls.map((l) => (itemById[l.menuItemId] ? { ...l, price: priceAt(itemById[l.menuItemId], level) } : l)));
  }

  async function saveQuote() {
    const problem = validate();
    if (problem && !problem.startsWith("Choose a table")) return setError(problem);
    setBusy(true);
    const { data, error } = await supabase.rpc("save_quote", {
      p_restaurant: restaurant.id,
      p_quote: null,
      p_customer: { ...customer, price_level: priceLevel },
      p_items: lines.filter((l) => l.qty > 0).map((l) => ({ menu_item_id: l.menuItemId, qty: l.qty })),
      p_note: orderNote,
      p_valid_days: 15,
      p_site: customer.address,
    });
    setBusy(false);
    if (error) return toast(errorText(error), "error");
    const r = data as { quote_id: string; quote_no: number };
    toast(`Quotation Q-${r.quote_no} saved`);
    setSheetOpen(false);
    resetBill();
    router.push(`/quotes/${r.quote_id}`);
  }

  function validate(): string | null {
    if (lines.filter((l) => l.qty > 0).length === 0) return "Add at least one item.";
    for (const l of lines) {
      if (l.qty > 0 && !Number.isInteger(l.qty) && !itemById[l.menuItemId]?.allow_decimal)
        return `${l.name} is sold in whole numbers only.`;
    }
    if (orderType === "dine_in" && !tableId) return "Choose a table for dine-in.";
    if (orderType === "delivery" && (!customer.phone.trim() || !customer.address.trim()))
      return "Enter the customer's phone and address for delivery.";
    return null;
  }

  async function save(status: "open" | "held", sendKot: boolean) {
    const { data, error } = await supabase.rpc("save_order", {
      p_restaurant: restaurant.id,
      p_order_id: orderId,
      p_order_type: orderType,
      p_table_id: orderType === "dine_in" ? tableId : null,
      p_customer: { ...customer, price_level: priceLevel },
      p_note: orderNote,
      p_items: lines.filter((l) => l.qty > 0).map((l) => ({ menu_item_id: l.menuItemId, qty: l.qty, note: l.note.trim(), stylist_id: l.stylistId ?? null })),
      p_status: status,
      p_send_kot: sendKot,
    });
    if (error) throw error;
    const r = data as { order_id: string; bill_no: number; token_no: number; kot_id: string | null; cancel_kot_id: string | null };
    setOrderId(r.order_id);
    setBillNo(r.bill_no);
    if (quoteId) {
      await supabase.rpc("set_quote_status", { p_quote: quoteId, p_status: "billed", p_order: r.order_id });
      setQuoteId(null);
    }
    if (apptId) {
      await supabase.rpc("set_appointment_status", { p_id: apptId, p_status: "done", p_order: r.order_id });
      setApptId(null);
    }
    if (settings.print_kot) {
      if (r.cancel_kot_id) enqueue(`/print/kot/${r.cancel_kot_id}?auto=1`);
      if (r.kot_id) enqueue(`/print/kot/${r.kot_id}?auto=1`);
    }
    return r;
  }

  function billTitle(no: number) {
    if (orderType === "dine_in" && table) return `Table ${table.code} · #${no}`;
    return `Bill #${no}`;
  }

  async function run(action: "hold" | "kot" | "settle") {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setBusy(true);
    try {
      if (action === "hold") {
        const r = await save("held", false);
        flash(`${billTitle(r.bill_no)} held`);
        setSheetOpen(false);
        resetBill();
        router.replace("/pos");
      } else if (action === "kot") {
        const r = await save("open", true);
        flash(
          r.kot_id || r.cancel_kot_id
            ? `${r.cancel_kot_id && !r.kot_id ? "Cancel sent to kitchen" : "KOT sent"} · ${billTitle(r.bill_no)}`
            : "Nothing new to send to the kitchen",
          r.kot_id || r.cancel_kot_id ? "ok" : "info",
        );
        setSheetOpen(false);
        resetBill();
        router.replace("/pos");
      } else {
        const r = await save("open", settings.auto_send_kot && mods.kot);
        const [{ data: o, error }, { data: its, error: iErr }] = await Promise.all([
          supabase.from("orders").select("subtotal, delivery_fee, customer_id").eq("id", r.order_id).single(),
          supabase.from("order_items").select("id, menu_item_id, name, unit_price, qty, line_total, tax_rate").eq("order_id", r.order_id),
        ]);
        if (error || iErr) throw error || iErr;
        const lineRates = ((its ?? []) as { line_total: number; tax_rate: number }[]).map((i) => ({ amt: Number(i.line_total), rate: Number(i.tax_rate) }));
        const distinct = Array.from(new Set(lineRates.map((x) => x.rate)));
        // Khata: look up the customer's balance and limit for the Credit option.
        let credit: CreditCustomer | null | undefined = undefined;
        if (mods.khata) {
          credit = null;
          if (o.customer_id) {
            const { data: k } = await supabase.rpc("customer_khata", { p_customer: o.customer_id });
            const kk = k as { name: string | null; phone: string; balance: number; credit_limit: number | null } | null;
            if (kk) credit = { name: kk.name || kk.phone, balance: Number(kk.balance), credit_limit: kk.credit_limit === null ? null : Number(kk.credit_limit) };
          }
        }
        // Loyalty: the client's points, packages and membership.
        let client: ClientBenefits | null = null;
        if (mods.loyalty && o.customer_id && restaurant.allowed_modules?.loyalty !== false) {
          const [{ data: cu }, { data: cos }, { data: sells }] = await Promise.all([
            supabase.from("customers").select("name, phone, points").eq("id", o.customer_id).single(),
            supabase.from("client_offers").select("*").eq("customer_id", o.customer_id).eq("status", "active"),
            supabase.from("offers").select("sell_item_id").eq("restaurant_id", restaurant.id),
          ]);
          const today = new Date().toISOString().slice(0, 10);
          const live = ((cos ?? []) as ClientOffer[]).filter((c) => !c.expires_on || c.expires_on >= today);
          const sellIds = new Set(((sells ?? []) as { sell_item_id: string | null }[]).map((x) => x.sell_item_id));
          const rows = (its ?? []) as { id: string; menu_item_id: string | null; name: string; unit_price: number; qty: number; line_total: number }[];
          const used = new Set<string>();
          const packs: ClientBenefits["packs"] = [];
          for (const c of live.filter((x) => x.kind === "pack")) {
            const line = rows.find((l) => l.menu_item_id === c.menu_item_id && !used.has(l.id));
            if (!line || !c.sessions_left) continue;
            used.add(line.id);
            packs.push({ id: c.id, name: c.name, lineId: line.id, lineName: line.name, unitPrice: Number(line.unit_price), qty: Number(line.qty), left: c.sessions_left });
          }
          const mem = live.filter((x) => x.kind === "membership").sort((a, b) => Number(b.discount_pct) - Number(a.discount_pct))[0];
          const cust = cu as { name: string | null; phone: string; points: number } | null;
          const pts = Number(cust?.points ?? 0);
          if (packs.length || mem || (settings.loyalty.on && pts > 0)) {
            client = {
              name: cust?.name || cust?.phone || "Client",
              points: pts,
              loyalty: settings.loyalty.on ? settings.loyalty : null,
              packs,
              membership: mem
                ? {
                    id: mem.id,
                    name: mem.name,
                    pct: Number(mem.discount_pct),
                    eligible: rows
                      .filter((l) => !sellIds.has(l.menu_item_id) && (mem.applies_to === "all" || (l.menu_item_id && itemById[l.menu_item_id]?.duration_min)))
                      .map((l) => ({ lineId: l.id, amount: Number(l.line_total) })),
                  }
                : null,
            };
          }
        }
        setSettle({
          client,
          credit,
          orderId: r.order_id,
          title: billTitle(r.bill_no),
          subtotal: Number(o.subtotal),
          deliveryFee: Number(o.delivery_fee),
          taxSum: lineRates.reduce((s, x) => s + x.amt * x.rate, 0),
          gstLabel: distinct.length === 1 ? `${loc().taxName} (${distinct[0]}%)` : loc().taxName,
        });
      }
    } catch (err) {
      setError(errorText(err));
      toast(errorText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  async function confirmSettle(payments: PaymentInput[], discount: number, benefits: { packs: { order_item_id: string; client_offer_id: string }[]; membership: string | null; points: number } | null) {
    if (!settle) return;
    const { data: done, error } = await supabase.rpc("settle_order", {
      p_order_id: settle.orderId,
      p_payments: payments,
      p_discount: discount,
      p_benefits: benefits,
    });
    if (error) throw new Error(errorText(error));
    if (settings.auto_print_bill) enqueue(`/print/bill/${settle.orderId}?auto=1`);
    const extra = done as { earned?: number; sold?: number } | null;
    flash(`${settle.title} settled${extra?.earned ? ` · ${extra.earned} points earned` : ""}${extra?.sold ? ` · ${extra.sold} offer${extra.sold > 1 ? "s" : ""} added to client` : ""}`);
    const orderId = settle.orderId;
    setSettle(null);
    setSheetOpen(false);
    resetBill();
    router.replace("/pos");
    if (restaurant.booking_slug && (mods.loyalty || mods.appointments) && (can("customers") || can("billing"))) {
      const { data: o } = await supabase.from("orders").select("customer_id, customer:customers(id, name, phone)").eq("id", orderId).single();
      const cu = (o as { customer: { id: string; name: string | null; phone: string | null } | null } | null)?.customer;
      if (cu?.phone) {
        const { data: st } = await supabase.rpc("client_pin_status", { p_customer: cu.id });
        if (!st) setPinOffer({ id: cu.id, name: cu.name, phone: cu.phone });
      }
    }
  }

  async function sendPin() {
    if (!pinOffer) return;
    setPinBusy(true);
    try {
      await sendClientPin(supabase, restaurant, pinOffer);
      toast(`PIN sent to ${pinOffer.name ?? pinOffer.phone}`);
      setPinOffer(null);
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setPinBusy(false);
    }
  }

  return (
    <div className="md:flex min-h-screen">
      {/* ---------- Menu ---------- */}
      <main className="flex-1 min-w-0 px-3 pt-3 pb-40 md:p-6 flex flex-col gap-3 md:gap-4">
        {pinOffer && (
          <div role="status" className="bg-white border border-line rounded-2xl px-3 py-2.5 flex items-center gap-3 shadow-sm">
            <KeyRound size={18} className="text-brand shrink-0" aria-hidden />
            <span className="flex-1 min-w-0 text-sm">
              <strong>{pinOffer.name ?? pinOffer.phone}</strong> has no login yet. Send a PIN so they can see their points?
            </span>
            <button onClick={() => setPinOffer(null)} className="min-h-9 px-2 text-sm font-bold text-muted">Later</button>
            <button disabled={pinBusy} onClick={sendPin} className="min-h-9 px-3 rounded-xl bg-[#1FA855] text-white text-sm font-bold disabled:opacity-50">
              Send PIN
            </button>
          </div>
        )}
        {!shiftOpen && can("shift") && (
          <Link href="/shift" className="bg-brand-soft border border-brand-line rounded-xl px-3 py-2 text-sm flex items-center justify-between gap-2">
            <span><strong>No cash shift open.</strong> Open one to track the cash drawer.</span>
            <span className="font-semibold text-brand whitespace-nowrap">Open shift ›</span>
          </Link>
        )}
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <div role="tablist" aria-label="Order type" className="w-full sm:w-auto flex bg-track rounded-2xl p-1 gap-1">
            {typeTabs.map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={orderType === t}
                onClick={() => setOrderType(t)}
                className={`flex-1 sm:flex-none px-4 min-h-10 rounded-xl text-sm font-bold transition-colors ${orderType === t ? "bg-white text-ink shadow-[0_1px_3px_rgba(22,21,26,0.14)]" : "text-muted"}`}
              >
                {orderTypeLabel(t, terms)}
              </button>
            ))}
          </div>
          {hasLevels && (
            <div role="tablist" aria-label="Price level" className="w-full sm:w-auto flex bg-track rounded-2xl p-1 gap-1">
              {PRICE_LEVELS.map((pl) => (
                <button
                  key={pl.value}
                  role="tab"
                  aria-selected={priceLevel === pl.value}
                  onClick={() => changeLevel(pl.value)}
                  className={`flex-1 sm:flex-none px-3 min-h-10 rounded-xl text-sm font-bold ${priceLevel === pl.value ? "bg-white text-ink shadow-[0_1px_3px_rgba(22,21,26,0.14)]" : "text-muted"}`}
                >
                  {pl.label}
                </button>
              ))}
            </div>
          )}
          <label className="w-full sm:w-auto sm:flex-[1_1_220px] sm:max-w-sm flex items-center gap-2 bg-white border border-line rounded-xl px-3 min-h-11">
            <Search size={18} className="text-muted" aria-hidden />
            <span className="sr-only">Search menu</span>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                // Barcode scanners type the code and press Enter.
                if (e.key !== "Enter") return;
                const code = search.trim();
                const hit = items.find((i) => i.barcode && i.barcode === code && i.is_available);
                if (hit) {
                  e.preventDefault();
                  addItem(hit);
                  setSearch("");
                  toast(`${hit.name} added`, "info");
                }
              }}
              placeholder={isRestaurant ? `Search ${terms.item.toLowerCase()}` : `Search ${terms.item.toLowerCase()} or scan barcode`}
              className="flex-1 min-w-0 bg-transparent outline-none text-sm"
            />
          </label>
        </div>

        <div className="sticky top-0 z-10 -mx-3 px-3 py-2 bg-sand md:static md:mx-0 md:px-0 md:py-0 flex gap-2 overflow-x-auto">
          {[{ id: "all", name: "All" }, ...categories].map((c) => (
            <button
              key={c.id}
              onClick={() => setCat(c.id)}
              className={`whitespace-nowrap px-4 min-h-10 rounded-full text-sm font-medium border ${
                cat === c.id ? "bg-brand text-white border-brand" : "bg-white border-line text-ink-2"
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="text-muted">Loading menu…</p>
        ) : visibleItems.length === 0 ? (
          <p className="text-muted py-10 text-center">{`Nothing available here. Add ${terms.items.toLowerCase()} in ${terms.catalog}.`}</p>
        ) : (
          <div className="grid gap-2.5 sm:gap-3 grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
            {visibleItems.map((item) => (
              <MenuCard
                key={item.id}
                item={item}
                qty={qtyByItem[item.id] ?? 0}
                showImage={settings.show_images_pos}
                showVeg={isRestaurant}
                categoryName={item.category_id ? catName[item.category_id] ?? "" : ""}
                onAdd={() => addItem(item)}
              />
            ))}
          </div>
        )}
      </main>

      {/* ---------- Bill (sidebar on tablet/desktop, full-screen sheet on phones) ---------- */}
      <aside
        id="bill"
        aria-label="Current bill"
        className={`${sheetOpen ? "fixed inset-0 z-40 flex" : "hidden"} md:flex md:sticky md:top-0 md:h-screen md:w-[340px] lg:w-[380px] md:shrink-0 flex-col bg-white md:border-l border-line`}
      >
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 pt-4 pb-2 md:px-5">
          <h2 className="font-display text-xl font-bold">{billNo ? `Bill #${billNo}` : "New bill"}</h2>
          <div className="flex items-center gap-3">
            <button onClick={() => { resetBill(); router.replace("/pos"); }} className="text-sm text-muted underline">
              Clear
            </button>
            <button
              aria-label="Back to menu"
              onClick={() => setSheetOpen(false)}
              className="md:hidden size-11 grid place-items-center rounded-xl border border-line"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 md:px-5 pb-3 flex flex-col gap-3">
          <div className="bg-brand-soft border border-brand-line rounded-xl p-3 flex flex-col gap-2 text-sm">
            {orderType === "dine_in" && (
              <div className="flex gap-2">
                <label className="flex-1 flex flex-col gap-1 font-semibold">
                  Table
                  <select
                    value={tableId}
                    onChange={(e) => setTableId(e.target.value)}
                    className="min-h-10 rounded-lg border border-line bg-white px-2 font-normal"
                  >
                    <option value="">Choose…</option>
                    {areas.map((a) => (
                      <optgroup key={a.id} label={a.name}>
                        {tables.filter((t) => t.area_id === a.id).map((t) => (
                          <option key={t.id} value={t.id}>{t.code} ({t.seats})</option>
                        ))}
                      </optgroup>
                    ))}
                    {tables.filter((t) => !t.area_id).map((t) => (
                      <option key={t.id} value={t.id}>{t.code} ({t.seats})</option>
                    ))}
                  </select>
                </label>
                <label className="w-20 flex flex-col gap-1 font-semibold">
                  Guests
                  <input
                    inputMode="numeric"
                    value={customer.guests}
                    onChange={(e) => setCustomer({ ...customer, guests: e.target.value.replace(/\D/g, "") })}
                    className="min-h-10 rounded-lg border border-line bg-white px-2 font-normal"
                  />
                </label>
              </div>
            )}
            {orderType !== "dine_in" && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  aria-label="Customer name"
                  placeholder="Customer name"
                  value={customer.name}
                  onChange={(e) => setCustomer({ ...customer, name: e.target.value })}
                  className="min-h-10 rounded-lg border border-line bg-white px-2"
                />
                <input
                  aria-label="Phone"
                  placeholder="Phone"
                  inputMode="tel"
                  value={customer.phone}
                  onChange={(e) => setCustomer({ ...customer, phone: e.target.value })}
                  onBlur={lookupCustomer}
                  className="min-h-10 rounded-lg border border-line bg-white px-2"
                />
                {!isRestaurant && (
                  <input
                    aria-label={`Customer ${loc().taxIdName}`}
                    placeholder={`${loc().taxIdName} (for business bills)`}
                    value={customer.gstin}
                    onChange={(e) => setCustomer({ ...customer, gstin: e.target.value.toUpperCase().replace(/\s/g, "") })}
                    maxLength={15}
                    className="col-span-2 min-h-10 rounded-lg border border-line bg-white px-2 uppercase"
                  />
                )}
                {orderType === "delivery" && (
                  <textarea
                    aria-label="Delivery address"
                    placeholder="House, street, landmark"
                    rows={2}
                    value={customer.address}
                    onChange={(e) => setCustomer({ ...customer, address: e.target.value })}
                    className="col-span-2 rounded-lg border border-line bg-white p-2 resize-none"
                  />
                )}
              </div>
            )}
          </div>

          {stylists.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Stylist for new services">
              <span className="text-xs font-bold text-muted shrink-0">By</span>
              {stylists.map((s) => (
                <button key={s.id} aria-pressed={lineStylist === s.id} onClick={() => setLineStylist(lineStylist === s.id ? "" : s.id)} className={`shrink-0 min-h-9 pl-0.5 pr-3 rounded-full text-xs font-bold flex items-center gap-1.5 ${lineStylist === s.id ? "bg-brand text-white" : "bg-track"}`}>
                  <StylistAvatar name={s.name} photo={s.photo_url} size={28} />
                  {s.name}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-col gap-2 min-h-24">
            {lines.length === 0 && <p className="text-sm text-muted text-center py-8">Tap a {terms.item.toLowerCase()} to add it</p>}
            {lines.map((l) => (
              <div key={l.key} className="flex flex-col gap-1.5 pb-2 border-b border-dashed border-line">
                <div className="flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold truncate">{l.name}</div>
                    <div className="text-xs text-muted">
                      {money(l.price)} {["nos", "plate", "service"].includes(l.unit) ? "each" : `/ ${l.unit}`}
                    </div>
                  </div>
                  <div className="flex items-center border border-line rounded-lg">
                    <button aria-label={`Decrease ${l.name}`} onClick={() => changeQty(l.key, -1)} className="size-9 grid place-items-center">
                      {l.qty <= 1 ? <Trash2 size={15} /> : <Minus size={15} />}
                    </button>
                    {itemById[l.menuItemId]?.allow_decimal ? (
                      <DecimalQty value={l.qty} label={l.name} onChange={(n) => setQty(l.key, n)} />
                    ) : (
                      <span className="min-w-6 text-center font-semibold text-sm">{fmtQty(l.qty)}</span>
                    )}
                    <button aria-label={`Increase ${l.name}`} onClick={() => changeQty(l.key, 1)} className="size-9 grid place-items-center">
                      <Plus size={15} />
                    </button>
                  </div>
                  <div className="w-20 text-right text-sm font-semibold">{money(lineAmount(l))}</div>
                </div>
                {stylists.length > 0 && (
                  <select
                    aria-label={`Stylist for ${l.name}`}
                    value={l.stylistId ?? ""}
                    onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, stylistId: e.target.value || null } : x)))}
                    className={`self-start min-h-8 rounded-lg px-2 text-xs font-bold ${l.stylistId ? "bg-brand-soft text-brand" : "bg-track text-muted"}`}
                  >
                    <option value="">No stylist</option>
                    {stylists.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                )}
                {noteOpen[l.key] || l.note ? (
                  <input
                    aria-label={`Note for ${l.name}`}
                    autoFocus={noteOpen[l.key] && !l.note}
                    value={l.note}
                    onChange={(e) => setLineNote(l.key, e.target.value)}
                    placeholder={isRestaurant ? "Less spicy, no onion…" : "Note for this line"}
                    className="min-h-9 rounded-lg border border-brand-line bg-brand-soft px-2 text-sm"
                  />
                ) : (
                  <button
                    onClick={() => setNoteOpen({ ...noteOpen, [l.key]: true })}
                    className="self-start flex items-center gap-1 text-xs text-brand font-semibold"
                  >
                    <StickyNote size={13} aria-hidden /> Add note
                  </button>
                )}
              </div>
            ))}
            {lines.length > 0 && (
              <input
                aria-label="Note for the whole order"
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder="Note for the whole order (optional)"
                className="min-h-9 rounded-lg border border-line px-2 text-sm"
              />
            )}
          </div>

        </div>

        <div className="shrink-0 border-t border-line bg-white px-4 md:px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] flex flex-col gap-2">
          <div className="flex flex-col gap-1 text-sm">
            <div className="flex justify-between"><span>Subtotal</span><span>{money(subtotal)}</span></div>
            {feePct > 0 && <div className="flex justify-between text-muted"><span>Service charge and fees{incl ? " (included)" : ""}</span><span>{money(fees)}</span></div>}
            <div className="flex justify-between text-muted"><span>{gstLabel}{incl ? " (included)" : ""}</span><span>{money(tax)}</span></div>
            {deliveryFee > 0 && (
              <div className="flex justify-between text-muted"><span>Delivery charge</span><span>{money(deliveryFee)}</span></div>
            )}
            <div className="flex justify-between font-display text-2xl font-bold pt-1 border-t border-line">
              <span>Total</span><span>{money(total)}</span>
            </div>
          </div>

          {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}

          <div className="grid grid-cols-2 gap-2">
            <button
              disabled={busy}
              onClick={() => run("hold")}
              className={`${mods.kot || mods.quotes ? "" : "col-span-2 "}min-h-12 rounded-xl border border-ink font-semibold text-sm disabled:opacity-50`}
            >
              Hold bill
            </button>
            {mods.quotes && (
              <button disabled={busy} onClick={saveQuote} className="min-h-12 rounded-xl border border-ink font-semibold text-sm disabled:opacity-50">
                Save as quote
              </button>
            )}
            {mods.kot && (
              <button disabled={busy} onClick={() => run("kot")} className="min-h-12 rounded-xl border border-ink font-semibold text-sm disabled:opacity-50">
                Send KOT
              </button>
            )}
            {canSettle ? (
              <button
                disabled={busy}
                onClick={() => run("settle")}
                className="col-span-2 min-h-13 rounded-xl bg-brand text-white font-bold disabled:opacity-50"
              >
                {busy ? "Saving…" : `Settle ${money(total)}`}
              </button>
            ) : (
              <p className="col-span-2 text-center text-xs text-muted">The cashier takes payment from Open bills.</p>
            )}
          </div>
        </div>
      </aside>

      {/* Phones: summary bar above the bottom tabs; opens the bill sheet */}
      {itemCount > 0 && !sheetOpen && (
        <button
          onClick={() => setSheetOpen(true)}
          className="md:hidden no-print fixed left-3 right-3 bottom-[calc(96px+env(safe-area-inset-bottom))] z-30 bg-brand text-white rounded-2xl pl-4 pr-3 min-h-14 flex items-center justify-between font-semibold shadow-lg"
        >
          <span className="flex flex-col items-start leading-tight">
            <span>{itemCount} {itemCount === 1 ? "item" : "items"} · {money(total)}</span>
            <span className="text-xs font-normal opacity-90">{orderType === "dine_in" ? (table ? `Table ${table.code}` : "Choose a table") : orderTypeLabel(orderType, terms)}</span>
          </span>
          <span className="flex items-center gap-1">View bill <ChevronRight size={18} aria-hidden /></span>
        </button>
      )}


      {settle && (
        <SettleDialog
          title={settle.title}
          orderId={settle.orderId}
          serverMath={serverMath}
          subtotal={settle.subtotal}
          deliveryFee={settle.deliveryFee}
          taxSum={settle.taxSum}
          gstLabel={settle.gstLabel}
          allowDiscount={can("discount")}
          credit={settle.credit}
          client={settle.client}
          onClose={() => setSettle(null)}
          onConfirm={confirmSettle}
        />
      )}

      {frame}
    </div>
  );
}

export default function PosPage() {
  return (
    <Suspense fallback={<p className="p-6 text-muted">Loading…</p>}>
      <PosScreen />
    </Suspense>
  );
}
