"use client";

import { useTypeFeatures } from "@/lib/features";
import { BookingSettingsCard } from "@/components/salon/BookingSettings";
import { ClinicBookingCard } from "@/components/clinic/BookingCard";
import { LoginPageCard } from "@/components/settings/LoginPageCard";
import { QrOrderingCard } from "@/components/settings/QrOrderingCard";
import { EMIRATES, loc } from "@/lib/locale";
import { ChangePasswordButton } from "@/components/auth/PasswordTools";
import { useCallback, useEffect, useState } from "react";
import { LogOut, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText } from "@/lib/format";
import type { DiningArea, DiningTable, Modules, Settings, TableShape } from "@/lib/types";
import { BUSINESS_TYPES, MODULE_LABELS, termsOf } from "@/lib/business";
import { BRAND_PRESETS, HEX_RE, applyTheme, safeBrand } from "@/lib/theme";
import { useNotify } from "@/components/Notify";

const TABLE_SHAPES: { value: TableShape; label: string }[] = [
  { value: "auto", label: "Auto shape" },
  { value: "round", label: "Round" },
  { value: "square", label: "Square" },
  { value: "rect", label: "Long" },
];
import { IMAGE_ACCEPT, imageExt, imageProblem } from "@/lib/upload";

const TOGGLES: { key: keyof Settings; label: string; help: string; needs?: keyof Modules; restaurantOnly?: boolean }[] = [
  { key: "show_images_pos", label: "Show item images (POS)", help: "Menu cards on the billing screen show the dish photo. Turn off for a compact list." },
  { key: "show_images_qr", label: "Show item images (guest QR menu)", help: "Guests see dish photos when they scan the table QR.", restaurantOnly: true },
  { key: "auto_print_bill", label: "Auto-print bill after settling", help: "The bill prints as soon as payment is taken." },
  { key: "auto_send_kot", label: "Send KOT when settling", help: "Settling a bill also sends any new items to the kitchen.", needs: "kot" },
  { key: "table_cleaning", label: "Tables need cleaning after payment", help: "A paid table shows as Cleaning until someone taps Mark clean on the Tables screen.", needs: "tables" },
  { key: "print_kot", label: "Print KOT slips", help: "Print a paper slip for every KOT. Turn off if the kitchen works only from the Kitchen screen.", needs: "kot" },
];

export default function SettingsPage() {
  const supabase = supabaseBrowser();
  const { restaurant, settings, can, updateSettings, reloadRestaurant } = useStaff();
  const [active, setActive] = useState("s-features");
  const editable = can("settings");
  const [error, setError] = useState("");
  const { toast } = useNotify();
  const allowed = restaurant.allowed_modules;

  const [info, setInfo] = useState({
    name: restaurant.name,
    address: restaurant.address ?? "",
    phone: restaurant.phone ?? "",
    gstin: restaurant.gstin ?? "",
    upi_id: restaurant.upi_id ?? "",
    emirate: restaurant.emirate ?? "",
    name_ar: restaurant.name_ar ?? "",
    address_ar: restaurant.address_ar ?? "",
    vat_registered: restaurant.vat_registered !== false,
  });
  const uae = restaurant.country === "AE";
  const L = loc();
  const [vat, setVat] = useState({
    prices_include_tax: settings.prices_include_tax,
    service_charge_pct: String(settings.service_charge_pct ?? 0),
    municipality_fee_pct: String(settings.municipality_fee_pct ?? 0),
    vat_period: settings.vat_period ?? "quarterly",
    vat_first_month: String(settings.vat_first_month ?? 1),
    invoice_lang: settings.invoice_lang ?? "en",
  });
  const [billing, setBilling] = useState({
    gst_rate: String(settings.gst_rate),
    delivery_fee: String(settings.delivery_fee),
    bill_footer: settings.bill_footer ?? "",
  });

  const terms = termsOf(restaurant.business_type);
  const mods = settings.modules;
  // Only this business type's features (Control Center → Features), and only those in this business's plan.
  const tf = useTypeFeatures();
  const myFeatures = tf
    .forType(restaurant.business_type)
    .filter((c) => MODULE_LABELS.some((m) => m.key === c.key))
    .filter((c) => (c.key === "consent" ? allowed?.consent === true || tf.stateOf(restaurant.business_type, c.key) === "on" : allowed?.[c.key as keyof typeof allowed] !== false))
    .map((c) => ({ key: c.key as keyof Modules, label: c.label, hint: c.hint, grp: c.grp }));

  async function flipModule(key: keyof Modules) {
    setError("");
    const next = { ...mods, [key]: !mods[key] };
    // Tables need dine-in, and the kitchen screen needs KOT.
    if (key === "dine_in" && !next.dine_in) next.tables = false;
    if (key === "tables" && next.tables) next.dine_in = true;
    if (key === "kot" && !next.kot) next.kitchen = false;
    if (key === "kitchen" && next.kitchen) next.kot = true;
    try {
      await updateSettings({ modules: next });
      toast(`${MODULE_LABELS.find((m) => m.key === key)?.label} ${next[key] ? "on" : "off"}`, "info");
    } catch (err) {
      toast(errorText(err), "error");
    }
  }

  function ok(msg: string) {
    toast(msg);
  }

  async function flip(key: keyof Settings) {
    setError("");
    try {
      await updateSettings({ [key]: !settings[key] } as Partial<Settings>);
    } catch (err) {
      toast(errorText(err), "error");
    }
  }

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const gst = Number(billing.gst_rate);
    const fee = Number(billing.delivery_fee);
    if (!info.name.trim()) return toast("Business name is required.", "error");
    if (!Number.isFinite(gst) || gst < 0 || gst > 40) return toast(`${L.taxName} rate must be between 0 and 40.`, "error");
    const tid = info.gstin.trim().toUpperCase();
    if (uae) {
      if (info.vat_registered && !/^\d{15}$/.test(tid)) return toast("TRN must be 15 digits. Turn off 'VAT registered' if the business has no TRN yet.", "error");
      if (!info.emirate) return toast("Choose the emirate. The VAT return lists sales by emirate.", "error");
      const sc = Number(vat.service_charge_pct);
      const mf = Number(vat.municipality_fee_pct);
      if (!(sc >= 0 && sc <= 30) || !(mf >= 0 && mf <= 30)) return toast("Service charge and municipality fee must be between 0 and 30%.", "error");
    } else if (tid && !/^[0-9]{2}[A-Z0-9]{13}$/.test(tid)) {
      return toast("GSTIN should be 15 characters, like 32ABCDE1234F1Z5.", "error");
    }
    if (!Number.isFinite(fee) || fee < 0) return toast("Delivery charge must be 0 or more.", "error");
    const { error } = await supabase
      .from("restaurants")
      .update({
        name: info.name.trim(),
        address: info.address.trim() || null,
        phone: info.phone.trim() || null,
        gstin: info.gstin.trim().toUpperCase() || null,
        upi_id: uae ? null : info.upi_id.trim() || null,
        ...(uae
          ? { emirate: info.emirate || null, name_ar: info.name_ar.trim() || null, address_ar: info.address_ar.trim() || null, vat_registered: info.vat_registered }
          : {}),
      })
      .eq("id", restaurant.id);
    if (error) return toast(errorText(error), "error");
    try {
      await updateSettings({
        gst_rate: gst,
        delivery_fee: fee,
        bill_footer: billing.bill_footer.trim() || null,
        ...(uae
          ? {
              prices_include_tax: vat.prices_include_tax,
              service_charge_pct: Number(vat.service_charge_pct) || 0,
              municipality_fee_pct: Number(vat.municipality_fee_pct) || 0,
              vat_period: vat.vat_period as Settings["vat_period"],
              vat_first_month: Number(vat.vat_first_month) || 1,
              invoice_lang: vat.invoice_lang as Settings["invoice_lang"],
            }
          : {}),
      });
    } catch (err) {
      return toast(errorText(err), "error");
    }
    await reloadRestaurant();
    ok("Details saved");
  }

  const showBooking = restaurant.business_type === "clinic" || (mods.appointments && restaurant.allowed_modules?.appointments !== false);
  const sections = [
    { id: "s-features", label: "Features" },
    { id: "s-printing", label: "Printing" },
    { id: "s-bill", label: "Bill details" },
    { id: "s-brand", label: "Brand" },
    ...(restaurant.allowed_modules?.own_login === true && restaurant.booking_slug ? [{ id: "s-login", label: "Login page" }] : []),
    ...((restaurant.allowed_modules as unknown as Record<string, boolean> | undefined)?.qr_order === true && restaurant.business_type === "restaurant" ? [{ id: "s-qr", label: "QR ordering" }] : []),
    ...(showBooking ? [{ id: "s-booking", label: "Online booking" }] : []),
    ...(mods.tables ? [{ id: "s-tables", label: "Tables" }] : []),
    { id: "s-account", label: "Account" },
  ];

  return (
    <div className="px-4 md:px-9 pt-4 md:pt-8 pb-28 md:pb-12 flex flex-col gap-5 w-full">
      <header className="mc-rise">
        <h1 className="font-display text-[34px] md:text-[40px] font-medium tracking-[-0.02em] leading-tight">Settings</h1>
        <p className="text-sm text-ink-2 mt-1">{editable ? `${restaurant.name} · features, bills, brand and booking` : "You can see these settings, but you do not have permission to change them."}</p>
      </header>
      <div className="flex flex-col lg:flex-row gap-5 lg:gap-8 items-start">
      <nav aria-label="Settings sections" className="no-print mc-rise w-full lg:w-[240px] lg:shrink-0 lg:sticky lg:top-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-1.5 lg:bg-white lg:border lg:border-line lg:rounded-[24px] lg:p-2">
        {sections.map((x) => (
          <a
            key={x.id}
            href={`#${x.id}`}
            onClick={() => setActive(x.id)}
            className={`h-11 px-3.5 rounded-2xl text-[13px] font-bold flex items-center transition-colors ${active === x.id ? "bg-sidebar text-white" : "bg-white border border-line lg:border-0 lg:bg-transparent hover:bg-track"}`}
          >
            {x.label}
          </a>
        ))}
      </nav>
      <div className="flex-1 min-w-0 max-w-3xl flex flex-col gap-5 w-full">
      {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}

      <section id="s-features" className="scroll-mt-6 mc-rise bg-white border border-line rounded-[24px] p-5 flex flex-col gap-1">
        <h2 className="font-display text-2xl mb-1">Business and features</h2>
        <div className="pb-3 border-b border-line text-sm flex flex-col gap-1">
          <div className="flex justify-between gap-3"><span className="text-muted">Type</span><span className="font-semibold">{BUSINESS_TYPES.find((b) => b.value === restaurant.business_type)?.label}</span></div>
          <div className="flex justify-between gap-3">
            <span className="text-muted">Plan</span>
            <span className="font-semibold">
              {restaurant.status === "trial" ? "Free trial" : restaurant.status === "suspended" ? "Paused" : "Active"}
              {restaurant.valid_until ? ` · until ${new Date(restaurant.valid_until).toLocaleDateString("en-IN")}` : ""}
            </span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-muted">Country</span>
            <span className="font-semibold">
              {uae ? "United Arab Emirates · AED · VAT" : "India · ₹ · GST"}
            </span>
          </div>
          <div className="flex justify-between gap-3"><span className="text-muted">Staff logins</span><span className="font-semibold">up to {restaurant.max_staff}</span></div>
          <span className="text-muted">Your software provider sets the country, type, plan and which features you get.</span>
        </div>
        {tf.loaded
          ? Array.from(new Set(myFeatures.map((m) => m.grp))).map((g) => (
              <div key={g} className="flex flex-col">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#c2410c] mt-3">{g}</div>
                {myFeatures.filter((m) => m.grp === g).map((m) => (
                  <Switch key={m.key} label={m.label} help={m.hint} on={mods[m.key]} disabled={!editable} onFlip={() => flipModule(m.key)} />
                ))}
              </div>
            ))
          : null}
      </section>

      <section id="s-printing" className="scroll-mt-6 mc-rise bg-white border border-line rounded-[24px] p-5 flex flex-col gap-1">
        <h2 className="font-display text-2xl mb-1">{terms.catalog} and printing</h2>
        {TOGGLES.filter((t) => (!t.needs || mods[t.needs]) && (!t.restaurantOnly || restaurant.business_type === "restaurant")).map((t) => {
          const on = Boolean(settings[t.key]);
          return (
            <div key={t.key} className="flex items-center gap-4 py-3 border-b border-line last:border-0">
              <div className="flex-1">
                <div className="font-semibold">{t.label}</div>
                <div className="text-sm text-muted">{t.help}</div>
              </div>
              <button
                role="switch"
                aria-checked={on}
                aria-label={t.label}
                disabled={!editable}
                onClick={() => flip(t.key)}
                className={`shrink-0 w-13 h-8 rounded-full p-1 flex disabled:opacity-60 ${on ? "bg-ok justify-end" : "bg-[#A8A39A] justify-start"}`}
              >
                <span className="size-6 rounded-full bg-white block" />
              </button>
            </div>
          );
        })}
      </section>

      <form id="s-bill" onSubmit={saveDetails} className="scroll-mt-6 mc-rise bg-white border border-line rounded-[24px] p-5 flex flex-col gap-3">
        <h2 className="font-display text-2xl">{terms.business} and bill</h2>
        <Field label={`${terms.business} name`} value={info.name} onChange={(v) => setInfo({ ...info, name: v })} disabled={!editable} />
        <Field label="Address (printed on bill)" value={info.address} onChange={(v) => setInfo({ ...info, address: v })} disabled={!editable} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone" value={info.phone} onChange={(v) => setInfo({ ...info, phone: v })} disabled={!editable} />
          <Field label={uae ? "TRN (15 digits)" : "GSTIN"} value={info.gstin} onChange={(v) => setInfo({ ...info, gstin: v })} disabled={!editable || (uae && !info.vat_registered)} />
          {!uae && <Field label="UPI ID (for payment reminders)" value={info.upi_id} onChange={(v) => setInfo({ ...info, upi_id: v.trim() })} disabled={!editable} />}
          <Field label={`Default ${L.taxName} rate (%)`} value={billing.gst_rate} onChange={(v) => setBilling({ ...billing, gst_rate: v })} disabled={!editable} />
          {mods.delivery && <Field label={`Delivery charge (${L.currency})`} value={billing.delivery_fee} onChange={(v) => setBilling({ ...billing, delivery_fee: v })} disabled={!editable} />}
        </div>
        {uae && (
          <div className="flex flex-col gap-3 rounded-2xl bg-sand p-3">
            <div className="text-xs font-bold tracking-wider text-muted">UAE VAT</div>
            <label className="flex items-center gap-3 text-sm font-semibold">
              <input type="checkbox" className="size-5 accent-brand" disabled={!editable} checked={info.vat_registered} onChange={(e) => setInfo({ ...info, vat_registered: e.target.checked })} />
              VAT registered (has a TRN)
            </label>
            {!info.vat_registered && <p className="text-xs text-muted -mt-2">Without a TRN no VAT is charged and bills print as &quot;Invoice&quot;, not &quot;Tax Invoice&quot;. Registration is required once taxable sales pass AED 375,000 in 12 months.</p>}
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Emirate
              <select disabled={!editable} value={info.emirate} onChange={(e) => setInfo({ ...info, emirate: e.target.value })} className="min-h-11 rounded-xl border border-line px-3 font-normal bg-white">
                <option value="">Choose…</option>
                {EMIRATES.map((e) => <option key={e.key} value={e.key}>{e.label}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Name in Arabic (on invoice)" value={info.name_ar} onChange={(v) => setInfo({ ...info, name_ar: v })} disabled={!editable} />
              <Field label="Address in Arabic" value={info.address_ar} onChange={(v) => setInfo({ ...info, address_ar: v })} disabled={!editable} />
            </div>
            <label className="flex items-center gap-3 text-sm font-semibold">
              <input type="checkbox" className="size-5 accent-brand" disabled={!editable} checked={vat.prices_include_tax} onChange={(e) => setVat({ ...vat, prices_include_tax: e.target.checked })} />
              Prices include VAT
            </label>
            <p className="text-xs text-muted -mt-2">UAE law: prices shown to customers must include VAT. Turn off only if you sell to other VAT-registered businesses and quote prices plus VAT.</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Service charge (%)" value={vat.service_charge_pct} onChange={(v) => setVat({ ...vat, service_charge_pct: v })} disabled={!editable} />
              <Field label="Municipality fee (%)" value={vat.municipality_fee_pct} onChange={(v) => setVat({ ...vat, municipality_fee_pct: v })} disabled={!editable} />
            </div>
            <p className="text-xs text-muted -mt-2">Only if your licence allows them (e.g. hotel restaurants). VAT is charged on the fees too. Leave 0 if you do not charge them.</p>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                VAT return
                <select disabled={!editable} value={vat.vat_period} onChange={(e) => setVat({ ...vat, vat_period: e.target.value as Settings["vat_period"] })} className="min-h-11 rounded-xl border border-line px-3 font-normal bg-white">
                  <option value="quarterly">Every quarter</option>
                  <option value="monthly">Every month</option>
                </select>
              </label>
              {vat.vat_period === "quarterly" && (
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  First quarter starts in
                  <select disabled={!editable} value={vat.vat_first_month} onChange={(e) => setVat({ ...vat, vat_first_month: e.target.value })} className="min-h-11 rounded-xl border border-line px-3 font-normal bg-white">
                    {["Jan (Jan–Mar)", "Feb (Feb–Apr)", "Mar (Mar–May)"].map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                  </select>
                </label>
              )}
            </div>
            <p className="text-xs text-muted -mt-2">As on your VAT certificate in EmaraTax. Returns are due 28 days after each period ends.</p>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Invoice language
              <select disabled={!editable} value={vat.invoice_lang} onChange={(e) => setVat({ ...vat, invoice_lang: e.target.value as Settings["invoice_lang"] })} className="min-h-11 rounded-xl border border-line px-3 font-normal bg-white">
                <option value="en_ar">English and Arabic</option>
                <option value="en">English only</option>
              </select>
            </label>
          </div>
        )}
        <Field label="Bill footer" value={billing.bill_footer} onChange={(v) => setBilling({ ...billing, bill_footer: v })} disabled={!editable} />
        {editable && <button className="h-12 rounded-2xl bg-brand text-white font-bold mc-tap">Save details</button>}
      </form>

      <div id="s-brand" className="scroll-mt-6">
        <BrandEditor editable={editable} />
      </div>

      <div id="s-login" className="scroll-mt-6">
        <LoginPageCard editable={editable} />
      </div>

      <div id="s-qr" className="scroll-mt-6">
        <QrOrderingCard editable={editable} />
      </div>

      {showBooking && (
        <div id="s-booking" className="scroll-mt-6">
          {restaurant.business_type === "clinic" ? <ClinicBookingCard editable={editable} /> : <BookingSettingsCard editable={editable} />}
        </div>
      )}

      {mods.tables && (
        <div id="s-tables" className="scroll-mt-6">
          <TablesEditor editable={editable} onError={setError} />
        </div>
      )}

      <div id="s-account" className="scroll-mt-6">
        <SignOutButton />
      </div>
      </div>
      </div>
    </div>
  );
}

function Switch({ label, help, on, disabled, onFlip }: { label: string; help: string; on: boolean; disabled?: boolean; onFlip: () => void }) {
  return (
    <div className="flex items-center gap-4 py-3 border-b border-line last:border-0">
      <div className="flex-1">
        <div className="font-semibold">{label}</div>
        <div className="text-sm text-muted">{help}</div>
      </div>
      <button
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        onClick={onFlip}
        className={`shrink-0 w-13 h-8 rounded-full p-1 flex disabled:opacity-60 ${on ? "bg-ok justify-end" : "bg-[#A8A39A] justify-start"}`}
      >
        <span className="size-6 rounded-full bg-white block" />
      </button>
    </div>
  );
}

function Field({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <input
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-11 rounded-xl border border-line px-3 font-normal disabled:bg-sand"
      />
    </label>
  );
}

function TablesEditor({ editable, onError }: { editable: boolean; onError: (m: string) => void }) {
  const supabase = supabaseBrowser();
  const { confirm } = useNotify();
  const { restaurant } = useStaff();
  const [areas, setAreas] = useState<DiningArea[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [areaName, setAreaName] = useState("");
  const [table, setTable] = useState({ code: "", seats: "4", area_id: "", shape: "auto" as TableShape });

  const load = useCallback(async () => {
    const [a, t] = await Promise.all([
      supabase.from("dining_areas").select("*").eq("restaurant_id", restaurant.id).order("sort"),
      supabase.from("dining_tables").select("*").eq("restaurant_id", restaurant.id).order("sort"),
    ]);
    setAreas((a.data ?? []) as DiningArea[]);
    setTables((t.data ?? []) as DiningTable[]);
  }, [supabase, restaurant.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function addArea(e: React.FormEvent) {
    e.preventDefault();
    if (!areaName.trim()) return;
    const { error } = await supabase.from("dining_areas").insert({ restaurant_id: restaurant.id, name: areaName.trim(), sort: areas.length + 1 });
    if (error) return onError(errorText(error));
    setAreaName("");
    load();
  }

  async function addTable(e: React.FormEvent) {
    e.preventDefault();
    const seats = Number(table.seats);
    if (!table.code.trim() || !Number.isInteger(seats) || seats < 1) return onError("Enter a table name and number of seats.");
    const { error } = await supabase.from("dining_tables").insert({
      restaurant_id: restaurant.id,
      code: table.code.trim(),
      seats,
      shape: table.shape,
      area_id: table.area_id || null,
      sort: tables.length + 1,
    });
    if (error) return onError(error.code === "23505" ? "A table with that name already exists." : errorText(error));
    setTable({ ...table, code: "" });
    load();
  }

  async function setShape(id: string, shape: TableShape) {
    const { error } = await supabase.from("dining_tables").update({ shape }).eq("id", id);
    if (error) return onError(errorText(error));
    load();
  }

  async function remove(kind: "dining_tables" | "dining_areas", id: string, name: string) {
    if (!(await confirm({ title: `Delete ${name}?`, body: "Old bills keep the table name.", confirmLabel: "Delete", danger: true }))) return;
    const { error } = await supabase.from(kind).delete().eq("id", id);
    if (error) onError(errorText(error));
    load();
  }

  return (
    <section className="bg-white rounded-[24px] p-4 flex flex-col gap-3">
      <h2 className="text-xs font-bold tracking-wider text-muted">TABLES</h2>
      {[...areas, { id: "", name: "No area", sort: 999 }].map((a) => {
        const list = tables.filter((t) => (t.area_id ?? "") === a.id);
        if (!a.id && list.length === 0) return null;
        return (
          <div key={a.id || "none"} className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <strong className="text-sm">{a.name}</strong>
              {editable && a.id && (
                <button aria-label={`Delete area ${a.name}`} onClick={() => remove("dining_areas", a.id, a.name)} className="p-2 text-muted">
                  <Trash2 size={15} />
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {list.map((t) => (
                <span key={t.id} className="flex items-center gap-1 border border-line rounded-lg pl-3 text-sm">
                  {t.code} · {t.seats}
                  {editable && (
                    <select aria-label={`Shape of table ${t.code}`} value={t.shape ?? "auto"} onChange={(e) => setShape(t.id, e.target.value as TableShape)} className="min-h-9 bg-transparent text-xs font-semibold text-muted px-1">
                      {TABLE_SHAPES.map((sh) => <option key={sh.value} value={sh.value}>{sh.label}</option>)}
                    </select>
                  )}
                  {editable && (
                    <button aria-label={`Delete table ${t.code}`} onClick={() => remove("dining_tables", t.id, `table ${t.code}`)} className="size-9 grid place-items-center text-muted">
                      <Trash2 size={14} />
                    </button>
                  )}
                </span>
              ))}
              {list.length === 0 && <span className="text-sm text-muted">No tables</span>}
            </div>
          </div>
        );
      })}
      {editable && (
        <>
          <form onSubmit={addTable} className="flex flex-wrap gap-2 pt-2 border-t border-line">
            <input aria-label="Table name" placeholder="Table, e.g. T13" value={table.code} onChange={(e) => setTable({ ...table, code: e.target.value })} className="flex-1 min-w-24 min-h-11 rounded-xl border border-line px-3" />
            <input aria-label="Seats" inputMode="numeric" value={table.seats} onChange={(e) => setTable({ ...table, seats: e.target.value.replace(/\D/g, "") })} className="w-16 min-h-11 rounded-xl border border-line px-3" />
            <select aria-label="Shape" value={table.shape} onChange={(e) => setTable({ ...table, shape: e.target.value as TableShape })} className="min-h-11 rounded-xl border border-line px-2 bg-white">
              {TABLE_SHAPES.map((sh) => <option key={sh.value} value={sh.value}>{sh.label}</option>)}
            </select>
            <select aria-label="Area" value={table.area_id} onChange={(e) => setTable({ ...table, area_id: e.target.value })} className="min-h-11 rounded-xl border border-line px-2 bg-white">
              <option value="">No area</option>
              {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <button className="min-h-11 px-4 rounded-xl border border-ink font-semibold">Add table</button>
          </form>
          <form onSubmit={addArea} className="flex gap-2">
            <input aria-label="New area" placeholder="New area, e.g. Family hall" value={areaName} onChange={(e) => setAreaName(e.target.value)} className="flex-1 min-h-11 rounded-xl border border-line px-3" />
            <button className="min-h-11 px-4 rounded-xl border border-ink font-semibold">Add area</button>
          </form>
        </>
      )}
    </section>
  );
}

function SignOutButton() {
  const router = useRouter();
  const { email } = useStaff();
  return (
    <section className="bg-white rounded-[24px] p-4 flex items-center justify-between gap-3">
      <div className="text-sm min-w-0">
        <div className="font-semibold">Signed in</div>
        <div className="text-muted truncate">{email}</div>
      </div>
      <div className="flex flex-wrap gap-2 justify-end">
      <ChangePasswordButton />
      <button
        onClick={async () => {
          await supabaseBrowser().auth.signOut();
          router.replace("/login");
          router.refresh();
        }}
        className="shrink-0 flex items-center gap-2 min-h-11 px-4 rounded-xl border border-ink font-semibold"
      >
        <LogOut size={18} aria-hidden /> Sign out
      </button>
      </div>
    </section>
  );
}

/** Colours and logo for this business. Changes show at once; Save keeps them. */
function BrandEditor({ editable }: { editable: boolean }) {
  const supabase = supabaseBrowser();
  const { restaurant, reloadRestaurant } = useStaff();
  const { toast } = useNotify();
  const [brand, setBrand] = useState(restaurant.brand_color);
  const [sidebar, setSidebar] = useState(restaurant.sidebar_color);
  const [logo, setLogo] = useState<string | null>(restaurant.logo_url);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const changed = brand !== restaurant.brand_color || sidebar !== restaurant.sidebar_color || logo !== restaurant.logo_url || file;

  // Live preview while choosing.
  useEffect(() => {
    if (HEX_RE.test(brand) && HEX_RE.test(sidebar)) applyTheme(brand, sidebar);
  }, [brand, sidebar]);
  // Leaving the page without saving puts the saved colours back.
  useEffect(() => () => applyTheme(restaurant.brand_color, restaurant.sidebar_color), [restaurant.brand_color, restaurant.sidebar_color]);

  async function save() {
    if (!HEX_RE.test(brand) || !HEX_RE.test(sidebar)) return toast("Colours must look like #1d4ed8.", "error");
    setBusy(true);
    try {
      let logo_url = logo;
      if (file) {
        const bad = imageProblem(file);
        if (bad) throw new Error(bad);
        const ext = imageExt(file);
        const path = `${restaurant.id}/logo-${crypto.randomUUID()}.${ext}`;
        const { error: upErr } = await supabase.storage.from("menu-images").upload(path, file, { upsert: false, contentType: file.type });
        if (upErr) throw upErr;
        logo_url = supabase.storage.from("menu-images").getPublicUrl(path).data.publicUrl;
      }
      const { error } = await supabase
        .from("restaurants")
        .update({ brand_color: brand.toLowerCase(), sidebar_color: sidebar.toLowerCase(), logo_url })
        .eq("id", restaurant.id);
      if (error) throw error;
      setFile(null);
      await reloadRestaurant();
      toast("Colours saved");
    } catch (err) {
      toast(errorText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setBrand(restaurant.brand_color);
    setSidebar(restaurant.sidebar_color);
    setLogo(restaurant.logo_url);
    setFile(null);
  }

  return (
    <section className="bg-white rounded-[24px] p-4 flex flex-col gap-3">
      <h2 className="text-xs font-bold tracking-wider text-muted">COLOURS AND LOGO</h2>
      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
        {BRAND_PRESETS.map((p) => {
          const on = p.brand === brand && p.sidebar === sidebar;
          return (
            <button
              key={p.name}
              type="button"
              disabled={!editable}
              onClick={() => {
                setBrand(p.brand);
                setSidebar(p.sidebar);
              }}
              aria-pressed={on}
              className={`rounded-xl border p-1.5 flex flex-col gap-1 text-xs disabled:opacity-60 ${on ? "border-ink ring-2 ring-ink" : "border-line"}`}
            >
              <span className="flex h-8 rounded-lg overflow-hidden">
                <span className="w-1/3" style={{ background: p.sidebar }} />
                <span className="flex-1" style={{ background: safeBrand(p.brand) }} />
              </span>
              {p.name}
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <ColourField label="Buttons and highlights" value={brand} onChange={setBrand} disabled={!editable} />
        <ColourField label="Side bar (computer)" value={sidebar} onChange={setSidebar} disabled={!editable} />
      </div>
      {HEX_RE.test(brand) && safeBrand(brand) !== brand.toLowerCase() && (
        <p className="text-xs text-muted">This colour is very light, so buttons use a slightly darker shade to keep white text readable.</p>
      )}
      <div className="flex items-center gap-3">
        <span className="size-14 rounded-xl border border-line bg-sand overflow-hidden grid place-items-center text-xs text-muted shrink-0">
          {file ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={URL.createObjectURL(file)} alt="" className="size-full object-cover" />
          ) : logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="size-full object-cover" />
          ) : (
            "Logo"
          )}
        </span>
        <label className={`flex-1 min-h-11 rounded-xl border border-dashed border-line px-3 text-sm flex items-center ${editable ? "cursor-pointer" : "opacity-60"}`}>
          {file ? file.name : logo ? "Replace logo" : "Add a logo (optional)"}
          <input type="file" accept={IMAGE_ACCEPT} disabled={!editable} className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        {(logo || file) && editable && (
          <button type="button" onClick={() => { setLogo(null); setFile(null); }} className="text-xs text-nonveg underline">Remove</button>
        )}
      </div>
      {editable && changed && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={reset} className="min-h-11 rounded-xl border border-line font-semibold">Undo</button>
          <button type="button" disabled={busy} onClick={save} className="min-h-11 rounded-xl bg-brand text-white font-semibold disabled:opacity-60">
            {busy ? "Saving…" : "Save colours"}
          </button>
        </div>
      )}
    </section>
  );
}

function ColourField({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <span className="flex items-center gap-2 min-h-11 rounded-xl border border-line px-2">
        <input
          type="color"
          value={HEX_RE.test(value) ? value : "#000000"}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className="size-8 rounded-md border-0 bg-transparent p-0"
          aria-label={`${label} colour picker`}
        />
        <input
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value.trim())}
          maxLength={7}
          className="w-full min-w-0 font-mono font-normal text-sm outline-none bg-transparent"
          aria-label={`${label} colour code`}
        />
      </span>
    </label>
  );
}
