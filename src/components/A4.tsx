"use client";

import { loc } from "@/lib/locale";

/** A printable A4 page (quotations, challans). The Print button saves a PDF too. */
export function A4({ children, ready }: { children: React.ReactNode; ready: boolean }) {
  return (
    <div className="bg-[#eeeef2] min-h-screen py-6 print:bg-white print:py-0">
      <style>{`@page { size: A4; margin: 12mm; } body { background: #fff !important; }`}</style>
      <div className="no-print max-w-[800px] mx-auto px-4 mb-4 flex justify-end">
        <button disabled={!ready} onClick={() => window.print()} className="min-h-11 px-5 rounded-xl bg-ink text-white font-semibold disabled:opacity-50">
          Print or save PDF
        </button>
      </div>
      <div className="max-w-[800px] mx-auto bg-white shadow-sm print:shadow-none p-10 print:p-0 text-[13px] leading-relaxed text-black">{children}</div>
    </div>
  );
}

export function A4Header({ biz, title, no, date }: { biz: { name: string; address: string | null; phone: string | null; gstin: string | null; logo_url?: string | null }; title: string; no: string; date: string }) {
  return (
    <div className="flex justify-between items-start gap-6 pb-5 border-b-2 border-black">
      <div className="flex gap-3 items-start">
        {biz.logo_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={biz.logo_url} alt="" className="size-14 object-contain" />
        )}
        <div>
          <div className="text-xl font-extrabold">{biz.name}</div>
          {biz.address && <div>{biz.address}</div>}
          {biz.phone && <div>Phone: {biz.phone}</div>}
          {biz.gstin && <div>{loc().taxIdName}: {biz.gstin}</div>}
        </div>
      </div>
      <div className="text-right">
        <div className="text-2xl font-extrabold tracking-wide">{title}</div>
        <div className="font-bold">{no}</div>
        <div>{date}</div>
      </div>
    </div>
  );
}
