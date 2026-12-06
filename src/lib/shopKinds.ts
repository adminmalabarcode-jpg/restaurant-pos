/** Kinds of shop. Picking one adds its usual categories and units (nothing is removed). */
export const SHOP_KINDS: { key: string; label: string; hint: string }[] = [
  { key: "grocery", label: "Grocery / Supermarket", hint: "Rice, oil, spices, snacks · kg, litre, packet" },
  { key: "hardware", label: "Hardware / Building materials", hint: "Cement, steel, tiles, pipes · bag, ton, sq.ft" },
  { key: "electronics", label: "Mobile / Electronics", hint: "Mobiles, accessories, repairs · piece, set" },
  { key: "fashion", label: "Textiles / Fashion", hint: "Men, women, kids, sarees · piece, metre" },
  { key: "pharmacy", label: "Medical store", hint: "Tablets, syrups, surgical · strip, bottle" },
  { key: "stationery", label: "Stationery / Books", hint: "Notebooks, pens, office · packet, ream" },
  { key: "bakery", label: "Bakery / Sweets", hint: "Cakes, breads, sweets · kg, piece" },
  { key: "general", label: "Other shop", hint: "Start with General and add your own" },
];

/** Units where 2.5 or 0.75 makes sense. */
export const DECIMAL_UNITS = ["kg", "g", "litre", "ml", "m", "ft", "sqft", "cft", "ton"];
