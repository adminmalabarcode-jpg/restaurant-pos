-- =====================================================================
-- Restaurant POS — database schema (all phases)
-- Run this once in Supabase: Dashboard → SQL Editor → paste → Run.
-- Phase 1–2 (POS billing, hold/settle) uses most of it now; KOT display,
-- guest QR ordering, feedback and delivery tables are ready for later phases.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Types ----------
create type public.staff_role     as enum ('owner', 'manager', 'cashier', 'waiter', 'kitchen');
create type public.order_type     as enum ('dine_in', 'takeaway', 'delivery');
create type public.order_status   as enum ('open', 'held', 'settled', 'cancelled');
create type public.order_source   as enum ('pos', 'qr', 'online');
create type public.kot_status     as enum ('new', 'preparing', 'ready', 'served', 'cancelled');
create type public.payment_method as enum ('cash', 'upi', 'card', 'online');

-- ---------- Restaurants & staff ----------
create table public.restaurants (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  address     text,
  phone       text,
  gstin       text,
  time_zone   text not null default 'Asia/Kolkata',
  bill_seq    integer not null default 1000,
  created_at  timestamptz not null default now()
);

create table public.restaurant_settings (
  restaurant_id    uuid primary key references public.restaurants(id) on delete cascade,
  show_images_pos  boolean not null default true,
  show_images_qr   boolean not null default true,
  auto_print_bill  boolean not null default true,
  auto_send_kot    boolean not null default true,
  gst_rate         numeric(5,2)  not null default 5 check (gst_rate >= 0 and gst_rate <= 28),
  delivery_fee     numeric(10,2) not null default 40 check (delivery_fee >= 0),
  bill_footer      text default 'Thank you! Visit again.'
);

create table public.staff_members (
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  user_id        uuid not null references auth.users(id) on delete cascade,
  role           public.staff_role not null default 'cashier',
  display_name   text,
  created_at     timestamptz not null default now(),
  primary key (restaurant_id, user_id)
);
create index on public.staff_members (user_id);

-- ---------- Menu ----------
create table public.categories (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  name           text not null,
  sort           integer not null default 0,
  created_at     timestamptz not null default now()
);
create index on public.categories (restaurant_id);

create table public.menu_items (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  category_id    uuid references public.categories(id) on delete set null,
  name           text not null,
  description    text,
  price          numeric(10,2) not null check (price >= 0),
  is_veg         boolean not null default true,
  image_url      text,
  is_available   boolean not null default true,
  sort           integer not null default 0,
  created_at     timestamptz not null default now()
);
create index on public.menu_items (restaurant_id, category_id);

-- ---------- Dining tables ----------
create table public.dining_areas (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  name           text not null,
  sort           integer not null default 0
);

create table public.dining_tables (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  area_id        uuid references public.dining_areas(id) on delete set null,
  code           text not null,
  seats          integer not null default 4 check (seats > 0),
  qr_token       text not null unique default encode(gen_random_bytes(12), 'hex'),
  sort           integer not null default 0,
  unique (restaurant_id, code)
);

-- ---------- Orders ----------
create table public.orders (
  id                uuid primary key default gen_random_uuid(),
  restaurant_id     uuid not null references public.restaurants(id) on delete cascade,
  bill_no           integer not null,
  token_no          integer not null,
  order_type        public.order_type not null,
  status            public.order_status not null default 'open',
  source            public.order_source not null default 'pos',
  table_id          uuid references public.dining_tables(id) on delete set null,
  guests            integer,
  customer_name     text,
  customer_phone    text,
  delivery_address  text,
  rider_name        text,
  order_note        text,
  subtotal          numeric(10,2) not null default 0,
  tax               numeric(10,2) not null default 0,
  delivery_fee      numeric(10,2) not null default 0,
  discount          numeric(10,2) not null default 0,
  total             numeric(10,2) not null default 0,
  bill_printed_at   timestamptz,
  created_by        uuid references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  settled_at        timestamptz,
  unique (restaurant_id, bill_no)
);
create index on public.orders (restaurant_id, status);
create index on public.orders (restaurant_id, created_at desc);

create table public.order_items (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references public.orders(id) on delete cascade,
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  menu_item_id   uuid references public.menu_items(id) on delete set null,
  name           text not null,
  unit_price     numeric(10,2) not null,
  qty            integer not null check (qty > 0),
  note           text not null default '',
  line_total     numeric(10,2) generated always as (unit_price * qty) stored
);
create index on public.order_items (order_id);

-- One row per "send to kitchen". items = only the NEW quantities sent that time.
create table public.kot_tickets (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  order_id       uuid not null references public.orders(id) on delete cascade,
  label          text not null,
  items          jsonb not null,
  status         public.kot_status not null default 'new',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index on public.kot_tickets (restaurant_id, status);

create table public.payments (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  order_id       uuid not null references public.orders(id) on delete cascade,
  method         public.payment_method not null,
  amount         numeric(10,2) not null check (amount > 0),
  tendered       numeric(10,2),
  reference      text,
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index on public.payments (order_id);

-- Phase 5: guest feedback after serving
create table public.feedback (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  order_id       uuid references public.orders(id) on delete set null,
  rating         integer not null check (rating between 1 and 5),
  tags           text[] not null default '{}',
  comment        text,
  created_at     timestamptz not null default now()
);

create table public.daily_counters (
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  day            date not null,
  last           integer not null default 0,
  primary key (restaurant_id, day)
);

-- ---------- Helpers ----------
create or replace function public.is_staff(p_restaurant uuid, p_roles public.staff_role[] default null)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from staff_members s
    where s.restaurant_id = p_restaurant
      and s.user_id = auth.uid()
      and (p_roles is null or s.role = any (p_roles))
  );
$$;

create or replace function public.next_token(p_restaurant uuid)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_day date;
  v_last integer;
begin
  select (now() at time zone time_zone)::date into v_day from restaurants where id = p_restaurant;
  insert into daily_counters (restaurant_id, day, last) values (p_restaurant, v_day, 1)
  on conflict (restaurant_id, day) do update set last = daily_counters.last + 1
  returning last into v_last;
  return v_last;
end;
$$;

create or replace function public.recalc_order(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  o       orders%rowtype;
  v_sub   numeric;
  v_rate  numeric;
  v_base  numeric;
  v_tax   numeric;
begin
  select * into o from orders where id = p_order_id;
  select coalesce(sum(unit_price * qty), 0) into v_sub from order_items where order_id = p_order_id;
  select gst_rate into v_rate from restaurant_settings where restaurant_id = o.restaurant_id;
  v_base := greatest(v_sub - o.discount, 0);
  v_tax  := round(v_base * coalesce(v_rate, 0) / 100, 2);
  update orders
     set subtotal = round(v_sub, 2),
         tax      = v_tax,
         total    = round(v_base + v_tax + o.delivery_fee, 2)
   where id = p_order_id;
end;
$$;

-- ---------- Onboarding ----------
create or replace function public.seed_sample_menu(p_restaurant uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  c_start uuid; c_main uuid; c_bir uuid; c_bread uuid; c_bev uuid;
  a_ac uuid; a_out uuid;
begin
  if not is_staff(p_restaurant, array['owner','manager']::staff_role[]) then
    raise exception 'Not allowed';
  end if;

  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Starters', 1)  returning id into c_start;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Mains', 2)     returning id into c_main;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Biryani', 3)   returning id into c_bir;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Breads', 4)    returning id into c_bread;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Beverages', 5) returning id into c_bev;

  insert into menu_items (restaurant_id, category_id, name, description, price, is_veg, sort) values
    (p_restaurant, c_start, 'Chicken 65',          'Spicy deep-fried chicken',     220, false, 1),
    (p_restaurant, c_start, 'Gobi Manchurian',     'Indo-Chinese cauliflower',     160, true,  2),
    (p_restaurant, c_start, 'Beef Fry',            'Kerala style',                 240, false, 3),
    (p_restaurant, c_main,  'Fish Curry Meals',    'Rice, fish curry, thoran',     180, false, 1),
    (p_restaurant, c_main,  'Paneer Butter Masala','Rich tomato gravy',            210, true,  2),
    (p_restaurant, c_bir,   'Chicken Biryani',     'Malabar style, with raita',    260, false, 1),
    (p_restaurant, c_bir,   'Veg Biryani',         'Vegetables, kaima rice',       190, true,  2),
    (p_restaurant, c_bir,   'Mutton Biryani',      'Malabar style',                340, false, 3),
    (p_restaurant, c_bread, 'Kerala Porotta',      'Layered flatbread',             20, true,  1),
    (p_restaurant, c_bread, 'Appam',               'Soft rice pancake',             15, true,  2),
    (p_restaurant, c_bev,   'Fresh Lime Soda',     'Sweet or salted',               60, true,  1),
    (p_restaurant, c_bev,   'Sulaimani',           'Spiced black tea',              25, true,  2);

  insert into dining_areas (restaurant_id, name, sort) values (p_restaurant, 'AC Hall', 1) returning id into a_ac;
  insert into dining_areas (restaurant_id, name, sort) values (p_restaurant, 'Terrace', 2) returning id into a_out;

  insert into dining_tables (restaurant_id, area_id, code, seats, sort)
  select p_restaurant, a_ac, 'T' || g, case when g % 3 = 0 then 6 else 4 end, g
  from generate_series(1, 8) g;
  insert into dining_tables (restaurant_id, area_id, code, seats, sort)
  select p_restaurant, a_out, 'R' || g, 4, 100 + g
  from generate_series(1, 4) g;
end;
$$;

create or replace function public.create_restaurant(p_name text, p_with_sample boolean default true)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Restaurant name is required'; end if;

  insert into restaurants (name) values (trim(p_name)) returning id into v_id;
  insert into restaurant_settings (restaurant_id) values (v_id);
  insert into staff_members (restaurant_id, user_id, role) values (v_id, auth.uid(), 'owner');
  if p_with_sample then perform seed_sample_menu(v_id); end if;
  return v_id;
end;
$$;

-- ---------- Orders: save / hold / KOT ----------
-- p_items: [{ "menu_item_id": uuid, "qty": int, "note": text }]
-- p_customer: { "name", "phone", "address", "guests" }
create or replace function public.save_order(
  p_restaurant uuid,
  p_order_id   uuid,
  p_order_type public.order_type,
  p_table_id   uuid,
  p_customer   jsonb,
  p_note       text,
  p_items      jsonb,
  p_status     public.order_status,
  p_send_kot   boolean
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_order   orders%rowtype;
  v_fee     numeric;
  v_item    jsonb;
  v_menu    menu_items%rowtype;
  v_qty     integer;
  v_bill    integer;
  v_delta   jsonb;
  v_kot_id  uuid;
  v_label   text;
begin
  if not is_staff(p_restaurant) then raise exception 'Not allowed'; end if;
  if p_status not in ('open', 'held') then raise exception 'Invalid status'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one item';
  end if;
  if p_order_type = 'dine_in' and p_table_id is null then
    raise exception 'Choose a table for dine-in';
  end if;
  if p_table_id is not null and not exists (
    select 1 from dining_tables where id = p_table_id and restaurant_id = p_restaurant
  ) then
    raise exception 'Table not found';
  end if;

  if p_order_id is null then
    update restaurants set bill_seq = bill_seq + 1 where id = p_restaurant returning bill_seq into v_bill;
    insert into orders (restaurant_id, bill_no, token_no, order_type, status, created_by)
    values (p_restaurant, v_bill, next_token(p_restaurant), p_order_type, p_status, auth.uid())
    returning * into v_order;
  else
    select * into v_order from orders
     where id = p_order_id and restaurant_id = p_restaurant
     for update;
    if not found then raise exception 'Order not found'; end if;
    if v_order.status in ('settled', 'cancelled') then raise exception 'This bill is already closed'; end if;
    delete from order_items where order_id = v_order.id;
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item ->> 'qty')::integer, 0);
    continue when v_qty <= 0;
    select * into v_menu from menu_items
     where id = (v_item ->> 'menu_item_id')::uuid and restaurant_id = p_restaurant;
    if not found then raise exception 'A menu item was not found. Refresh and try again.'; end if;
    insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note)
    values (v_order.id, p_restaurant, v_menu.id, v_menu.name, v_menu.price, v_qty,
            coalesce(trim(v_item ->> 'note'), ''));
  end loop;

  select case when p_order_type = 'delivery' then delivery_fee else 0 end
    into v_fee from restaurant_settings where restaurant_id = p_restaurant;

  update orders set
    order_type       = p_order_type,
    status           = p_status,
    table_id         = case when p_order_type = 'dine_in' then p_table_id else null end,
    guests           = nullif(p_customer ->> 'guests', '')::integer,
    customer_name    = nullif(trim(p_customer ->> 'name'), ''),
    customer_phone   = nullif(trim(p_customer ->> 'phone'), ''),
    delivery_address = nullif(trim(p_customer ->> 'address'), ''),
    order_note       = nullif(trim(coalesce(p_note, '')), ''),
    delivery_fee     = coalesce(v_fee, 0),
    updated_at       = now()
  where id = v_order.id;

  perform recalc_order(v_order.id);

  if p_send_kot then
    -- Only quantities not yet sent to the kitchen go on the new ticket.
    with cur as (
      select menu_item_id, name, note, sum(qty) as q
        from order_items where order_id = v_order.id
       group by menu_item_id, name, note
    ), sent as (
      select (e.v ->> 'menu_item_id')::uuid as menu_item_id,
             coalesce(e.v ->> 'note', '') as note,
             sum((e.v ->> 'qty')::integer) as q
        from kot_tickets k
        cross join lateral jsonb_array_elements(k.items) as e(v)
       where k.order_id = v_order.id and k.status <> 'cancelled'
       group by 1, 2
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'menu_item_id', c.menu_item_id, 'name', c.name, 'note', c.note,
             'qty', c.q - coalesce(s.q, 0))), '[]'::jsonb)
      into v_delta
      from cur c
      left join sent s on s.menu_item_id = c.menu_item_id and s.note = c.note
     where c.q - coalesce(s.q, 0) > 0;

    if jsonb_array_length(v_delta) > 0 then
      select coalesce((select 'Table ' || code from dining_tables where id = p_table_id and p_order_type = 'dine_in'),
                      'Token ' || v_order.token_no)
        into v_label;
      insert into kot_tickets (restaurant_id, order_id, label, items)
      values (p_restaurant, v_order.id, v_label, v_delta)
      returning id into v_kot_id;
    end if;
  end if;

  return jsonb_build_object(
    'order_id', v_order.id,
    'bill_no',  v_order.bill_no,
    'token_no', v_order.token_no,
    'kot_id',   v_kot_id
  );
end;
$$;

-- ---------- Settle ----------
-- p_payments: [{ "method": "cash|upi|card", "amount": number, "tendered": number, "reference": text }]
create or replace function public.settle_order(p_order_id uuid, p_payments jsonb, p_discount numeric default 0)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_order orders%rowtype;
  v_p     jsonb;
  v_amt   numeric;
  v_paid  numeric := 0;
begin
  select * into v_order from orders where id = p_order_id for update;
  if not found or not is_staff(v_order.restaurant_id) then raise exception 'Order not found'; end if;
  if v_order.status in ('settled', 'cancelled') then raise exception 'This bill is already closed'; end if;
  if coalesce(p_discount, 0) < 0 or coalesce(p_discount, 0) > v_order.subtotal then
    raise exception 'Discount must be between 0 and the subtotal';
  end if;

  update orders set discount = coalesce(p_discount, 0) where id = p_order_id;
  perform recalc_order(p_order_id);
  select * into v_order from orders where id = p_order_id;

  for v_p in select value from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    v_amt := coalesce((v_p ->> 'amount')::numeric, 0);
    continue when v_amt <= 0;
    insert into payments (restaurant_id, order_id, method, amount, tendered, reference, created_by)
    values (v_order.restaurant_id, p_order_id, (v_p ->> 'method')::payment_method, round(v_amt, 2),
            nullif(v_p ->> 'tendered', '')::numeric, nullif(trim(v_p ->> 'reference'), ''), auth.uid());
    v_paid := v_paid + round(v_amt, 2);
  end loop;

  if v_paid + 0.009 < v_order.total then
    raise exception 'Payment (%) is less than the bill total (%)', v_paid, v_order.total;
  end if;

  update orders set status = 'settled', settled_at = now(), updated_at = now() where id = p_order_id;
  return jsonb_build_object('order_id', p_order_id, 'total', v_order.total, 'paid', v_paid);
end;
$$;

create or replace function public.mark_bill_printed(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  update orders set bill_printed_at = now()
   where id = p_order_id and is_staff(restaurant_id);
end;
$$;

create or replace function public.cancel_order(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_order orders%rowtype;
begin
  select * into v_order from orders where id = p_order_id for update;
  if not found or not is_staff(v_order.restaurant_id, array['owner','manager']::staff_role[]) then
    raise exception 'Only an owner or manager can cancel a bill';
  end if;
  if v_order.status = 'settled' then raise exception 'A settled bill cannot be cancelled'; end if;
  update orders set status = 'cancelled', updated_at = now() where id = p_order_id;
  update kot_tickets set status = 'cancelled', updated_at = now() where order_id = p_order_id and status <> 'served';
end;
$$;

-- Internal helpers are not callable from the app directly.
revoke execute on function public.recalc_order(uuid) from public, anon, authenticated;
revoke execute on function public.next_token(uuid)  from public, anon, authenticated;

-- ---------- Row level security ----------
alter table public.restaurants         enable row level security;
alter table public.restaurant_settings enable row level security;
alter table public.staff_members       enable row level security;
alter table public.categories          enable row level security;
alter table public.menu_items          enable row level security;
alter table public.dining_areas        enable row level security;
alter table public.dining_tables       enable row level security;
alter table public.orders              enable row level security;
alter table public.order_items         enable row level security;
alter table public.kot_tickets         enable row level security;
alter table public.payments            enable row level security;
alter table public.feedback            enable row level security;
alter table public.daily_counters      enable row level security;

-- Restaurants
create policy "staff read restaurant" on public.restaurants
  for select using (is_staff(id));
create policy "managers update restaurant" on public.restaurants
  for update using (is_staff(id, array['owner','manager']::staff_role[]));

-- Settings
create policy "staff read settings" on public.restaurant_settings
  for select using (is_staff(restaurant_id));
create policy "managers update settings" on public.restaurant_settings
  for update using (is_staff(restaurant_id, array['owner','manager']::staff_role[]));

-- Staff
create policy "see own membership and colleagues" on public.staff_members
  for select using (user_id = auth.uid() or is_staff(restaurant_id));
create policy "owners manage staff" on public.staff_members
  for all using (is_staff(restaurant_id, array['owner']::staff_role[]))
  with check (is_staff(restaurant_id, array['owner']::staff_role[]));

-- Menu, areas, tables: all staff read, managers write
create policy "staff read categories" on public.categories for select using (is_staff(restaurant_id));
create policy "managers write categories" on public.categories for all
  using (is_staff(restaurant_id, array['owner','manager']::staff_role[]))
  with check (is_staff(restaurant_id, array['owner','manager']::staff_role[]));

create policy "staff read menu" on public.menu_items for select using (is_staff(restaurant_id));
create policy "managers write menu" on public.menu_items for all
  using (is_staff(restaurant_id, array['owner','manager']::staff_role[]))
  with check (is_staff(restaurant_id, array['owner','manager']::staff_role[]));

create policy "staff read areas" on public.dining_areas for select using (is_staff(restaurant_id));
create policy "managers write areas" on public.dining_areas for all
  using (is_staff(restaurant_id, array['owner','manager']::staff_role[]))
  with check (is_staff(restaurant_id, array['owner','manager']::staff_role[]));

create policy "staff read tables" on public.dining_tables for select using (is_staff(restaurant_id));
create policy "managers write tables" on public.dining_tables for all
  using (is_staff(restaurant_id, array['owner','manager']::staff_role[]))
  with check (is_staff(restaurant_id, array['owner','manager']::staff_role[]));

-- Orders & money: read only from the app; all writes go through the functions above.
create policy "staff read orders"   on public.orders      for select using (is_staff(restaurant_id));
create policy "staff read items"    on public.order_items for select using (is_staff(restaurant_id));
create policy "staff read payments" on public.payments    for select using (is_staff(restaurant_id));
create policy "staff read kots"     on public.kot_tickets for select using (is_staff(restaurant_id));
create policy "staff update kots"   on public.kot_tickets for update using (is_staff(restaurant_id));
create policy "staff read feedback" on public.feedback    for select using (is_staff(restaurant_id));

-- ---------- Realtime (kitchen display, live table status) ----------
alter publication supabase_realtime add table public.orders, public.kot_tickets;

-- ---------- Storage for dish photos ----------
insert into storage.buckets (id, name, public)
values ('menu-images', 'menu-images', true)
on conflict (id) do nothing;

-- Files are stored as <restaurant_id>/<file>. Managers of that restaurant can write.
create policy "managers upload dish photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'menu-images'
              and is_staff(((storage.foldername(name))[1])::uuid, array['owner','manager']::staff_role[]));
create policy "managers update dish photos" on storage.objects
  for update to authenticated
  using (bucket_id = 'menu-images'
         and is_staff(((storage.foldername(name))[1])::uuid, array['owner','manager']::staff_role[]));
create policy "managers delete dish photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'menu-images'
         and is_staff(((storage.foldername(name))[1])::uuid, array['owner','manager']::staff_role[]));
