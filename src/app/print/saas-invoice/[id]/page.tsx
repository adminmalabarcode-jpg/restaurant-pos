"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import { A4 } from "@/components/A4";
import { METHOD_LABEL, price, type SaasInvoice } from "@/lib/billing";

const d = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");

/** Malabar Code's tax invoice to a business for its plan. */
export default function SaasInvoicePrint() {
  const supabase = supabaseBrowser();
  const { id } = useParams<{ id: string }>();
  const [inv, setInv] = useState<SaasInvoice | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    supabase
      .from("saas_invoices")
      .select("*")
      .eq("id", id)
      .single()
      .then(({ data, error: e }) => (e || !data ? setError(errorText(e) || "Invoice not found") : setInv(data as SaasInvoice)));
  }, [id, supabase]);

  if (error) return <p className="p-6 text-nonveg">{error}</p>;
  const s = inv?.seller ?? {};
  const b = inv?.buyer ?? {};
  const taxed = Number(inv?.tax_rate ?? 0) > 0;
  const exportInv = b.country && b.country !== "IN";

  return (
    <A4 ready={Boolean(inv)}>
      {inv && (
        <>
          <div className="flex justify-between items-start gap-6 pb-5 border-b-2 border-black">
            <div>
              <div className="text-xl font-extrabold">{s.name || "Malabar Code"}</div>
              {s.address && <div className="whitespace-pre-line">{s.address}</div>}
              {s.phone && <div>Phone: {s.phone}</div>}
              {s.email && <div>Email: {s.email}</div>}
              {s.gstin && <div>GSTIN: {s.gstin}</div>}
            </div>
            <div className="text-right">
              <div className="text-xl font-extrabold">{taxed ? "TAX INVOICE" : "INVOICE"}</div>
              <div>No. <strong>{inv.invoice_no ?? "Not paid"}</strong></div>
              <div>Date {d(inv.paid_at ?? inv.created_at)}</div>
              {inv.status !== "paid" && <div className="font-bold text-[#B42318] uppercase">{inv.status === "void" ? "Cancelled" : "Unpaid"}</div>}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-6 py-4">
            <div>
              <div className="text-xs font-bold uppercase text-[#555]">Billed to</div>
              <div className="font-bold">{b.name}</div>
              {b.address && <div className="whitespace-pre-line">{b.address}</div>}
              {b.phone && <div>Phone: {b.phone}</div>}
              {b.gstin && <div>{b.country === "AE" ? "TRN" : "GSTIN"}: {b.gstin}</div>}
            </div>
            <div className="text-right">
              {inv.period_start && (
                <div>
                  Service period
                  <br />
                  <strong>
                    {d(inv.period_start)} – {d(inv.period_end)}
                  </strong>
                </div>
              )}
              {inv.method && <div className="mt-2">Paid by {METHOD_LABEL[inv.method] ?? inv.method}</div>}
              {(inv.rzp_payment_id || inv.reference) && <div className="text-xs">Ref: {inv.rzp_payment_id || inv.reference}</div>}
            </div>
          </div>

          <table className="w-full border-collapse">
            <thead>
              <tr className="border-y border-black text-left">
                <th className="py-2 pr-2">Description</th>
                <th className="py-2 pr-2">SAC</th>
                <th className="py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-[#ccc]">
                <td className="py-2 pr-2">
                  Malabar Code software subscription: {inv.plan_name} plan, {inv.cycle === "year" ? "12 months" : "1 month"}
                </td>
                <td className="py-2 pr-2">998314</td>
                <td className="py-2 text-right">{price(inv.amount, inv.currency)}</td>
              </tr>
            </tbody>
          </table>

          <div className="flex justify-end mt-4">
            <div className="w-72 flex flex-col gap-1">
              <div className="flex justify-between">
                <span>Taxable value</span>
                <span>{price(inv.amount, inv.currency)}</span>
              </div>
              {Number(inv.cgst) > 0 && (
                <>
                  <div className="flex justify-between">
                    <span>CGST 9%</span>
                    <span>{price(inv.cgst, inv.currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>SGST 9%</span>
                    <span>{price(inv.sgst, inv.currency)}</span>
                  </div>
                </>
              )}
              {Number(inv.igst) > 0 && (
                <div className="flex justify-between">
                  <span>IGST 18%</span>
                  <span>{price(inv.igst, inv.currency)}</span>
                </div>
              )}
              <div className="flex justify-between text-lg font-extrabold border-t border-black pt-1">
                <span>Total</span>
                <span>{price(inv.total, inv.currency)}</span>
              </div>
            </div>
          </div>

          <p className="mt-8 text-xs text-[#555]">
            {exportInv
              ? "Export of services. Supply meant for export under LUT without payment of integrated tax."
              : taxed
                ? "Tax is payable on reverse charge: No."
                : "The supplier is not registered under GST, so no GST is charged."}
          </p>
          <div className="mt-12 text-right">
            For {s.name || "Malabar Code"}
            <br />
            <span className="text-xs text-[#555]">This is a computer-generated invoice and needs no signature.</span>
          </div>
        </>
      )}
    </A4>
  );
}
