export type StaffRole = "owner" | "manager" | "cashier" | "waiter" | "kitchen";
export type OrderType = "dine_in" | "takeaway" | "delivery";
export type OrderStatus = "open" | "held" | "settled" | "cancelled";
export type PaymentMethod = "cash" | "upi" | "card" | "online";

export interface Restaurant {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  gstin: string | null;
}

export interface Settings {
  restaurant_id: string;
  show_images_pos: boolean;
  show_images_qr: boolean;
  auto_print_bill: boolean;
  auto_send_kot: boolean;
  gst_rate: number;
  delivery_fee: number;
  bill_footer: string | null;
  print_kot: boolean;
}

export interface Category {
  id: string;
  restaurant_id: string;
  name: string;
  sort: number;
}

export interface MenuItem {
  id: string;
  restaurant_id: string;
  category_id: string | null;
  name: string;
  description: string | null;
  price: number;
  is_veg: boolean;
  image_url: string | null;
  is_available: boolean;
  sort: number;
}

export interface DiningArea {
  id: string;
  name: string;
  sort: number;
}

export interface DiningTable {
  id: string;
  area_id: string | null;
  code: string;
  seats: number;
  sort: number;
}

export interface Order {
  id: string;
  restaurant_id: string;
  bill_no: number;
  token_no: number;
  order_type: OrderType;
  status: OrderStatus;
  source: "pos" | "qr" | "online";
  table_id: string | null;
  guests: number | null;
  customer_name: string | null;
  customer_phone: string | null;
  delivery_address: string | null;
  order_note: string | null;
  subtotal: number;
  tax: number;
  delivery_fee: number;
  discount: number;
  total: number;
  bill_printed_at: string | null;
  created_at: string;
  settled_at: string | null;
}

export interface OrderItem {
  id: string;
  order_id: string;
  menu_item_id: string | null;
  name: string;
  unit_price: number;
  qty: number;
  note: string;
  line_total: number;
}

export interface KotItem {
  menu_item_id: string | null;
  name: string;
  note: string;
  qty: number;
}

export interface KotTicket {
  id: string;
  order_id: string;
  label: string;
  items: KotItem[];
  status: KotStatus;
  kind: "add" | "cancel";
  created_at: string;
  started_at: string | null;
  ready_at: string | null;
}

export type KotStatus = "new" | "preparing" | "ready" | "served" | "cancelled";

/** A line in the POS cart before it is saved. */
export interface CartLine {
  key: string;
  menuItemId: string;
  name: string;
  price: number;
  qty: number;
  note: string;
}

export const ORDER_TYPE_LABEL: Record<OrderType, string> = {
  dine_in: "Dine-in",
  takeaway: "Takeaway",
  delivery: "Delivery",
};
