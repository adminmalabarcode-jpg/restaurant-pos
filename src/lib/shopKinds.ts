/** Kinds of shop. Picking one adds its usual categories and units (nothing is removed) and turns on what that shop needs. */
export interface ShopKind {
  key: string;
  label: string;
  hint: string;
  headline: string;
  icon: string;
  groups: [string, string[]][];
  example: string;
}

export const SHOP_KINDS: ShopKind[] = [
  {
    key: "fashion", label: "Clothing / Fashion", hint: "Sizes and colours, barcode tags, exchanges", headline: "Every design comes in sizes and colours",
    icon: "M20.4 7.2L16 4l-1.5 2a3 3 0 0 1-5 0L8 4 3.6 7.2l2 3.4L7 10v10h10V10l1.4.6z",
    groups: [["WHEN YOU ADD A PRODUCT", ["Size and colour grid", "Brand", "Style / design no.", "MRP"]], ["AT THE COUNTER", ["Scan tag", "Pick size and colour", "Exchange in 7 days"]], ["WHEN STOCK ARRIVES", ["Enter qty per size", "Print barcode tags"]], ["UNITS", ["piece", "pair", "metre", "set"]]],
    example: "A Linen kurta in S, M, L, XL and 5 colours is one product with 20 boxes of stock. The bill says “Linen kurta · M · Navy”.",
  },
  {
    key: "footwear", label: "Footwear", hint: "Shoe sizes, pairs, colours", headline: "Every model comes in sizes",
    icon: "M3 17h18v3H3zM3 17l2-9 5 2 3-4 3 6 5 2v3",
    groups: [["WHEN YOU ADD A PRODUCT", ["Size run (6–11)", "Colour", "Brand"]], ["AT THE COUNTER", ["Pick size", "Exchange"]], ["WHEN STOCK ARRIVES", ["Qty per size"]], ["UNITS", ["pair"]]],
    example: "One model, sizes 6 to 11, each with its own stock.",
  },
  {
    key: "grocery", label: "Grocery / Supermarket", hint: "Loose items by weight, expiry, quick scan", headline: "Fast scanning, loose items and dates",
    icon: "M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2",
    groups: [["WHEN YOU ADD A PRODUCT", ["Sold loose (per kg)", "Short code", "MRP", "Expiry on"]], ["AT THE COUNTER", ["Type weight: 0.750 kg", "Scan barcode", "Weighing-scale labels"]], ["WHEN STOCK ARRIVES", ["Batch and expiry date", "Free items in scheme"]], ["UNITS", ["kg", "g", "litre", "packet", "box"]]],
    example: "Type 0.750 for onions at ₹40 a kg and the line shows ₹30. Packets that expire soon show in Stock.",
  },
  {
    key: "pharmacy", label: "Medical store", hint: "Batch and expiry, prescriptions, strips", headline: "Batches, dates and prescriptions",
    icon: "M10.5 20.5l10-10a5 5 0 0 0-7-7l-10 10a5 5 0 0 0 7 7zM8.5 8.5l7 7",
    groups: [["WHEN YOU ADD A PRODUCT", ["Salt / composition", "Schedule H, H1", "Pack: strip of 15", "Rack"]], ["AT THE COUNTER", ["Picks the batch that expires first", "Doctor and patient for Rx", "Sell loose tablets"]], ["WHEN STOCK ARRIVES", ["Batch no.", "Expiry", "MRP", "Free qty"]], ["UNITS", ["strip", "tablet", "bottle", "tube"]]],
    example: "Scan a strip and the app picks the batch expiring first. A Schedule H sale asks for the doctor’s name and keeps the register.",
  },
  {
    key: "electronics", label: "Mobile / Electronics", hint: "IMEI and serial numbers, warranty", headline: "Each phone has its own number",
    icon: "M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM12 18h.01",
    groups: [["WHEN YOU ADD A PRODUCT", ["Brand and model", "RAM / storage", "Warranty months"]], ["AT THE COUNTER", ["Pick the IMEI", "Warranty on the bill", "Exchange old phone"]], ["WHEN STOCK ARRIVES", ["Scan each IMEI / serial"]], ["UNITS", ["piece", "set"]]],
    example: "Buy 10 phones, scan 10 IMEIs. Sell one and the bill carries its IMEI, so a warranty claim finds it in seconds.",
  },
  {
    key: "hardware", label: "Hardware / Building", hint: "Bags, tons, sq.ft, contractor prices", headline: "Big orders, many units, trade prices",
    icon: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z",
    groups: [["WHEN YOU ADD A PRODUCT", ["Retail / wholesale / contractor price", "HSN"]], ["AT THE COUNTER", ["Quotations", "Delivery challan", "Sell on credit"]], ["WHEN STOCK ARRIVES", ["Qty in bag, ton, sq.ft"]], ["UNITS", ["bag", "ton", "kg", "sq.ft", "ft", "box"]]],
    example: "Cement at ₹390 retail and ₹372 for contractors. Quote first, turn it into a bill, send a challan with the lorry.",
  },
  {
    key: "electrical", label: "Electricals", hint: "Wires by metre, brands, warranty", headline: "Metres, brands and warranty",
    icon: "M13 2L3 14h9l-1 8 10-12h-9z",
    groups: [["WHEN YOU ADD A PRODUCT", ["Brand", "Warranty months"]], ["AT THE COUNTER", ["Sell wire by metre", "Contractor price"]], ["WHEN STOCK ARRIVES", ["Coils and boxes"]], ["UNITS", ["m", "coil", "piece", "box"]]],
    example: "Sell 23 m from a 90 m coil; stock shows 67 m left.",
  },
  {
    key: "stationery", label: "Stationery / Books", hint: "Packs, school lists, ISBN", headline: "Many small items, quick",
    icon: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5",
    groups: [["WHEN YOU ADD A PRODUCT", ["Pack size", "Barcode / ISBN"]], ["AT THE COUNTER", ["Scan", "Search by name"]], ["WHEN STOCK ARRIVES", ["Qty, cost, MRP"]], ["UNITS", ["piece", "pack", "ream"]]],
    example: "Scan the book’s ISBN once when you add it; every copy is found by it after that.",
  },
  {
    key: "bakery", label: "Bakery / Sweets", hint: "By kg or piece, made today", headline: "Weights and same-day items",
    icon: "M4 11a8 8 0 0 1 16 0v2H4zM6 13v7h12v-7",
    groups: [["WHEN YOU ADD A PRODUCT", ["Sold by kg or piece", "Best before (batch date)"]], ["AT THE COUNTER", ["Type weight", "Scan scale labels"]], ["WHEN STOCK ARRIVES", ["Made today: qty"]], ["UNITS", ["kg", "g", "piece", "box"]]],
    example: "Half a kilo of halwa: type 0.5, and the line works out the price.",
  },
  {
    key: "general", label: "Other shop", hint: "Start simple, add what you need", headline: "Simple to start",
    icon: "M3 9l1-5h16l1 5M4 9v11h16V9M9 20v-6h6v6",
    groups: [["WHEN YOU ADD A PRODUCT", ["Name, price, tax", "Barcode (made for you)"]], ["AT THE COUNTER", ["Search or scan"]], ["WHEN STOCK ARRIVES", ["Qty and cost"]], ["UNITS", ["piece", "pack", "kg"]]],
    example: "Every product gets a barcode. Sizes, weights, batches or serial numbers can be turned on for any product.",
  },
];

/** What a kind of shop uses, so screens show only the right fields. */
export function kindFeatures(kind: string | null | undefined) {
  const k = kind ?? "general";
  return {
    kind: k,
    variants: k === "fashion" || k === "footwear",
    loose: k === "grocery" || k === "bakery" || k === "electrical" || k === "hardware",
    batches: k === "pharmacy" || k === "grocery" || k === "bakery",
    serials: k === "electronics",
    levels: k === "hardware" || k === "electrical",
    rx: k === "pharmacy",
    warranty: k === "electronics" || k === "electrical",
  };
}

export function kindLabel(kind: string | null | undefined) {
  return SHOP_KINDS.find((x) => x.key === kind)?.label ?? "Shop";
}

/** Units where 2.5 or 0.75 makes sense. */
export const DECIMAL_UNITS = ["kg", "g", "litre", "ml", "m", "ft", "sqft", "cft", "ton"];

/** Size runs offered when making sizes. */
export const SIZE_RUNS: Record<string, string[]> = {
  Clothing: ["XS", "S", "M", "L", "XL", "XXL"],
  Waist: ["28", "30", "32", "34", "36", "38"],
  Shirt: ["38", "40", "42", "44"],
  Kids: ["2-3Y", "4-5Y", "6-7Y", "8-9Y", "10-11Y"],
  Shoes: ["6", "7", "8", "9", "10", "11"],
  "Free size": ["Free"],
};

export const COLOURS: [string, string][] = [
  ["Black", "#1C1814"], ["White", "#F4F1EA"], ["Navy", "#1E3A5F"], ["Blue", "#2563EB"], ["Grey", "#8C8C8C"], ["Red", "#B91C1C"], ["Maroon", "#7F1D1D"],
  ["Pink", "#EC4899"], ["Green", "#15803D"], ["Olive", "#5B6B3A"], ["Yellow", "#EAB308"], ["Mustard", "#C99A2E"], ["Beige", "#D6C3A5"], ["Brown", "#7C4A2D"], ["Rust", "#B4532A"], ["Teal", "#0F766E"],
];
