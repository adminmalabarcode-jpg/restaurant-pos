"use client";

import { useCallback, useEffect, useState } from "react";
import { Pencil, Phone, Plus, Search, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useStaff } from "@/lib/staff-context";
import { errorText, money, timeAgo } from "@/lib/format";
import type { Customer } from "@/lib/types";

interface Draft {
  id?: string;
  phone: string;
  name: string;
  gstin: string;
  address: string;
  notes: string;
}
const EMPTY: Draft = { phone: "", name: "", gstin: "", address: "", notes: "" };
const GSTIN_RE = /^[0-9]{2}[A-Z0-9]{13}$/;

export default function CustomersPage() {
  const supabase = supabaseBrowser();
  const { restaurant } = useStaff();
  const [list, setList] = useState<Customer[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("customer_list", { p_restaurant: restaurant.id, p_search: search.trim() });
    if (error) setError(errorText(error));
    setList(
      ((data ?? []) as Customer[]).map((c) => ({ ...c, visits: Number(c.visits ?? 0), spent: Number(c.spent ?? 0) })),
    );
    setLoading(false);
  }, [supabase, restaurant.id, search]);

  useEffect(() => {
    const t = window.setTimeout(load, 250);
    return () => window.clearTimeout(t);
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const phone = draft.phone.replace(/[^0-9+]/g, "");
    const gstin = draft.gstin.trim().toUpperCase();
    if (phone.length < 8) return setError("Enter a valid phone number.");
    if (gstin && !GSTIN_RE.test(gstin)) return setError("GSTIN should be 15 characters, like 32ABCDE1234F1Z5.");
    setBusy(true);
    setError("");
    const row = {
      restaurant_id: restaurant.id,
      phone,
      name: draft.name.trim() || null,
      gstin: gstin || null,
      address: draft.address.trim() || null,
      notes: draft.notes.trim() || null,
    };
    const { error } = draft.id
      ? await supabase.from("customers").update(row).eq("id", draft.id)
      : await supabase.from("customers").insert(row);
    setBusy(false);
    if (error) {
      setError(error.code === "23505" ? "A customer with this phone number already exists." : errorText(error));
      return;
    }
    setDraft(null);
    load();
  }

  return (
    <div className="p-4 md:p-6 flex flex-col gap-4 max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">Customers</h1>
        <button
          onClick={() => {
            setError("");
            setDraft(EMPTY);
          }}
          className="flex items-center gap-2 min-h-11 px-4 rounded-xl bg-brand text-white font-semibold"
        >
          <Plus size={18} /> Add customer
        </button>
      </div>
      <p className="text-sm text-muted -mt-2">
        Customers are saved automatically when you type a phone number on a bill. Next time, their name and GSTIN fill in by themselves.
      </p>

      <label className="flex items-center gap-2 bg-white border border-line rounded-xl px-3 min-h-11">
        <Search size={18} className="text-muted" aria-hidden />
        <span className="sr-only">Search customers</span>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name or phone"
          className="flex-1 min-w-0 bg-transparent outline-none text-sm"
        />
      </label>

      {error && !draft && <p role="alert" className="text-sm text-nonveg">{error}</p>}

      {loading ? (
        <p className="text-muted">Loading…</p>
      ) : list.length === 0 ? (
        <p className="text-muted text-center py-10">{search ? "No customer matches." : "No customers yet."}</p>
      ) : (
        <ul className="bg-white border border-line rounded-2xl divide-y divide-line">
          {list.map((c) => (
            <li key={c.id} className="flex items-center gap-3 p-3">
              <span className="size-11 rounded-full bg-brand-soft text-brand font-bold grid place-items-center shrink-0">
                {(c.name || "?").slice(0, 1).toUpperCase()}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block font-semibold truncate">{c.name || "No name"}</span>
                <span className="block text-sm text-muted truncate">
                  {c.phone}
                  {c.gstin ? ` · GSTIN ${c.gstin}` : ""}
                </span>
                <span className="block text-xs text-muted">
                  {c.visits ? `${c.visits} ${c.visits === 1 ? "bill" : "bills"} · ${money(c.spent ?? 0)}` : "No paid bills yet"}
                  {c.last_visit ? ` · last ${timeAgo(c.last_visit)}` : ""}
                </span>
              </span>
              <a href={`tel:${c.phone}`} aria-label={`Call ${c.name || c.phone}`} className="size-10 grid place-items-center rounded-lg border border-line">
                <Phone size={16} />
              </a>
              <button
                aria-label={`Edit ${c.name || c.phone}`}
                onClick={() => {
                  setError("");
                  setDraft({
                    id: c.id,
                    phone: c.phone,
                    name: c.name ?? "",
                    gstin: c.gstin ?? "",
                    address: c.address ?? "",
                    notes: c.notes ?? "",
                  });
                }}
                className="size-10 grid place-items-center rounded-lg border border-line"
              >
                <Pencil size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {draft && (
        <div className="fixed inset-0 z-40 bg-ink/50 flex items-end sm:items-center justify-center" role="dialog" aria-modal aria-label="Customer details">
          <form onSubmit={save} className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(20px+env(safe-area-inset-bottom))] flex flex-col gap-3 max-h-[95vh] overflow-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold">{draft.id ? "Edit customer" : "Add customer"}</h2>
              <button type="button" aria-label="Close" onClick={() => setDraft(null)} className="size-11 grid place-items-center rounded-xl border border-line">
                <X size={20} />
              </button>
            </div>
            <Field label="Phone" value={draft.phone} inputMode="tel" onChange={(v) => setDraft({ ...draft, phone: v })} />
            <Field label="Name" value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} />
            <Field label="GSTIN (for business bills)" value={draft.gstin} onChange={(v) => setDraft({ ...draft, gstin: v.toUpperCase().replace(/\s/g, "") })} />
            <Field label="Address" value={draft.address} onChange={(v) => setDraft({ ...draft, address: v })} />
            <Field label="Notes" value={draft.notes} onChange={(v) => setDraft({ ...draft, notes: v })} />
            {error && <p role="alert" className="text-sm text-nonveg">{error}</p>}
            <button disabled={busy} className="min-h-12 rounded-xl bg-brand text-white font-bold disabled:opacity-60">
              {busy ? "Saving…" : "Save customer"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  inputMode?: "tel" | "text";
}) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      {label}
      <input value={value} inputMode={inputMode} onChange={(e) => onChange(e.target.value)} className="min-h-11 rounded-xl border border-line px-3 font-normal" />
    </label>
  );
}
