import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// /api/channel/ and /api/billing/ routes check their own signature, token or session
// (Razorpay's webhook arrives with no sign-in, so it must not be sent to /login).
const PUBLIC_PATHS = ["/site.html", "/login", "/admin/login", "/book/", "/visit/", "/reset-password", "/api/channel/", "/api/billing/", "/api/leads", "/consent/", "/q/", "/api/qr/"];

// The app's own top-level pages. Any other single-word path is a business's own sign-in link (/<slug>).
// Keep in step with reserved_slug() in the database.
const APP_PAGES = new Set([
  "admin", "api", "book", "consent", "login", "print", "reset-password", "visit", "home", "more", "pos", "tables", "calendar",
  "held", "kitchen", "quotes", "challans", "returns", "customers", "khata", "offers", "reminders", "stock", "purchases",
  "menu", "shift", "reports", "vat", "commission", "rooms", "staff", "settings", "clinic", "icons", "favicon.ico",
  "manifest.webmanifest", "_next", "www", "app", "terms", "privacy", "refund", "help", "plan", "leads", "q", "qr-orders",
]);
function isBusinessLogin(path: string) {
  const m = /^\/([a-z0-9][a-z0-9-]{0,62})\/?$/i.exec(path);
  return Boolean(m && !APP_PAGES.has(m[1]!.toLowerCase()));
}

// The marketing site lives on the bare domain; the app on app.malabarcode.com.
const SITE_HOSTS = new Set(["malabarcode.com", "www.malabarcode.com"]);
const APP_ORIGIN = "https://app.malabarcode.com";

// Terms, privacy and refund policy: static pages, open to everyone on both domains.
const LEGAL = new Set(["/terms", "/privacy", "/refund"]);

export async function middleware(request: NextRequest) {
  const legal = request.nextUrl.pathname.replace(/\.html$|\/$/, "");
  if (LEGAL.has(legal)) return NextResponse.rewrite(new URL(`${legal}.html`, request.url));
  const host = (request.headers.get("host") ?? "").toLowerCase().split(":")[0]!;
  if (SITE_HOSTS.has(host)) {
    const p = request.nextUrl.pathname;
    if (p === "/" || p === "/index.html") return NextResponse.rewrite(new URL("/site.html", request.url));
    if (p === "/site.html") return NextResponse.next();
    // Any app address typed on the bare domain (/login, /test-shop, …) goes to the app.
    return NextResponse.redirect(new URL(p + request.nextUrl.search, APP_ORIGIN));
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options?: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const brandLogin = isBusinessLogin(path);
  const isPublic = brandLogin || PUBLIC_PATHS.some((p) => path.startsWith(p));

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    // The Control Center has its own sign-in page.
    url.pathname = path.startsWith("/admin") ? "/admin/login" : "/login";
    url.search = "";
    if (!path.startsWith("/admin")) url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  if (user && (path === "/login" || brandLogin)) {
    const url = request.nextUrl.clone();
    url.pathname = "/home";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  // Everything except Next internals, static files and the PWA manifest.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|robots.txt|sitemap.xml|icons/).*)"],
};
