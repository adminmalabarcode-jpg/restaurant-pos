"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

interface Biz {
  name: string;
  address: string | null;
  phone: string | null;
  logo_url: string | null;
  brand_color: string;
  sidebar_color: string;
  booking_slug: string | null;
}

/** A4 poster for the counter: scan to book, sign in for points. */
export default function PosterPage() {
  const supabase = supabaseBrowser();
  const [biz, setBiz] = useState<Biz | null | undefined>(undefined);
  const [qrReady, setQrReady] = useState(false);

  useEffect(() => {
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return setBiz(null);
      const { data } = await supabase
        .from("staff_members")
        .select("restaurant:restaurants(name, address, phone, logo_url, brand_color, sidebar_color, booking_slug)")
        .eq("user_id", auth.user.id)
        .eq("active", true)
        .order("created_at")
        .limit(1);
      const r = (data?.[0] as { restaurant: Biz } | undefined)?.restaurant ?? null;
      setBiz(r);
    })();
  }, [supabase]);

  if (biz === undefined) return <p className="p-6 text-muted">Loading…</p>;
  if (!biz?.booking_slug) return <p className="p-6">Set your booking link in Settings → Online booking first.</p>;

  const link = `${window.location.origin}/book/${biz.booking_slug}`;
  const shortLink = link.replace(/^https?:\/\//, "");
  const qr = `https://api.qrserver.com/v1/create-qr-code/?size=700x700&margin=8&ecc=M&data=${encodeURIComponent(link)}`;

  return (
    <div className="bg-[#eeeef2] min-h-screen py-6 print:bg-white print:py-0">
      <style>{`@page { size: A4; margin: 0; } body { background: #fff !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }`}</style>
      <div className="no-print max-w-[794px] mx-auto px-4 mb-4 flex justify-between items-center gap-3">
        <p className="text-sm text-muted">Print on A4 and keep it at the counter or mirror.</p>
        <button disabled={!qrReady} onClick={() => window.print()} className="min-h-11 px-5 rounded-xl bg-ink text-white font-semibold disabled:opacity-50">
          Print or save PDF
        </button>
      </div>
      <div className="w-[794px] h-[1123px] mx-auto bg-white shadow-sm print:shadow-none relative overflow-hidden flex flex-col items-center text-center" style={{ color: "#16151a" }}>
        <div className="w-full pt-16 pb-24 px-12 relative" style={{ background: biz.sidebar_color }}>
          <div aria-hidden className="absolute -right-24 -top-24 size-96 rounded-full opacity-60" style={{ background: biz.brand_color }} />
          <div className="relative flex flex-col items-center gap-4 text-white">
            {biz.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={biz.logo_url} alt="" className="size-24 rounded-3xl object-cover bg-white" />
            ) : (
              <span className="size-24 rounded-3xl bg-white grid place-items-center text-5xl font-extrabold" style={{ color: biz.brand_color }}>
                {biz.name.slice(0, 1)}
              </span>
            )}
            <div className="text-5xl font-extrabold tracking-tight">{biz.name}</div>
            {biz.address && <div className="text-xl opacity-80">{biz.address}</div>}
          </div>
        </div>
        <div className="-mt-14 bg-white rounded-[40px] p-8 shadow-[0_20px_50px_rgba(0,0,0,0.12)] relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt={`QR code for ${link}`} onLoad={() => setQrReady(true)} className="size-[400px]" />
        </div>
        <div className="mt-10 text-6xl font-extrabold tracking-tight">Scan to book</div>
        <div className="mt-4 text-2xl" style={{ color: "#625f6c" }}>Pick your service, stylist and time. No app needed.</div>
        <div className="mt-8 flex gap-10 text-xl font-semibold">
          <span>✓ Free time slots</span>
          <span>✓ Check your points</span>
          <span>✓ Pay at the salon</span>
        </div>
        <div className="mt-auto mb-12 flex flex-col items-center gap-1">
          <div className="text-xl font-bold" style={{ color: biz.brand_color }}>{shortLink}</div>
          {biz.phone && <div className="text-xl" style={{ color: "#625f6c" }}>Call or WhatsApp {biz.phone}</div>}
        </div>
      </div>
    </div>
  );
}
