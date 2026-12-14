/** EAN-13 barcodes: the check digit, the bars, and the price/weight labels printed by shop scales. */

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

export function ean13Check(first12: string) {
  let s = 0;
  for (let i = 0; i < 12; i++) s += Number(first12[i]) * (i % 2 ? 3 : 1);
  return String((10 - (s % 10)) % 10);
}

export function isEan13(code: string) {
  return /^\d{13}$/.test(code) && ean13Check(code.slice(0, 12)) === code[12];
}

/** 95 modules: 1 = bar, 0 = space. */
export function ean13Bits(code: string) {
  const d = code.split("").map(Number);
  const par = PARITY[d[0]];
  let b = "101";
  for (let i = 0; i < 6; i++) b += (par[i] === "L" ? L : G)[d[1 + i]];
  b += "01010";
  for (let i = 0; i < 6; i++) b += R[d[7 + i]];
  return b + "101";
}

/** Code 128 (set B) for codes that are not EAN-13, such as a typed serial or a short code. */
const C128 = [
  "11011001100", "11001101100", "11001100110", "10010011000", "10010001100", "10001001100", "10011001000", "10011000100", "10001100100", "11001001000",
  "11001000100", "11000100100", "10110011100", "10011011100", "10011001110", "10111001100", "10011101100", "10011100110", "11001110010", "11001011100",
  "11001001110", "11011100100", "11001110100", "11101101110", "11101001100", "11100101100", "11100100110", "11101100100", "11100110100", "11100110010",
  "11011011000", "11011000110", "11000110110", "10100011000", "10001011000", "10001000110", "10110001000", "10001101000", "10001100010", "11010001000",
  "11000101000", "11000100010", "10110111000", "10110001110", "10001101110", "10111011000", "10111000110", "10001110110", "11101110110", "11010001110",
  "11000101110", "11011101000", "11011100010", "11011101110", "11101011000", "11101000110", "11100010110", "11101101000", "11101100010", "11100011010",
  "11101111010", "11001000010", "11110001010", "10100110000", "10100001100", "10010110000", "10010000110", "10000101100", "10000100110", "10110010000",
  "10110000100", "10011010000", "10011000010", "10000110100", "10000110010", "11000010010", "11001010000", "11110111010", "11000010100", "10001111010",
  "10100111100", "10010111100", "10010011110", "10111100100", "10011110100", "10011110010", "11110100100", "11110010100", "11110010010", "11011011110",
  "11011110110", "11110110110", "10101111000", "10100011110", "10001011110", "10111101000", "10111100010", "11110101000", "11110100010", "10111011110",
  "10111101110", "11101011110", "11110101110", "11010000100", "11010010000", "11010011100",
];
export function code128Bits(text: string) {
  const vals = [104];
  for (const ch of text) {
    const v = ch.charCodeAt(0) - 32;
    vals.push(v >= 0 && v < 95 ? v : 0);
  }
  let sum = vals[0];
  for (let i = 1; i < vals.length; i++) sum += vals[i] * i;
  vals.push(sum % 103);
  return vals.map((v) => C128[v]).join("") + "1100011101011";
}

/**
 * Labels from a shop weighing scale: 2 + digit 1–9, a 5-digit item code (the product's short code),
 * then 5 digits of weight in grams (or price in paise when the scale prints price), then the check digit.
 * Codes made by this app start with 200, so they never look like a scale label.
 */
export function parseScaleCode(code: string): { plu: string; value: number } | null {
  if (!isEan13(code) || code[0] !== "2" || code[1] === "0") return null;
  return { plu: String(Number(code.slice(2, 7))), value: Number(code.slice(7, 12)) };
}
