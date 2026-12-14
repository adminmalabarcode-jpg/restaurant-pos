"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

const ICON: Record<string, string> = {
  setup: "M3 9l1-5h16l1 5M4 9v11h16V9M9 20v-6h6v6",
  add: "M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8",
  buy: "M3 3h2l2.4 12.2a2 2 0 0 0 2 1.8h8.2a2 2 0 0 0 2-1.6L21 8H6",
  label: "M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M13 8v8M17 8v8",
  sell: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  ret: "M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3",
  stock: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  pay: "M1 3h15v13H1zM16 8h4l3 3v5h-7",
};
const STEPS: [string, string, string, string, string][] = [
  ["Pick your kind of shop", "Clothing, grocery, medical, mobile, hardware… The app asks only what your shop needs.", "Choose", "/shop-type", "setup"],
  ["Add your products", "Name, price and cost. Sizes and colours, weight, batch or IMEI if your shop uses them.", "Add products", "/menu", "add"],
  ["Enter what you buy", "Supplier, their bill, how many of each. Stock goes up; what you owe is noted.", "New purchase", "/purchases/new", "buy"],
  ["Print barcode tags", "The app makes a barcode for every item. Print labels and stick them on.", "Print labels", "/barcodes", "label"],
  ["Sell by scanning", "Scan the tag with the counter scanner or the phone camera. Take cash, UPI or card.", "New sale", "/pos", "sell"],
  ["Returns and exchange", "Find the bill, swap the size, or give money back. Stock comes back too.", "Returns", "/returns", "ret"],
  ["Watch your stock", "See what is running low, expiring or not selling. Make an order list in one tap.", "Stock", "/stock", "stock"],
  ["Pay your suppliers", "See who you owe and when. Pay, send an order on WhatsApp, see the account.", "Suppliers", "/suppliers", "pay"],
];

/** How the shop app works: eight steps in the order they happen, each opening its screen. */
export default function HowItWorksPage() {
  return (
    <div className="pb-24 md:pb-8 max-w-[1240px] mx-auto px-4 md:px-8 pt-4 md:pt-6 flex flex-col gap-5">
      <header className="mc-rise">
        <div className="text-xs font-extrabold tracking-[.12em] text-muted">MALABAR CODE · FOR SHOPS</div>
        <h1 className="mt-1 font-display font-medium text-[32px] md:text-[44px] leading-[1.05] tracking-[-0.02em]">How your shop runs in the app</h1>
        <p className="mt-2 text-sm md:text-[15px] text-ink-2">Eight steps, in the order they happen. Tap any step to open its screen.</p>
        <p className="mt-1 text-xs font-bold text-muted">Clothing · Grocery · Medical · Mobile · Hardware · any shop</p>
      </header>
      <ol className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {STEPS.map(([title, body, cta, href, icon], i) => {
          const hi = i === 4;
          return (
            <li key={title} className="mc-rise relative" style={{ animationDelay: `${i * 0.12}s` }}>
              <Link href={href} className={`mc-tap mc-lift h-full rounded-[22px] border p-4 flex flex-col gap-2.5 ${hi ? "bg-sidebar text-[#F3ECE3] border-sidebar" : "bg-white border-line"}`}>
                <div className="flex items-center justify-between">
                  <span className={`size-11 rounded-xl grid place-items-center ${hi ? "bg-bright text-[#1A0D04]" : "bg-[#FFF4E8] text-[#C2410C]"}`}>
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={ICON[icon]} /></svg>
                  </span>
                  <span className={`font-display text-[28px] leading-none ${hi ? "text-[#A89E92]" : "text-muted"}`}>{i + 1}</span>
                </div>
                <b className="text-[16px] leading-tight">{title}</b>
                <span className={`text-sm leading-snug flex-1 ${hi ? "text-[#CFC4B6]" : "text-ink-2"}`}>{body}</span>
                <span className={`text-sm font-extrabold inline-flex items-center gap-1 ${hi ? "text-[#FDBA74]" : "text-[#C2410C]"}`}>{cta}<ArrowRight size={15} aria-hidden /></span>
              </Link>
              {i < STEPS.length - 1 && (i + 1) % 4 !== 0 && <span aria-hidden className="hidden lg:block absolute top-1/2 -right-3 w-3 h-0.5 bg-[#FDBA74] overflow-hidden"><span className="block size-1.5 rounded-full bg-bright animate-[mc-travel_1.6s_linear_infinite]" style={{ position: "relative", animationDelay: `${i * 0.3}s` }} /></span>}
            </li>
          );
        })}
      </ol>
      <div className="grid md:grid-cols-3 gap-3">
        {[["EVERY SALE", "Stock goes down, money is counted by cash, UPI and card, and profit is worked out from the cost price."], ["EVERY PURCHASE", "Stock goes up, and what you owe that supplier is added, with the date it’s due."], ["EVERY EVENING", "Home shows the day: sales, profit, who owes you, whom you owe, and what to reorder."]].map(([t, b], i) => (
          <div key={t} className="mc-rise rounded-[22px] bg-[#FFF4E8] border border-[#FED7AA] p-4" style={{ animationDelay: `${1 + i * 0.1}s` }}>
            <span className="text-xs font-extrabold tracking-[.1em] text-[#C2410C]">{t}</span>
            <p className="mt-1.5 text-sm text-ink">{b}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
