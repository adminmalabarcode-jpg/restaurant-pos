"use client";

import { useCallback, useEffect, useState } from "react";
import { LogOut, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText } from "@/lib/format";
import type { BusinessType, DiningArea, DiningTable, Modules, Settings } from "@/lib/types";
import { BUSINESS_TYPES, MODULE_LABELS, termsOf } from "@/lib/business";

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
  const [saved, setSaved] = useState("");

  const [info, setInfo] = useState({
    name: restaurant.name,
    address: restaurant.address ?? "",
    phone: restaurant.phone ?? "",
    gstin: restaurant.gstin ?? "",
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
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function changeType(t: BusinessType) {
    setError("");
    const { error } = await supabase.from("restaurants").update({ business_type: t }).eq("id", restaurant.id);
    if (error) return setError(errorText(error));
    await reloadRestaurant();
    ok("Business type changed. Turn features on or off below.");
  }

  function ok(msg: string) {
    setSaved(msg);
    window.setTimeout(() => setSaved(""), 2500);
  }

  async function flip(key: keyof Settings) {
    setError("");
    try {
      await updateSettings({ [key]: !settings[key] } as Partial<Settings>);
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const gst = Number(billing.gst_rate);
    const fee = Number(billing.delivery_fee);
    if (!info.name.trim()) return setError("Business name is required.");
    if (!Number.isFinite(gst) || gst < 0 || gst > 40) return setError("GST rate must be between 0 and 40.");
    if (!Number.isFinite(fee) || fee < 0) return setError("Delivery charge must be 0 or more.");
    const { error } = await supabase
      .from("restaurants")
      .update({
        name: info.name.trim(),
        address: info.address.trim() || null,
        phone: info.phone.trim() || null,
        gstin: info.gstin.trim() || null,
      })
      .eq("id", restaurant.id);
    if (error) return setError(errorText(error));
    try {
      await updateSettings({ gst_rate: gst, delivery_fee: fee, bill_footer: billing.bill_footer.trim() || null });
    } catch (err) {
      return setError(errorText(err));
    }
    await reloadRestaurant();
    ok("Details saved");
  }

  return (
    <div className="p-4 md:p-6 flex flex-col gap-6 max-w-2xl">
      <h1 className="font-display text-2xl font-bold">Settings</h1>
      {!editable && <p className="text-sm text-muted -mt-4">You can see these settings, but you do not have permission to change them.</p>}
      {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
      {saved && <p role="status" className="text-sm text-ok">{saved}</p>}

      <section className="bg-white border border-line rounded-2xl p-4 flex flex-col gap-1">
        <h2 className="text-xs font-bold tracking-wider text-muted mb-1">BUSINESS AND FEATURES</h2>
        <label className="flex flex-col gap-1 text-sm font-semibold pb-3 border-b border-line">
          Type of business
          <select
            value={restaurant.business_type}
            disabled={!editable}
            onChange={(e) => changeType(e.target.value as BusinessType)}
            className="min-h-11 rounded-xl border border-line px-2 font-normal bg-white disabled:bg-sand"
          >
            {BUSINESS_TYPES.map((b) => <option key={b.value} value={b.value}>{b.label} — {b.blurb}</option>)}
          </select>
          <span className="font-normal text-muted">Changes the words used in the app ({terms.catalog}, {terms.takeaway}). Your data stays the same.</span>
        </label>
        {MODULE_LABELS.map((m) => (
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
          <Field label="Default GST rate (%)" value={billing.gst_rate} onChange={(v) => setBilling({ ...billing, gst_rate: v })} disabled={!editable} />
          {mods.delivery && <Field label="Delivery charge (₹)" value={billing.delivery_fee} onChange={(v) => setBilling({ ...billing, delivery_fee: v })} disabled={!editable} />}
        </div>
        <Field label="Bill footer" value={billing.bill_footer} onChange={(v) => setBilling({ ...billing, bill_footer: v })} disabled={!editable} />
        {editable && <button className="min-h-11 rounded-xl bg-brand text-white font-semibold">Save details</button>}
      </form>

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
    if (!window.confirm(`Delete ${name}?`)) return;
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
    </section>
  );
}
