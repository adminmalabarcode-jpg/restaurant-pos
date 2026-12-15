export type StaffRole = "owner" | "manager" | "cashier" | "waiter" | "kitchen";
export type OrderType = "dine_in" | "takeaway" | "delivery";
export type OrderStatus = "open" | "held" | "settled" | "cancelled";
export type PaymentMethod = "cash" | "upi" | "card" | "online" | "credit";

export interface Restaurant {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  gstin: string | null;
  business_type: BusinessType;
  status: "trial" | "active" | "suspended";
  valid_until: string | null;
  allowed_modules: AllowedModules;
  max_staff: number;
  brand_color: string;
  sidebar_color: string;
  logo_url: string | null;
  upi_id: string | null;
  booking_slug: string | null;
  country: "IN" | "AE";
  time_zone: string;
  emirate: string | null;
  name_ar: string | null;
  address_ar: string | null;
  vat_registered: boolean;
  /** Malabar Code plan this business pays for (set when an invoice is paid). */
  plan_id?: string | null;
  plan_cycle?: "month" | "year" | null;
}

/** Features the software provider has given this business. */
export interface AllowedModules extends Modules {
  customers: boolean;
  reports: boolean;
  /** Add-on: the business's own sign-in page at /<slug>. Only the Control Center turns it on. */
  own_login?: boolean;
}

export type BusinessType = "restaurant" | "retail" | "salon" | "lodge" | "clinic";

/** Feature switches. Each business turns on only what it uses. */
export interface Modules {
  dine_in: boolean;
  tables: boolean;
  kot: boolean;
  kitchen: boolean;
  delivery: boolean;
  stock: boolean;
  khata: boolean;
  quotes: boolean;
  returns: boolean;
  appointments: boolean;
  loyalty: boolean;
  rooms: boolean;
  consent: boolean;
}

export interface Customer {
  id: string;
  phone: string;
  name: string | null;
  gstin: string | null;
  address: string | null;
  notes: string | null;
  credit_limit?: number | null;
  credit_days?: number;
  opening_balance?: number;
  visits?: number;
  spent?: number;
  last_visit?: string | null;
  birthday?: string | null;
  tags?: string[];
  points?: number;
}

export interface Settings {
  restaurant_id: string;
  show_images_pos: boolean;
  show_images_qr: boolean;
  auto_print_bill: boolean;
  auto_send_kot: boolean;
  table_cleaning?: boolean;
  gst_rate: number;
  delivery_fee: number;
  bill_footer: string | null;
  /** Line under the business name on its own sign-in page. */
  login_welcome?: string | null;
  print_kot: boolean;
  modules: Modules;
  booking: BookingSettings;
  loyalty: LoyaltySettings;
  reminders: ReminderSettings;
  prices_include_tax: boolean;
  service_charge_pct: number;
  municipality_fee_pct: number;
  vat_period: "monthly" | "quarterly";
  vat_first_month: number;
  invoice_lang: "en" | "en_ar";
  lodge?: LodgeSettings;
  clinic?: ClinicSettings;
  shop_kind?: string | null;
  /** QR table ordering: how guests pay, and whether a waiter checks orders first. */
  qr?: QrSettings;
}

export interface QrSettings {
  mode: "off" | "counter" | "first" | "choice";
  confirm: boolean;
  call_waiter: boolean;
}

/** Clinic / hospital: which specialties it runs and which clinic add-ons the provider switched on. */
export interface ClinicSettings {
  categories: string[];
  addons: Record<string, boolean>;
}

export type ReminderKind = "confirm" | "before" | "rebook" | "birthday" | "miss";

export interface ReminderSettings {
  confirm: boolean;
  before: boolean;
  before_hours: number;
  rebook: boolean;
  rebook_days: number;
  birthday: boolean;
  miss: boolean;
  miss_days: number;
  texts: Partial<Record<ReminderKind, string>>;
}

/** Points: earn N per ₹100 paid; 1 point = point_value rupees; use from min_redeem, up to max_pct of a bill. */
export interface LoyaltySettings {
  on: boolean;
  earn_per_100: number;
  point_value: number;
  min_redeem: number;
  max_pct: number;
}

export interface Offer {
  id: string;
  restaurant_id: string;
  kind: "pack" | "membership";
  name: string;
  price: number;
  valid_days: number;
  menu_item_id: string | null;
  sessions: number | null;
  discount_pct: number | null;
  applies_to: "services" | "all";
  sell_item_id: string | null;
  active: boolean;
}

export interface ClientOffer {
  id: string;
  customer_id: string;
  offer_id: string | null;
  kind: "pack" | "membership";
  name: string;
  menu_item_id: string | null;
  sessions_total: number | null;
  sessions_left: number | null;
  discount_pct: number | null;
  applies_to: "services" | "all";
  starts_on: string;
  expires_on: string | null;
  status: "active" | "used" | "cancelled";
  created_at: string;
}

/** Salon online booking: hours, slot length, days off (0 = Sunday). */
export interface BookingSettings {
  online: boolean;
  open: string;
  close: string;
  slot: number;
  days_off: number[];
  lead_min: number;
  max_days: number;
  note: string | null;
}

export interface Stylist {
  id: string;
  restaurant_id: string;
  name: string;
  phone: string | null;
  active: boolean;
  online: boolean;
  sort: number;
  service_pct: number;
  product_pct: number;
  photo_url: string | null;
}

export type AppointmentStatus = "booked" | "arrived" | "in_chair" | "done" | "cancelled" | "no_show";

export interface Appointment {
  id: string;
  restaurant_id: string;
  customer_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  stylist_id: string | null;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  source: "desk" | "online" | "walkin";
  services: { menu_item_id: string; name: string; minutes: number; price: number }[];
  total: number;
  note: string | null;
  order_id: string | null;
}

export interface Unit {
  id: string;
  restaurant_id: string;
  code: string;
  name: string;
  allow_decimal: boolean;
  sort: number;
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
  tax_rate: number | null;
  hsn: string | null;
  unit: string;
  allow_decimal: boolean;
  track_stock: boolean;
  stock_qty: number;
  reorder_level: number | null;
  cost_price: number | null;
  barcode: string | null;
  wholesale_price: number | null;
  contractor_price: number | null;
  duration_min: number | null;
  tax_category?: TaxCategory;
  /** Shops: a size or colour of another product. */
  parent_id?: string | null;
  has_variants?: boolean;
  var_size?: string | null;
  var_colour?: string | null;
  colour_hex?: string | null;
  style_no?: string | null;
  brand?: string | null;
  mrp?: number | null;
  warranty_months?: number | null;
  serial_tracked?: boolean;
  batch_tracked?: boolean;
  short_code?: string | null;
  salt?: string | null;
  schedule?: "H" | "H1" | "X" | null;
  created_at?: string;
}

export type TaxCategory = "standard" | "zero" | "exempt" | "out_of_scope";

export type PriceLevel = "retail" | "wholesale" | "contractor";

export interface DiningArea {
  id: string;
  name: string;
  sort: number;
}

export type TableShape = "auto" | "round" | "square" | "rect";

export interface DiningTable {
  id: string;
  area_id: string | null;
  code: string;
  seats: number;
  sort: number;
  shape?: TableShape;
  cleaning_since?: string | null;
}

export interface TableReservation {
  id: string;
  restaurant_id: string;
  table_id: string | null;
  guest_name: string;
  phone: string | null;
  guests: number;
  at: string;
  note: string;
  status: "booked" | "seated" | "cancelled" | "no_show";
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
  customer_id: string | null;
  customer_gstin: string | null;
  price_level?: string;
  order_note: string | null;
  subtotal: number;
  tax: number;
  delivery_fee: number;
  discount: number;
  total: number;
  bill_printed_at: string | null;
  created_at: string;
  settled_at: string | null;
  service_charge?: number;
  municipality_fee?: number;
  delivery_tax?: number;
  tax_inclusive?: boolean;
  benefits?: { manual?: number; packs?: number; membership?: number; membership_name?: string | null; points?: number; points_value?: number; earned?: number } | null;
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
  unit: string;
  hsn: string | null;
  tax_rate: number;
  tax_category?: TaxCategory;
  net_amount?: number | null;
  fee_amount?: number | null;
  tax_amount?: number | null;
}

export interface KotItem {
  menu_item_id: string | null;
  name: string;
  note: string;
  qty: number;
  unit?: string;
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
  unit: string;
  stylistId?: string | null;
  /** Shops: the IMEI / serial sold, the batch picked, and a line shown under the name. */
  serial?: string | null;
  batchId?: string | null;
  detail?: string;
}

export const ORDER_TYPE_LABEL: Record<OrderType, string> = {
  dine_in: "Dine-in",
  takeaway: "Takeaway",
  delivery: "Delivery",
};

// ---------- Lodge / hotel ----------
export type RoomStatus = "ready" | "dirty" | "out_of_order";
export type StayStatus = "booked" | "in_house" | "checked_out" | "cancelled" | "no_show";
export type StaySource = "direct" | "walk_in" | "phone" | "booking_com" | "agoda" | "expedia" | "airbnb" | "mmt" | "other";

export interface RoomType {
  id: string;
  restaurant_id: string;
  name: string;
  base_rate: number;
  max_adults: number;
  max_children: number;
  sort: number;
  zs_room_type_id: number | null;
  zs_rate_plan_id: number | null;
}

export interface Room {
  id: string;
  restaurant_id: string;
  room_type_id: string;
  number: string;
  floor: string;
  status: RoomStatus;
  note: string;
  sort: number;
}

export interface Stay {
  id: string;
  restaurant_id: string;
  room_type_id: string;
  room_id: string | null;
  status: StayStatus;
  source: StaySource;
  source_ref: string | null;
  zs_booking_id: number | null;
  guest_name: string;
  guest_phone: string | null;
  guest_email: string | null;
  guest_country: string | null;
  adults: number;
  children: number;
  check_in: string;
  check_out: string;
  nightly: { date: string; amount: number }[];
  total: number;
  payment_collect: "property" | "ota" | "unknown";
  ota_commission: number | null;
  customer_id: string | null;
  foreign_guest: boolean;
  nationality: string | null;
  id_type: string | null;
  id_last4: string | null;
  passport_no: string | null;
  visa_no: string | null;
  form_c_in_at: string | null;
  form_c_out_at: string | null;
  checked_in_at: string | null;
  checked_out_at: string | null;
  order_id: string | null;
  conflict: string | null;
  notes: string;
  consent_token: string | null;
  consent_sent_at: string | null;
  created_at: string;
}

export interface RoomExtra {
  id: string;
  restaurant_id: string;
  name: string;
  price: number;
  per_night: boolean;
  tax_rate: number | null;
  stock: number | null;
  active: boolean;
  sort: number;
}

export interface StayExtra {
  id: string;
  stay_id: string;
  extra_id: string;
  name: string;
  price: number;
  per_night: boolean;
  qty: number;
}

export interface ConsentForm {
  id: string;
  restaurant_id: string;
  title: string;
  body: string;
  needs_signature: boolean;
  required: boolean;
  active: boolean;
  sort: number;
}

export interface StayConsent {
  id: string;
  stay_id: string;
  form_id: string;
  title: string;
  body: string;
  signed_name: string;
  signature: string | null;
  signed_at: string;
}

export interface StayPayment {
  id: string;
  stay_id: string;
  method: "cash" | "upi" | "card" | "online" | "credit";
  amount: number;
  reference: string | null;
  created_at: string;
}

export interface LodgeSettings {
  check_in_time?: string;
  check_out_time?: string;
  low_exempt?: boolean;
  tourism_fee?: number;
}
