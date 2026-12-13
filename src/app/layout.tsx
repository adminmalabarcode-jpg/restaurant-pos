import type { Metadata, Viewport } from "next";
import { Fraunces, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { NotifyProvider } from "@/components/Notify";

// One family for text and headings; numbers line up (tabular) via globals.css.
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-jakarta" });
// Headings: a warm serif for the premium look.
const fraunces = Fraunces({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-fraunces" });

export const metadata: Metadata = {
  title: "Malabar Code",
  description: "Billing and business app for shops, restaurants, salons, lodges and clinics",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: "#161412",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${jakarta.variable} ${fraunces.variable}`}>
      <body className="font-sans antialiased">
        <NotifyProvider>{children}</NotifyProvider>
      </body>
    </html>
  );
}
