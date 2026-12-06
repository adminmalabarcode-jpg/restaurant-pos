/** Per-business colours. The app's Tailwind colours read these CSS variables. */

export const BRAND_PRESETS: { name: string; brand: string; sidebar: string }[] = [
  { name: "Saffron", brand: "#c2410c", sidebar: "#1c1b19" },
  { name: "Teal", brand: "#0f766e", sidebar: "#0f2a28" },
  { name: "Royal blue", brand: "#1d4ed8", sidebar: "#111a33" },
  { name: "Green", brand: "#15803d", sidebar: "#12261a" },
  { name: "Maroon", brand: "#9f1239", sidebar: "#2a0f18" },
  { name: "Purple", brand: "#7e22ce", sidebar: "#1f1030" },
  { name: "Gold", brand: "#a16207", sidebar: "#2a2110" },
  { name: "Slate", brand: "#334155", sidebar: "#0f172a" },
  { name: "Light", brand: "#c2410c", sidebar: "#f4f2ee" },
];

export const DEFAULT_BRAND = "#c2410c";
export const DEFAULT_SIDEBAR = "#1c1b19";
export const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function toHex([r, g, b]: number[]) {
  return "#" + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
}
/** Mix a colour with another; t = 0 keeps a, t = 1 gives b. */
function mix(a: string, b: string, t: number) {
  const x = rgb(a), y = rgb(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
}
function luminance(hex: string) {
  const c = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
/** A livelier version of the brand for fills that carry no small text (charts, the active menu pill). */
export function brightOf(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0;
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const L = Math.min(Math.max(l + 0.12, 0.5), 0.6), S = Math.max(s, 0.8);
  const c = (1 - Math.abs(2 * L - 1)) * S, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = L - c / 2;
  const [r1, g1, b1] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return toHex([(r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255]);
}

export function contrast(a: string, b: string) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Button colours must stay readable with white text; very light picks are darkened. */
export function safeBrand(hex: string) {
  let c = HEX_RE.test(hex) ? hex : DEFAULT_BRAND;
  for (let i = 0; i < 10 && contrast(c, "#ffffff") < 4.5; i++) c = mix(c, "#000000", 0.12);
  return c;
}

/** Light or dark screens, chosen per person on this device ("system" follows the phone or computer). */
export type ThemeMode = "light" | "dark" | "system";
const MODE_KEY = "pos-theme";

export function getThemeMode(): ThemeMode {
  try {
    const m = localStorage.getItem(MODE_KEY);
    return m === "dark" || m === "system" ? m : "light";
  } catch {
    return "light";
  }
}

export function isDark(mode: ThemeMode = getThemeMode()) {
  if (mode === "system") return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  return mode === "dark";
}

let lastBrand = DEFAULT_BRAND;
let lastSidebar = DEFAULT_SIDEBAR;

export function setThemeMode(mode: ThemeMode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* private mode: the choice lasts for this visit */
  }
  applyTheme(lastBrand, lastSidebar, mode);
}

export function themeVars(brandHex: string, sidebarHex: string, dark = false): Record<string, string> {
  const brand = safeBrand(brandHex);
  const card = "#17181d";
  const sidebar = HEX_RE.test(sidebarHex) ? sidebarHex : DEFAULT_SIDEBAR;
  const darkSidebar = luminance(sidebar) < 0.4;
  const bright = brightOf(HEX_RE.test(brandHex) ? brandHex : DEFAULT_BRAND);
  return {
    "--color-brand": brand,
    "--color-bright": bright,
    "--color-on-bright": contrast(bright, "#161616") >= contrast(bright, "#ffffff") ? "#161616" : "#ffffff",
    "--color-brand-dark": mix(brand, "#000000", 0.2),
    "--color-brand-soft": dark ? mix(brand, card, 0.8) : mix(brand, "#ffffff", 0.93),
    "--color-brand-line": dark ? mix(brand, card, 0.5) : mix(brand, "#ffffff", 0.7),
    // Brand-coloured text: lighter on dark screens so it stays readable
    "--color-brand-text": dark ? mix(brand, "#ffffff", 0.5) : brand,
    "--color-sidebar": sidebar,
    "--color-sidebar-fg": darkSidebar ? "#f4f2ee" : "#1c1b19",
    // Highlight for the active tab and the business name in the sidebar
    "--color-sidebar-accent": darkSidebar ? mix(brand, "#ffffff", 0.55) : brand,
    "--color-sidebar-hover": darkSidebar ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.06)",
  };
}

export function applyTheme(brandHex: string, sidebarHex: string, mode: ThemeMode = getThemeMode()) {
  lastBrand = brandHex;
  lastSidebar = sidebarHex;
  const root = document.documentElement;
  const dark = isDark(mode);
  root.dataset.theme = dark ? "dark" : "light";
  for (const [k, v] of Object.entries(themeVars(brandHex, sidebarHex, dark))) root.style.setProperty(k, v);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", HEX_RE.test(sidebarHex) ? sidebarHex : DEFAULT_SIDEBAR);
}
