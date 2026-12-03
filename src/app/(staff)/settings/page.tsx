"use client";

import { BookingSettingsCard } from "@/components/salon/BookingSettings";
import { ChangePasswordButton } from "@/components/auth/PasswordTools";
import { useCallback, useEffect, useState } from "react";
import { LogOut, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText } from "@/lib/format";
import type { DiningArea, DiningTable, Modules, Settings } from "@/lib/types";
import { BUSINESS_TYPES, MODULE_LABELS, termsOf } from "@/lib/business";
import { BRAND_PRESETS, HEX_RE, applyTheme, safeBrand } from "@/lib/theme";
import { useNotify } from "@/components/Notify";

const TOGGLES: { key: keyof Settings; label: string; help: string; needs?: keyof Modules; restaurantOnly?: boolean }[] = [
  { key: "show_images_pos", label: "Show item images (POS)", help: "Menu cards on the billing screen show the dish photo. Turn off for a compact list." },
  { key: "show_images_qr", label: "Show item images (guest QR menu)", help: "Guests see dish photos when they scan the table QR.", restaurantOnly: true },
  { key: "auto_print_bill", label: "Auto-print bill after settling", help: "The bill prints as soon as payment is taken." },
  { key: "auto_send_kot", label: "Send KOT when settling", help: "Settling a bill also sends any new items to the kitchen.", needs: "kot" },
  { key: "print_kot", label: "Print KOT slips", help: "Print a paper slip for every KOT. Turn off if the kitchen works only from the Kitchen screen.", needs: "kot" },
];

export default function SettingsPage() {
  const supabase = supabaseBrowser();
  const { restaurant, settings, can, updateSettings, reloadRestaurant } = useStaff();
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
  });
  const [billing, setBilling] = useState({
    gst_rate: String(settings.gst_rate),
    delivery_fee: String(settings.delivery_fee),
    bill_footer: settings.bill_footer ?? "",
  });

  const terms = termsOf(restaurant.business_type);
  const mods = settings.modules;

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
    if (!Number.isFinite(gst) || gst < 0 || gst > 40) return toast("GST rate must be between 0 and 40.", "error");
    if (!Number.isFinite(fee) || fee < 0) return toast("Delivery charge must be 0 or more.", "error");
    const { error } = await supabase
      .from("restaurants")
      .update({
        name: info.name.trim(),
        address: info.address.trim() || null,
        phone: info.phone.trim() || null,
        gstin: info.gstin.trim() || null,
        upi_id: info.upi_id.trim() || null,
      })
      .eq("id", restaurant.id);
    if (error) return toast(errorText(error), "error");
    try {
      await updateSettings({ gst_rate: gst, delivery_fee: fee, bill_footer: billing.bill_footer.trim() || null });
    } catch (err) {
      return toast(errorText(err), "error");
    }
    await reloadRestaurant();
    ok("Details saved");
  }

  return (
    <div className="p-4 md:p-6 flex flex-col gap-6 max-w-2xl">
      <h1 className="font-display text-2xl font-bold">Settings</h1>
      {!editable && <p className="text-sm text-muted -mt-4">You can see these settings, but you do not have permission to change them.</p>}
      {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}

      <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-1">
        <h2 className="text-xs font-bold tracking-wider text-muted mb-1">BUSINESS AND FEATURES</h2>
        <div className="pb-3 border-b border-line text-sm flex flex-col gap-1">
          <div className="flex justify-between gap-3"><span className="text-muted">Type</span><span className="font-semibold">{BUSINESS_TYPES.find((b) => b.value === restaurant.business_type)?.label}</span></div>
          <div className="flex justify-between gap-3">
            <span className="text-muted">Plan</span>
            <span className="font-semibold">
              {restaurant.status === "trial" ? "Free trial" : restaurant.status === "suspended" ? "Paused" : "Active"}
              {restaurant.valid_until ? ` · until ${new Date(restaurant.valid_until).toLocaleDateString("en-IN")}` : ""}
            </span>
          </div>
          <div className="flex justify-between gap-3"><span className="text-muted">Staff logins</span><span className="font-semibold">up to {restaurant.max_staff}</span></div>
          <span className="text-muted">Your software provider sets the type, plan and which features you get.</span>
        </div>
        {MODULE_LABELS.filter((m) => allowed?.[m.key] !== false).map((m) => (
          <Switch key={m.key} label={m.label} help={m.hint} on={mods[m.key]} disabled={!editable} onFlip={() => flipModule(m.key)} />
        ))}
      </section>

      <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-1">
        <h2 className="text-xs font-bold tracking-wider text-muted mb-1">{terms.catalog.toUpperCase()} AND PRINTING</h2>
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

      <form onSubmit={saveDetails} className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-3">
        <h2 className="text-xs font-bold tracking-wider text-muted">{terms.business.toUpperCase()} AND BILL</h2>
        <Field label={`${terms.business} name`} value={info.name} onChange={(v) => setInfo({ ...info, name: v })} disabled={!editable} />
        <Field label="Address (printed on bill)" value={info.address} onChange={(v) => setInfo({ ...info, address: v })} disabled={!editable} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone" value={info.phone} onChange={(v) => setInfo({ ...info, phone: v })} disabled={!editable} />
          <Field label="GSTIN" value={info.gstin} onChange={(v) => setInfo({ ...info, gstin: v })} disabled={!editable} />
          <Field label="UPI ID (for payment reminders)" value={info.upi_id} onChange={(v) => setInfo({ ...info, upi_id: v.trim() })} disabled={!editable} />
          <Field label="Default GST rate (%)" value={billing.gst_rate} onChange={(v) => setBilling({ ...billing, gst_rate: v })} disabled={!editable} />
          {mods.delivery && <Field label="Delivery charge (₹)" value={billing.delivery_fee} onChange={(v) => setBilling({ ...billing, delivery_fee: v })} disabled={!editable} />}
        </div>
        <Field label="Bill footer" value={billing.bill_footer} onChange={(v) => setBilling({ ...billing, bill_footer: v })} disabled={!editable} />
        {editable && <button className="min-h-11 rounded-xl bg-brand text-white font-semibold">Save details</button>}
      </form>

      <BrandEditor editable={editable} />

      {mods.appointments && restaurant.allowed_modules?.appointments !== false && <BookingSettingsCard editable={editable} />}

      {mods.tables && <TablesEditor editable={editable} onError={setError} />}

      <SignOutButton />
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
  const [table, setTable] = useState({ code: "", seats: "4", area_id: "" });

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
      area_id: table.area_id || null,
      sort: tables.length + 1,
    });
    if (error) return onError(error.code === "23505" ? "A table with that name already exists." : errorText(error));
    setTable({ ...table, code: "" });
    load();
  }

  async function remove(kind: "dining_tables" | "dining_areas", id: string, name: string) {
    if (!(await confirm({ title: `Delete ${name}?`, body: "Old bills keep the table name.", confirmLabel: "Delete", danger: true }))) return;
    const { error } = await supabase.from(kind).delete().eq("id", id);
    if (error) onError(errorText(error));
    load();
  }

  return (
    <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-3">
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
    <section className="bg-white border border-line rounded-2xl p-4 flex items-center justify-between gap-3">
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
        const ext = (file.name.split(".").pop() || "png").toLowerCase();
        const path = `${restaurant.id}/logo-${crypto.randomUUID()}.${ext}`;
        const { error: upErr } = await supabase.storage.from("menu-images").upload(path, file, { upsert: false });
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
    <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-3">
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
          <input type="file" accept="image/*" disabled={!editable} className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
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
