"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { loc, normPhone } from "@/lib/locale";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Armchair, BedDouble, Camera, ChefHat, ChevronRight, FileText, KeyRound, Minus, PauseCircle, Plus, Search, ShoppingBag, StickyNote, Trash2, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money } from "@/lib/format";
import type { Appointment, ClientOffer, Stylist, PriceLevel, CartLine, Category, DiningArea, DiningTable, MenuItem, Order, OrderItem, OrderType } from "@/lib/types";
import { PRICE_LEVELS, enabledOrderTypes, fmtQty, orderTypeLabel, priceAt, termsOf } from "@/lib/business";
import { MenuCard } from "@/components/pos/MenuCard";
import { toneAt, type Tone } from "@/lib/palette";
import { sendClientPin } from "@/components/salon/ClientLoginCard";
import { StylistAvatar } from "@/components/salon/StylistAvatar";
import { PaidScreen, type PaidInfo } from "@/components/pos/PaidScreen";
import { SettleDialog, type CreditCustomer, type PaymentInput } from "@/components/pos/SettleDialog";
import { useNotify } from "@/components/Notify";
import { Sheet } from "@/components/Sheet";
import { usePrintQueue } from "@/components/PrintQueue";
import type { ClientBenefits } from "@/lib/loyalty";
import { ShopPicker, needsPicker, type PickedLine } from "@/components/shop/SalePickers";
import { CameraScanner, beep } from "@/components/shop/CameraScanner";
import { Guide } from "@/components/Guide";
import { useToast } from "@/components/shop/ui";
import { parseScaleCode } from "@/lib/ean";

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
  const [paid, setPaid] = useState<PaidInfo | null>(null);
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
  const isShop = restaurant.business_type === "retail";
  const [picker, setPicker] = useState<{ item: MenuItem; serial?: string | null } | null>(null);
  const [camOpen, setCamOpen] = useState(false);
  const [camOk, setCamOk] = useState(0);
  const [rx, setRx] = useState({ doctor: "", patient: "" });
  const added = useToast();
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
    setRx({ doctor: "", patient: "" });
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
            .map((i) => {
              const x = i as OrderItem & { stylist_id?: string | null; serial?: string | null; batch_id?: string | null };
              return { key: newKey(), menuItemId: i.menu_item_id!, name: i.name, price: Number(i.unit_price), qty: Number(i.qty), note: i.note, unit: i.unit ?? "nos", stylistId: x.stylist_id ?? null, serial: x.serial ?? null, batchId: x.batch_id ?? null, detail: x.serial ? `IMEI ${x.serial}` : undefined };
            }),
        );
        const ord = o as Order & { rx_doctor?: string | null; rx_patient?: string | null };
        setRx({ doctor: ord.rx_doctor ?? "", patient: ord.rx_patient ?? "" });
        if (params.get("pay") === "1") setAutoPay(true);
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
  const catTone = useMemo(() => Object.fromEntries(categories.map((c, i) => [c.id, toneAt(i)])) as Record<string, Tone>, [categories]);
  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (i) =>
        i.is_available &&
        !(isShop && i.parent_id) &&
        (cat === "all" || i.category_id === cat) &&
        (!q || i.name.toLowerCase().includes(q)),
    );
  }, [items, cat, search, isShop]);
  const catCount = useMemo(() => {
    const m: Record<string, number> = { all: 0 };
    items.forEach((i) => {
      if (!i.is_available || (isShop && i.parent_id)) return;
      m.all += 1;
      if (i.category_id) m[i.category_id] = (m[i.category_id] ?? 0) + 1;
    });
    return m;
  }, [items, isShop]);
  const qtyByItem = useMemo(() => {
    const m: Record<string, number> = {};
    lines.forEach((l) => {
      m[l.menuItemId] = (m[l.menuItemId] ?? 0) + l.qty;
      const parent = items.find((i) => i.id === l.menuItemId)?.parent_id;
      if (parent) m[parent] = (m[parent] ?? 0) + l.qty;
    });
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
  // The server always works out the final total; the screen shows its figure before taking payment.
  const serverMath = true;
  // Whole-number items count by quantity; kg / sq.ft lines count as one item each.
  const itemCount = lines.reduce((s, l) => s + (Number.isInteger(l.qty) ? l.qty : 1), 0);

  // Phones: the bill opens as a full-screen sheet with its buttons pinned to the bottom.
  const [sheetOpen, setSheetOpen] = useState(false);
  // Opened from Tables with "Take payment": go straight to the payment screen once the bill has loaded.
  const [autoPay, setAutoPay] = useState(false);
  useEffect(() => {
    if (!autoPay || !orderId || lines.length === 0) return;
    setAutoPay(false);
    run("settle");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPay, orderId, lines.length]);
  // Lodge: guests staying now, so a restaurant or room-service bill can go on their room bill.
  const [roomGuests, setRoomGuests] = useState<{ id: string; guest_name: string; room: string }[]>([]);
  const [roomPick, setRoomPick] = useState(false);
  useEffect(() => {
    if (!mods.rooms) return;
    supabase
      .from("stays")
      .select("id, guest_name, room:rooms(number)")
      .eq("restaurant_id", restaurant.id)
      .eq("status", "in_house")
      .order("guest_name")
      .then(({ data }) => setRoomGuests(((data ?? []) as unknown as { id: string; guest_name: string; room: { number: string } | null }[]).map((g) => ({ id: g.id, guest_name: g.guest_name, room: g.room?.number ?? "" }))));
  }, [supabase, restaurant.id, mods.rooms, roomPick]);

  async function chargeToRoom(stayId: string, label: string) {
    const problem = validate();
    if (problem) return setError(problem);
    setError("");
    setBusy(true);
    try {
      const r = await save("open", settings.auto_send_kot && mods.kot);
      const { error } = await supabase.rpc("post_to_room", { p_order: r.order_id, p_stay: stayId });
      if (error) throw error;
      flash(`Added to room ${label}'s bill`);
      setRoomPick(false);
      setSheetOpen(false);
      resetBill();
      router.replace("/pos");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const table = tables.find((t) => t.id === tableId);

  // ---- Cart actions ----
  function addItem(item: MenuItem, from?: "scan") {
    if (isShop && needsPicker(item) && !(item.parent_id && !item.serial_tracked && !item.batch_tracked)) {
      setCamOpen(false);
      setPicker({ item });
      return;
    }
    if (isShop) {
      addPicked([{ item, qty: 1, detail: item.parent_id ? [item.var_size, item.var_colour].filter(Boolean).join(" · ") : undefined }], from);
      return;
    }
    setLines((ls) => {
      const sid = lineStylist || null;
      const i = ls.findIndex((l) => l.menuItemId === item.id && l.note === "" && (l.stylistId ?? null) === sid);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, qty: r3(l.qty + 1) } : l));
      return [...ls, { key: newKey(), menuItemId: item.id, name: item.name, price: priceAt(item, priceLevel), qty: 1, note: "", unit: item.unit ?? "nos", stylistId: sid }];
    });
  }
  /** Shops: put picked lines on the bill. A line with an IMEI is always its own line. */
  function addPicked(picked: PickedLine[], from?: "scan") {
    setPicker(null);
    setLines((ls) => {
      let out = [...ls];
      for (const p of picked) {
        const name = p.item.name;
        const i = p.serial ? -1 : out.findIndex((l) => l.menuItemId === p.item.id && l.note === "" && !l.serial && (l.batchId ?? null) === (p.batchId ?? null));
        if (i >= 0) out = out.map((l, j) => (j === i ? { ...l, qty: r3(l.qty + p.qty) } : l));
        else out = [...out, { key: newKey(), menuItemId: p.item.id, name, price: priceAt(p.item, priceLevel), qty: p.qty, note: "", unit: p.item.unit ?? "nos", serial: p.serial ?? null, batchId: p.batchId ?? null, detail: p.item.parent_id ? undefined : p.detail }];
      }
      return out;
    });
    const n = picked.reduce((a, b) => a + (b.item.allow_decimal ? 1 : b.qty), 0);
    const first = picked[0];
    if (first) added.show("Added to the bill", picked.length === 1 ? `${first.item.name}${first.detail && !first.item.parent_id ? ` · ${first.detail}` : ""}` : `${n} items`);
    if (from === "scan") {
      beep(true);
      setCamOk(Date.now());
    }
  }

  // Codes scanned on the phone's Scan screen arrive as ?scan=a,b,c.
  const scanParam = params.get("scan");
  const [scanDone, setScanDone] = useState(false);
  useEffect(() => {
    if (!scanParam || scanDone || loading || !items.length) return;
    setScanDone(true);
    (async () => {
      for (const c of scanParam.split(",").filter(Boolean)) await scanCode(c);
      router.replace("/pos");
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanParam, loading, items.length]);

  /** A code from the scanner gun, the camera or typed: product barcode, short code, scale label or IMEI. */
  async function scanCode(raw: string): Promise<boolean> {
    const code = raw.trim();
    if (!code) return false;
    const hit = items.find((i) => i.barcode && i.barcode === code && i.is_available);
    if (hit) {
      addItem(hit, "scan");
      return true;
    }
    if (isShop) {
      const scale = parseScaleCode(code);
      if (scale) {
        const it = items.find((i) => i.short_code === scale.plu && i.is_available);
        if (it) {
          const qty = it.allow_decimal ? scale.value / 1000 : 1;
          addPicked([{ item: it, qty, detail: it.allow_decimal ? `${fmtQty(qty)} ${it.unit} from scale` : undefined }], "scan");
          return true;
        }
      }
      if (/^\d{1,5}$/.test(code)) {
        const it = items.find((i) => i.short_code === String(Number(code)) && i.is_available);
        if (it) {
          addItem(it);
          return true;
        }
      }
      if (/^[A-Za-z0-9/-]{4,40}$/.test(code)) {
        const { data } = await supabase.from("item_serials").select("item_id, serial").eq("restaurant_id", restaurant.id).eq("serial", code.toUpperCase()).eq("status", "in_stock").maybeSingle();
        const it = data ? items.find((i) => i.id === (data as { item_id: string }).item_id) : null;
        if (it && data) {
          const serial = (data as { serial: string }).serial;
          if (lines.some((l) => l.serial === serial)) {
            toast(`IMEI ${serial} is already on this bill.`, "info");
            return true;
          }
          addPicked([{ item: it, qty: 1, serial, detail: `IMEI ${serial}${it.warranty_months ? ` · ${it.warranty_months}-month warranty` : ""}` }], "scan");
          return true;
        }
      }
      beep(false);
    }
    return false;
  }

  function changeQty(key: string, delta: number) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, qty: l.serial ? (delta < 0 ? 0 : 1) : r3(l.qty + delta) } : l)).filter((l) => l.qty > 0));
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

  const rxNeeded = isShop && lines.some((l) => { const m = itemById[l.menuItemId]; return Boolean(m?.schedule); });
  function validate(): string | null {
    if (lines.filter((l) => l.qty > 0).length === 0) return "Add at least one item.";
    for (const l of lines) {
      if (l.qty > 0 && !Number.isInteger(l.qty) && !itemById[l.menuItemId]?.allow_decimal)
        return `${l.name} is sold in whole numbers only.`;
    }
    if (rxNeeded && (!rx.doctor.trim() || !rx.patient.trim())) return "This bill has a Schedule H medicine. Enter the doctor's and the patient's name.";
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
      p_items: lines.filter((l) => l.qty > 0).map((l) => ({ menu_item_id: l.menuItemId, qty: l.qty, note: l.note.trim(), stylist_id: l.stylistId ?? null, serial: l.serial ?? null, batch_id: l.batchId ?? null })),
      p_status: status,
      p_send_kot: sendKot,
    });
    if (error) throw error;
    const r = data as { order_id: string; bill_no: number; token_no: number; kot_id: string | null; cancel_kot_id: string | null };
    if (rxNeeded) {
      const { error: rxErr } = await supabase.from("orders").update({ rx_doctor: rx.doctor.trim(), rx_patient: rx.patient.trim() }).eq("id", r.order_id);
      if (rxErr) throw rxErr;
    }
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

  /** Choosing a table that already has an open bill opens that bill, and adds anything already on screen to it. */
  async function pickTable(id: string) {
    setTableId(id);
    if (!id || orderId) return;
    const { data } = await supabase
      .from("orders")
      .select("id, bill_no, guests")
      .eq("restaurant_id", restaurant.id)
      .eq("table_id", id)
      .eq("order_type", "dine_in")
      .in("status", ["open", "held"])
      .order("created_at")
      .limit(1);
    const open = (data ?? [])[0] as { id: string; bill_no: number; guests: number | null } | undefined;
    if (!open) return;
    const code = tables.find((t) => t.id === id)?.code ?? "";
    if (lines.length === 0) {
      router.replace(`/pos?order=${open.id}`);
      toast(`Table ${code} has bill #${open.bill_no}. Add items to it.`, "info");
      return;
    }
    const { data: its, error: iErr } = await supabase.from("order_items").select("*").eq("order_id", open.id);
    if (iErr) return setError(errorText(iErr));
    const existing = ((its ?? []) as OrderItem[])
      .filter((i) => i.menu_item_id)
      .map((i) => ({ key: newKey(), menuItemId: i.menu_item_id!, name: i.name, price: Number(i.unit_price), qty: Number(i.qty), note: i.note, unit: i.unit ?? "nos", stylistId: (i as OrderItem & { stylist_id?: string | null }).stylist_id ?? null }));
    setOrderId(open.id);
    setBillNo(open.bill_no);
    if (open.guests && !customer.guests) setCustomer({ ...customer, guests: String(open.guests) });
    setLines([...existing, ...lines]);
    toast(`Table ${code} already has bill #${open.bill_no}. Your items were added to it; press Save to keep them.`, "info");
  }

  async function run(action: "hold" | "kot" | "table" | "settle") {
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
      } else if (action === "table") {
        const r = await save("open", mods.kot);
        flash(`Table ${table?.code ?? ""} is seated · ${billTitle(r.bill_no)}${r.kot_id ? " · KOT sent" : ""}`);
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
    const extra = done as { earned?: number; sold?: number; total?: number } | null;
    const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", card: "Card", credit: "Khata", online: "Online" };
    const used = payments.filter((x) => x.amount > 0).map((x) => METHOD[x.method] ?? x.method);
    const lines = [
      ...(settings.auto_print_bill ? ["Bill sent to the printer"] : []),
      ...(extra?.earned ? [`+${extra.earned} loyalty points added`] : []),
      ...(extra?.sold ? [`${extra.sold} package${extra.sold > 1 ? "s" : ""} added to the client`] : []),
      ...(payments.some((x) => x.method === "credit") ? ["Balance added to the client’s khata"] : []),
    ];
    setPaid({ title: settle.title, amount: Number(extra?.total ?? payments.reduce((n, x) => n + x.amount, 0)), method: [...new Set(used)].join(" + ") || "Paid", lines, printHref: settings.auto_print_bill ? undefined : `/print/bill/${settle.orderId}` });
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
    <div className="md:flex md:items-start min-h-[calc(100vh-var(--topbar-h))]">
      {/* ---------- Menu ---------- */}
      <main className="flex-1 min-w-0 px-3 pt-3 pb-40 md:px-6 md:pt-6 md:pb-8 flex flex-col gap-3 md:gap-4">
        {pinOffer && (
          <div role="status" className="bg-white rounded-[24px] px-3 py-2.5 flex items-center gap-3 shadow-sm">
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
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="flex items-center gap-3 lg:mr-auto">
            <h1 className="font-display font-medium text-[38px] leading-none tracking-[-0.02em] hidden md:block">New bill</h1>
            <div role="tablist" aria-label="Order type" className="flex-1 md:flex-none flex bg-white rounded-full p-1 gap-1">
              {typeTabs.map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={orderType === t}
                  onClick={() => setOrderType(t)}
                  className={`flex-1 md:flex-none px-4 min-h-10 rounded-full text-sm font-bold transition-colors ${orderType === t ? "bg-ink text-white" : "text-ink-2 hover:bg-sand"}`}
                >
                  {orderTypeLabel(t, terms)}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            {hasLevels && (
              <div role="tablist" aria-label="Price level" className="flex bg-white rounded-full p-1 gap-1">
                {PRICE_LEVELS.map((pl) => (
                  <button
                    key={pl.value}
                    role="tab"
                    aria-selected={priceLevel === pl.value}
                    onClick={() => changeLevel(pl.value)}
                    className={`flex-1 sm:flex-none px-3 min-h-10 rounded-full text-sm font-bold transition-colors ${priceLevel === pl.value ? "bg-ink text-white" : "text-ink-2 hover:bg-sand"}`}
                  >
                    {pl.label}
                  </button>
                ))}
              </div>
            )}
            <label className="flex-1 sm:min-w-[260px] flex items-center gap-2 bg-white rounded-full px-4 min-h-12 focus-within:ring-2 focus-within:ring-brand">
              <Search size={18} className="text-muted" aria-hidden />
              <span className="sr-only">Search menu</span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  // Barcode scanners type the code and press Enter.
                  if (e.key !== "Enter") return;
                  const code = search.trim();
                  if (isShop) {
                    e.preventDefault();
                    scanCode(code).then((ok) => {
                      if (ok) setSearch("");
                      else if (code && visibleItems.length === 0) toast(`No product has the code ${code}.`, "info");
                    });
                    return;
                  }
                  const hit = items.find((i) => i.barcode && i.barcode === code && i.is_available);
                  if (hit) {
                    e.preventDefault();
                    addItem(hit);
                    setSearch("");
                    toast(`${hit.name} added`, "info");
                  }
                }}
                placeholder={isRestaurant ? `Search ${terms.item.toLowerCase()}` : `Search ${terms.item.toLowerCase()} or scan barcode`}
                className="flex-1 min-w-0 bg-transparent outline-none text-[15px] !shadow-none"
              />
              {search && (
                <button aria-label="Clear search" onClick={() => setSearch("")} className="size-7 grid place-items-center rounded-full bg-sand text-muted">
                  <X size={14} />
                </button>
              )}
              {isShop && (
                <button type="button" aria-label="Scan with the camera" onClick={() => setCamOpen(true)} className="mc-tap size-9 -mr-2 grid place-items-center rounded-full bg-sidebar text-[#FDBA74]">
                  <Camera size={17} aria-hidden />
                </button>
              )}
            </label>
          </div>
        </div>

        {isShop && (
          <Guide
            className="hidden md:flex"
            active={settle ? 3 : lines.length ? 2 : 1}
            steps={[["Scan or tap", "Find the product by barcode, name or camera"], ["Pick the details", "Size, colour, batch, IMEI or weight"], ["Take payment", "Cash, UPI, card or credit — print or WhatsApp the bill"]]}
          />
        )}
        <div role="tablist" aria-label="Categories" className="mc-rise sticky top-0 z-10 -mx-3 px-3 py-2 bg-sand/95 backdrop-blur md:-mx-6 md:px-6 grid gap-1.5 [grid-template-columns:repeat(auto-fill,minmax(104px,1fr))]">
          {[{ id: "all", name: "All" }, ...categories].map((c) => {
            const on = cat === c.id;
            const n = catCount[c.id] ?? 0;
            if (c.id !== "all" && n === 0) return null;
            return (
              <button
                key={c.id}
                role="tab"
                aria-selected={on}
                onClick={() => setCat(c.id)}
                className={`truncate px-3 min-h-[42px] rounded-[14px] text-[13px] font-bold flex items-center justify-center gap-1.5 border transition-colors ${on ? "bg-sidebar text-white border-sidebar" : "bg-white text-ink border-line hover:border-[#d6ccc0]"}`}
              >
                {c.name}
                <span className="opacity-60 font-semibold">{n}</span>
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 md:grid-cols-[repeat(auto-fill,minmax(160px,1fr))]" aria-label="Loading menu">
            {Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-40 rounded-[20px] bg-white/70 animate-pulse" />)}
          </div>
        ) : visibleItems.length === 0 ? (
          <p className="text-muted py-10 text-center">{`Nothing available here. Add ${terms.items.toLowerCase()} in ${terms.catalog}.`}</p>
        ) : (
          <div className="grid gap-2.5 sm:gap-3 grid-cols-2 sm:grid-cols-3 md:grid-cols-[repeat(auto-fill,minmax(170px,1fr))]">
            {visibleItems.map((item) => (
              <MenuCard
                key={item.id}
                item={item}
                qty={qtyByItem[item.id] ?? 0}
                showImage={settings.show_images_pos}
                showVeg={isRestaurant}
                categoryName={item.category_id ? catName[item.category_id] ?? "" : ""}
                tone={item.category_id ? catTone[item.category_id] ?? toneAt(0) : toneAt(0)}
                onAdd={() => addItem(item)}
              />
            ))}
          </div>
        )}
      </main>

      {/* ---------- Bill (panel on tablet/laptop, full-screen sheet on phones) ---------- */}
      <aside
        id="bill"
        aria-label="Current bill"
        className={`${sheetOpen ? "fixed inset-0 z-40 flex" : "hidden"} md:flex md:sticky md:top-[calc(var(--topbar-h)+12px)] md:h-[calc(100vh-var(--topbar-h)-24px)] md:w-[350px] lg:w-[400px] md:shrink-0 flex-col bg-white md:rounded-[28px] md:border md:border-line md:mr-5 md:mt-3 md:overflow-hidden`}
      >
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 pt-[calc(16px+env(safe-area-inset-top))] md:pt-5 pb-3 md:px-5 border-b border-line">
          <div className="flex items-center gap-3 min-w-0">
            <button
              aria-label="Back to menu"
              onClick={() => setSheetOpen(false)}
              className="md:hidden size-11 grid place-items-center rounded-2xl bg-sand"
            >
              <X size={20} />
            </button>
            <div className="min-w-0">
              <h2 className="font-display text-2xl font-medium leading-tight">{billNo ? `Bill #${billNo}` : "Bill"}</h2>
              <p className="text-xs text-muted">
                {orderTypeLabel(orderType, terms)}
                {orderType === "dine_in" && table ? ` · Table ${table.code}` : ""}
                {itemCount > 0 ? ` · ${itemCount} ${itemCount === 1 ? "item" : "items"}` : ""}
              </p>
            </div>
          </div>
          {lines.length > 0 && (
            <button onClick={() => { resetBill(); router.replace("/pos"); }} className="min-h-10 px-3 rounded-xl text-sm font-bold text-nonveg border border-line">
              Clear
            </button>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 md:px-5 pt-3 pb-3 flex flex-col gap-3">
          <div className="bg-sand rounded-2xl p-3 flex flex-col gap-2 text-sm">
            {orderType === "dine_in" && (
              <div className="flex gap-2">
                <label className="flex-1 flex flex-col gap-1 text-xs font-bold text-muted">
                  Table
                  <select
                    value={tableId}
                    onChange={(e) => pickTable(e.target.value)}
                    className="min-h-11 rounded-xl border border-line bg-white px-2 text-sm font-semibold text-ink"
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
                <label className="w-24 flex flex-col gap-1 text-xs font-bold text-muted">
                  Guests
                  <input
                    inputMode="numeric"
                    value={customer.guests}
                    onChange={(e) => setCustomer({ ...customer, guests: e.target.value.replace(/\D/g, "") })}
                    className="min-h-11 rounded-xl border border-line bg-white px-3 text-sm font-semibold text-ink"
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
                  className="min-h-11 rounded-xl border border-line bg-white px-3"
                />
                <input
                  aria-label="Phone"
                  placeholder={loc().phoneHint}
                  inputMode="tel"
                  value={customer.phone}
                  onChange={(e) => setCustomer({ ...customer, phone: e.target.value })}
                  onBlur={lookupCustomer}
                  className="min-h-11 rounded-xl border border-line bg-white px-3"
                />
                {!isRestaurant && (
                  <input
                    aria-label={`Customer ${loc().taxIdName}`}
                    placeholder={`${loc().taxIdName} (for business bills)`}
                    value={customer.gstin}
                    onChange={(e) => setCustomer({ ...customer, gstin: e.target.value.toUpperCase().replace(/\s/g, "") })}
                    maxLength={15}
                    className="col-span-2 min-h-11 rounded-xl border border-line bg-white px-3 uppercase"
                  />
                )}
                {orderType === "delivery" && (
                  <textarea
                    aria-label="Delivery address"
                    placeholder="House, street, landmark"
                    rows={2}
                    value={customer.address}
                    onChange={(e) => setCustomer({ ...customer, address: e.target.value })}
                    className="col-span-2 rounded-xl border border-line bg-white p-3 resize-none"
                  />
                )}
              </div>
            )}
          </div>

          {stylists.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1" role="group" aria-label="Stylist for new services">
              <span className="text-xs font-bold text-muted shrink-0">By</span>
              {stylists.map((s) => (
                <button key={s.id} aria-pressed={lineStylist === s.id} onClick={() => setLineStylist(lineStylist === s.id ? "" : s.id)} className={`shrink-0 min-h-10 pl-1 pr-3 rounded-full text-xs font-bold flex items-center gap-1.5 ${lineStylist === s.id ? "bg-brand text-white" : "bg-sand"}`}>
                  <StylistAvatar name={s.name} photo={s.photo_url} size={30} />
                  {s.name}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-col gap-2 min-h-24">
            {lines.length === 0 && (
              <div className="flex flex-col items-center text-center gap-2 py-10 text-muted">
                <span className="size-14 rounded-2xl bg-brand-soft text-brand grid place-items-center"><ShoppingBag size={26} aria-hidden /></span>
                <p className="font-semibold text-ink">No items yet</p>
                <p className="text-sm">Tap a {terms.item.toLowerCase()} to add it</p>
              </div>
            )}
            {lines.map((l) => {
              const mi = itemById[l.menuItemId];
              return (
                <div key={l.key} className="flex flex-col gap-1.5 py-2.5 border-b border-line last:border-b-0">
                  <div className="flex items-center gap-2.5">
                    <div className="flex-1 min-w-0">
                      <div className="text-[15px] font-bold truncate">{l.name}</div>
                      {l.detail && <div className="text-xs font-semibold text-brand truncate">{l.detail}</div>}
                      <div className="text-xs text-muted">
                        {money(l.price)} {["nos", "plate", "service"].includes(l.unit) ? "each" : `/ ${l.unit}`}
                      </div>
                    </div>
                    <div className="flex items-center bg-track rounded-xl">
                      <button aria-label={`Decrease ${l.name}`} onClick={() => changeQty(l.key, -1)} className={`size-10 grid place-items-center rounded-xl ${l.qty <= 1 ? "text-nonveg" : ""}`}>
                        {l.qty <= 1 ? <Trash2 size={16} /> : <Minus size={16} />}
                      </button>
                      {mi?.allow_decimal ? (
                        <DecimalQty value={l.qty} label={l.name} onChange={(n) => setQty(l.key, n)} />
                      ) : (
                        <span className="min-w-7 text-center font-extrabold text-sm">{fmtQty(l.qty)}</span>
                      )}
                      <button aria-label={`Increase ${l.name}`} onClick={() => changeQty(l.key, 1)} className="size-10 grid place-items-center rounded-xl text-brand">
                        <Plus size={16} strokeWidth={2.6} />
                      </button>
                    </div>
                    <div className="w-[72px] text-right text-sm font-extrabold">{money(lineAmount(l))}</div>
                  </div>
                  {(stylists.length > 0 || !(noteOpen[l.key] || l.note)) && (
                    <div className="flex items-center gap-2">
                      {stylists.length > 0 && (
                        <select
                          aria-label={`Stylist for ${l.name}`}
                          value={l.stylistId ?? ""}
                          onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, stylistId: e.target.value || null } : x)))}
                          className={`min-h-9 max-w-36 rounded-full px-2 text-xs font-bold ${l.stylistId ? "bg-brand-soft text-brand" : "bg-sand text-muted"}`}
                        >
                          <option value="">No stylist</option>
                          {stylists.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
                        </select>
                      )}
                      {!(noteOpen[l.key] || l.note) && (
                        <button
                          onClick={() => setNoteOpen({ ...noteOpen, [l.key]: true })}
                          className="min-h-9 px-1 flex items-center gap-1 text-xs text-muted font-bold rounded-lg hover:text-brand"
                        >
                          <StickyNote size={13} aria-hidden /> Add note
                        </button>
                      )}
                    </div>
                  )}
                  {(noteOpen[l.key] || l.note) && (
                    <input
                      aria-label={`Note for ${l.name}`}
                      autoFocus={noteOpen[l.key] && !l.note}
                      value={l.note}
                      onChange={(e) => setLineNote(l.key, e.target.value)}
                      placeholder={isRestaurant ? "Less spicy, no onion…" : "Note for this line"}
                      className="min-h-10 rounded-xl border border-brand-line bg-brand-soft px-3 text-sm"
                    />
                  )}
                </div>
              );
            })}
            {rxNeeded && (
              <fieldset className="rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-3 flex flex-col gap-2">
                <legend className="px-1 text-xs font-extrabold text-[#B91C1C]">Rx · Schedule H register</legend>
                <input aria-label="Doctor's name" value={rx.doctor} onChange={(e) => setRx({ ...rx, doctor: e.target.value })} placeholder="Doctor's name" className="min-h-11 rounded-xl border border-line bg-white px-3 text-sm" />
                <input aria-label="Patient's name" value={rx.patient} onChange={(e) => setRx({ ...rx, patient: e.target.value })} placeholder="Patient's name" className="min-h-11 rounded-xl border border-line bg-white px-3 text-sm" />
              </fieldset>
            )}
            {lines.length > 0 && (
              <input
                aria-label="Note for the whole order"
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder="Note for the whole order (optional)"
                className="min-h-11 rounded-xl border border-line px-3 text-sm"
              />
            )}
          </div>
        </div>

        <div className="shrink-0 px-4 md:px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] flex flex-col gap-3 border-t border-line">
          <div className="flex flex-col gap-1 text-sm">
            <div className="flex justify-between"><span className="text-muted">Subtotal</span><span className="font-semibold">{money(subtotal)}</span></div>
            {feePct > 0 && <div className="flex justify-between text-muted"><span>Service charge and fees{incl ? " (included)" : ""}</span><span>{money(fees)}</span></div>}
            <div className="flex justify-between text-muted"><span>{gstLabel}{incl ? " (included)" : ""}</span><span>{money(tax)}</span></div>
            {deliveryFee > 0 && (
              <div className="flex justify-between text-muted"><span>Delivery charge</span><span>{money(deliveryFee)}</span></div>
            )}
            <div className="flex justify-between items-baseline font-display text-[26px] font-extrabold pt-2 mt-1 border-t border-line">
              <span className="text-base font-bold">Total</span><span>{money(total)}</span>
            </div>
          </div>

          {error && <p role="alert" className="text-sm text-nonveg font-semibold">{error}</p>}

          <div className="flex gap-2">
            {orderType === "dine_in" ? (
              // Dine-in: the bill stays on the table (table shows as seated) until the guests pay.
              <button
                disabled={busy}
                onClick={() => run("table")}
                className="flex-1 min-h-12 rounded-2xl border-2 border-brand text-brand font-extrabold text-sm flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {mods.kot ? <ChefHat size={17} aria-hidden /> : <Armchair size={17} aria-hidden />}
                {table ? `${mods.kot ? "Send to kitchen" : "Save to"} · ${table.code}` : "Save to table"}
              </button>
            ) : (
            <button
              disabled={busy}
              onClick={() => run("hold")}
              className="flex-1 min-h-12 rounded-2xl border border-line font-bold text-sm flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <PauseCircle size={17} aria-hidden /> Hold
            </button>
            )}
            {mods.quotes && orderType !== "dine_in" && (
              <button disabled={busy} onClick={saveQuote} className="flex-1 min-h-12 rounded-2xl border border-line font-bold text-sm flex items-center justify-center gap-1.5 disabled:opacity-50">
                <FileText size={17} aria-hidden /> Quote
              </button>
            )}
            {mods.kot && orderType !== "dine_in" && (
              <button disabled={busy} onClick={() => run("kot")} className="flex-1 min-h-12 rounded-2xl border border-line font-bold text-sm flex items-center justify-center gap-1.5 disabled:opacity-50">
                <ChefHat size={17} aria-hidden /> KOT
              </button>
            )}
          </div>
          {mods.rooms && roomGuests.length > 0 && (
            <button disabled={busy} onClick={() => setRoomPick(true)} className="min-h-12 rounded-2xl border border-line font-bold text-sm flex items-center justify-center gap-1.5 disabled:opacity-50">
              <BedDouble size={17} aria-hidden /> Charge to room
            </button>
          )}
          {roomPick && (
            <Sheet title="Charge to which room?" onClose={() => setRoomPick(false)}>
              <div className="grid grid-cols-2 gap-2">
                {roomGuests.map((g) => (
                  <button key={g.id} disabled={busy} onClick={() => chargeToRoom(g.id, g.room)} className="min-h-16 rounded-2xl border border-line bg-white flex flex-col items-center justify-center px-2">
                    <span className="font-extrabold text-lg">{g.room || "–"}</span>
                    <span className="text-xs text-muted font-bold truncate max-w-full">{g.guest_name}</span>
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted">The items move to the guest&apos;s room bill and are paid at check-out.</p>
            </Sheet>
          )}
          {canSettle ? (
            <button
              disabled={busy}
              onClick={() => run("settle")}
              className="min-h-14 rounded-2xl bg-brand text-white font-extrabold text-[17px] flex items-center justify-between px-5 disabled:opacity-50"
            >
              <span>{busy ? "Saving…" : orderType === "dine_in" && table ? `Pay · free ${table.code}` : "Pay"}</span>
              <span className="flex items-center gap-1">{money(total)} <ChevronRight size={20} aria-hidden /></span>
            </button>
          ) : (
            <p className="text-center text-xs text-muted">The cashier takes payment from Open bills.</p>
          )}
        </div>
      </aside>

      {/* Phones: summary bar above the tab bar; opens the bill sheet */}
      {itemCount > 0 && !sheetOpen && (
        <button
          onClick={() => setSheetOpen(true)}
          className="md:hidden no-print fixed left-3 right-3 bottom-[calc(86px+env(safe-area-inset-bottom))] z-30 bg-brand text-white rounded-2xl pl-4 pr-2 min-h-[60px] flex items-center gap-3 shadow-[0_10px_30px_rgba(22,21,26,0.25)]"
        >
          <span className="min-w-8 h-8 px-1.5 rounded-full bg-white/20 grid place-items-center font-extrabold text-sm">{fmtQty(itemCount)}</span>
          <span className="flex-1 flex flex-col items-start leading-tight">
            <span className="text-xs font-medium opacity-90">{orderType === "dine_in" ? (table ? `Table ${table.code}` : "Choose a table") : orderTypeLabel(orderType, terms)}</span>
            <span className="font-extrabold text-lg">{money(total)}</span>
          </span>
          <span className="min-h-11 px-4 rounded-xl bg-white text-[#16151A] font-extrabold text-[15px] flex items-center gap-1">Review bill <ChevronRight size={17} aria-hidden /></span>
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
          upi={restaurant.upi_id ? { id: restaurant.upi_id, name: restaurant.name } : null}
          onClose={() => setSettle(null)}
          onConfirm={confirmSettle}
        />
      )}

      {added.node}
      {picker && <ShopPicker item={picker.item} presetSerial={picker.serial} all={items} level={priceLevel} onClose={() => setPicker(null)} onAdd={(l) => addPicked(l)} />}
      {camOpen && (
        <div role="dialog" aria-modal="true" aria-label="Scan with the camera" className="fixed inset-0 z-50 bg-black/60 flex items-end md:items-center justify-center">
          <div className="w-full md:max-w-[520px] flex flex-col gap-3">
            <CameraScanner
              hint="Hold the barcode inside the box. Each beep adds it to the bill."
              flashOk={camOk}
              onClose={() => setCamOpen(false)}
              onCode={(c) => {
                scanCode(c).then((ok) => {
                  if (!ok) toast(`No product has the code ${c}.`, "info");
                });
              }}
            />
            <button type="button" onClick={() => setCamOpen(false)} className="mx-4 mb-[calc(16px+env(safe-area-inset-bottom))] md:mx-0 h-14 rounded-2xl bg-bright text-on-bright font-extrabold">
              Done · {lines.length} line{lines.length === 1 ? "" : "s"} on the bill
            </button>
          </div>
        </div>
      )}
      {paid && (
        <PaidScreen
          info={paid}
          onPrint={paid.printHref ? () => { enqueue(paid.printHref!); setPaid(null); } : undefined}
          onDone={() => setPaid(null)}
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
