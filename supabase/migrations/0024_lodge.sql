-- =====================================================================
-- Lodge / hotel rooms
--   room types, rooms, stays (bookings), front desk actions, folio,
--   housekeeping, Form C helper, and the channel manager (ZimmerStack).
--
-- Rules that keep two guests out of one room:
--   * an exclusion constraint: one physical room, one stay per night;
--   * every booking change takes a per-hotel lock, so two bookings that
--     arrive at the same moment are handled one after the other;
--   * an OTA booking that finds no free room is still saved (the guest has
--     paid the OTA) but gets an upgrade if a better room is free, or a
--     red "overbooked" alert, and the room type is closed everywhere.
-- The folio is an ordinary bill (orders row with stay_id), so GST/VAT
-- invoices, the VAT return, reports and cash shifts work unchanged.
-- =====================================================================

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

alter table public.restaurants drop constraint if exists restaurants_business_type_check;
alter table public.restaurants add constraint restaurants_business_type_check
  check (business_type in ('restaurant', 'retail', 'salon', 'lodge'));

alter table public.restaurants add column if not exists room_seq integer not null default 0;
alter table public.restaurant_settings add column if not exists lodge jsonb not null default '{}'::jsonb;

-- ---------- Room types, rooms, prices ----------
create table if not exists public.room_types (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  base_rate numeric(12,2) not null default 0 check (base_rate >= 0),
  max_adults integer not null default 2 check (max_adults between 1 and 20),
  max_children integer not null default 1 check (max_children between 0 and 20),
  sort integer not null default 0,
  menu_item_id uuid references public.menu_items(id),
  zs_room_type_id bigint,
  zs_rate_plan_id bigint,
  created_at timestamptz not null default now(),
  unique (restaurant_id, name)
);

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  room_type_id uuid not null references public.room_types(id),
  number text not null check (length(trim(number)) between 1 and 12),
  floor text not null default '',
  status text not null default 'ready' check (status in ('ready', 'dirty', 'out_of_order')),
  note text not null default '',
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  unique (restaurant_id, number)
);

create table if not exists public.room_rates (
  room_type_id uuid not null references public.room_types(id) on delete cascade,
  day date not null,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  rate numeric(12,2) not null check (rate >= 0),
  primary key (room_type_id, day)
);

-- ---------- Stays ----------
create table if not exists public.stays (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  room_type_id uuid not null references public.room_types(id),
  room_id uuid references public.rooms(id),
  status text not null default 'booked' check (status in ('booked', 'in_house', 'checked_out', 'cancelled', 'no_show')),
  source text not null default 'direct',
  source_ref text,
  zs_booking_id bigint,
  zs_room_index integer,
  zs_version integer,
  guest_name text not null check (length(trim(guest_name)) between 1 and 120),
  guest_phone text,
  guest_email text,
  guest_country text,
  adults integer not null default 1 check (adults between 1 and 20),
  children integer not null default 0 check (children between 0 and 20),
  check_in date not null,
  check_out date not null,
  nightly jsonb not null default '[]'::jsonb,
  total numeric(12,2) not null default 0,
  payment_collect text not null default 'property' check (payment_collect in ('property', 'ota', 'unknown')),
  ota_commission numeric(12,2),
  customer_id uuid references public.customers(id) on delete set null,
  foreign_guest boolean not null default false,
  nationality text,
  id_type text,
  id_last4 text check (id_last4 is null or id_last4 ~ '^[A-Za-z0-9]{1,4}$'),
  passport_no text,
  visa_no text,
  form_c_in_at timestamptz,
  form_c_out_at timestamptz,
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  order_id uuid references public.orders(id),
  conflict text,
  notes text not null default '',
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (check_out > check_in),
  check (check_out - check_in <= 365)
);
alter table public.stays drop constraint if exists stays_one_room_per_night;
alter table public.stays add constraint stays_one_room_per_night
  exclude using gist (room_id with =, daterange(check_in, check_out, '[)') with &&)
  where (room_id is not null and status in ('booked', 'in_house'));
create unique index if not exists stays_zs_booking on public.stays (restaurant_id, zs_booking_id, zs_room_index) where zs_booking_id is not null;
create index if not exists stays_dates on public.stays (restaurant_id, check_in, check_out);

create table if not exists public.stay_payments (
  id uuid primary key default gen_random_uuid(),
  stay_id uuid not null references public.stays(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  method payment_method not null,
  amount numeric(12,2) not null check (amount > 0),
  reference text,
  created_by uuid,
  created_at timestamptz not null default now()
);

alter table public.orders add column if not exists stay_id uuid references public.stays(id);
create unique index if not exists orders_stay on public.orders (stay_id) where stay_id is not null;

-- ---------- Channel manager ----------
create table if not exists public.channel_settings (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  zs_property_id bigint unique,
  enabled boolean not null default false,
  hold_back integer not null default 0 check (hold_back between 0 and 50),
  last_push_at timestamptz,
  last_push_error text,
  last_event_at timestamptz,
  updated_at timestamptz not null default now()
);
create table if not exists public.channel_events (
  id text primary key,
  restaurant_id uuid references public.restaurants(id) on delete cascade,
  type text not null,
  received_at timestamptz not null default now(),
  result text
);
create table if not exists public.lodge_secrets (name text primary key, hash text not null);

alter table public.room_types enable row level security;
alter table public.rooms enable row level security;
alter table public.room_rates enable row level security;
alter table public.stays enable row level security;
alter table public.stay_payments enable row level security;
alter table public.channel_settings enable row level security;
alter table public.channel_events enable row level security;
alter table public.lodge_secrets enable row level security;

drop policy if exists "staff read room types" on public.room_types;
create policy "staff read room types" on public.room_types for select using (is_staff(restaurant_id));
drop policy if exists "staff read rooms" on public.rooms;
create policy "staff read rooms" on public.rooms for select using (is_staff(restaurant_id));
drop policy if exists "staff read room rates" on public.room_rates;
create policy "staff read room rates" on public.room_rates for select using (is_staff(restaurant_id));
drop policy if exists "staff read stays" on public.stays;
create policy "staff read stays" on public.stays for select using (is_staff(restaurant_id));
drop policy if exists "staff read stay payments" on public.stay_payments;
create policy "staff read stay payments" on public.stay_payments for select using (is_staff(restaurant_id));
drop policy if exists "managers read channel settings" on public.channel_settings;
create policy "managers read channel settings" on public.channel_settings for select using (can(restaurant_id, 'settings'));
drop policy if exists "managers read channel events" on public.channel_events;
create policy "managers read channel events" on public.channel_events for select using (can(restaurant_id, 'settings'));
-- lodge_secrets: no policies; only the functions below read it.

-- New lodges: rooms on, restaurant features off (they can be switched on for an in-house restaurant).
create or replace function public.module_defaults()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_type text;
begin
  select business_type into v_type from restaurants where id = new.restaurant_id;
  new.modules := jsonb_build_object(
      'stock',        v_type in ('retail', 'salon'),
      'khata',        v_type = 'retail',
      'quotes',       v_type = 'retail',
      'returns',      v_type = 'retail',
      'appointments', v_type = 'salon',
      'loyalty',      v_type = 'salon',
      'rooms',        v_type = 'lodge')
    || case when v_type = 'lodge'
            then '{"dine_in": false, "tables": false, "kot": false, "kitchen": false, "delivery": false}'::jsonb
            else '{}'::jsonb end
    || coalesce(new.modules, '{}'::jsonb);
  if v_type = 'salon' then
    new.loyalty := coalesce(new.loyalty, '{}'::jsonb) || '{"on": true}'::jsonb;
    if not exists (select 1 from stylists where restaurant_id = new.restaurant_id) then
      insert into stylists (restaurant_id, name) values (new.restaurant_id, 'Stylist 1');
    end if;
  end if;
  return new;
end;
$$;

-- ---------- Helpers ----------
create or replace function public.lodge_lock(p_restaurant uuid)
returns void language sql set search_path = public
as $$ select pg_advisory_xact_lock(hashtextextended('lodge:' || p_restaurant::text, 0)); $$;
revoke execute on function public.lodge_lock(uuid) from public, anon, authenticated;

-- GST on a room night (India): up to 7,500 a night 5%, above 18%. A business can mark rooms up to 1,000 as exempt.
create or replace function public.room_tax_rate(p_restaurant uuid, p_rate numeric)
returns numeric language sql stable set search_path = public
as $$
  select case
    when r.country = 'AE' then case when r.vat_registered then 5 else 0 end
    when p_rate <= 1000 and coalesce((s.lodge ->> 'low_exempt')::boolean, false) then 0
    when p_rate <= 7500 then 5
    else 18 end
  from restaurants r join restaurant_settings s on s.restaurant_id = r.id
  where r.id = p_restaurant;
$$;

-- The price of one night: a set price for that day, else the room type's price.
create or replace function public.night_rate(p_type uuid, p_day date)
returns numeric language sql stable set search_path = public
as $$
  select coalesce((select rate from room_rates where room_type_id = p_type and day = p_day),
                  (select base_rate from room_types where id = p_type));
$$;

-- Free rooms of a type for every night of [from, to), lowest night. A stay counts against the type of the
-- room it sits in (an upgraded guest uses a room of the better type), else against the type it booked.
create or replace function public.lodge_free(p_restaurant uuid, p_type uuid, p_from date, p_to date, p_exclude uuid default null)
returns integer language sql stable set search_path = public
as $$
  select coalesce(min(cap - used), 0)::integer from (
    select d::date as day,
      (select count(*) from rooms where restaurant_id = p_restaurant and room_type_id = p_type and status <> 'out_of_order') as cap,
      (select count(*) from stays s left join rooms rm on rm.id = s.room_id
        where s.restaurant_id = p_restaurant and s.status in ('booked', 'in_house')
          and coalesce(rm.room_type_id, s.room_type_id) = p_type
          and s.check_in <= d::date and s.check_out > d::date
          and s.id is distinct from p_exclude) as used
    from generate_series(p_from, p_to - 1, interval '1 day') d
  ) x;
$$;

create or replace function public.room_is_free(p_room uuid, p_from date, p_to date, p_exclude uuid default null)
returns boolean language sql stable set search_path = public
as $$
  select not exists (select 1 from stays where room_id = p_room and status in ('booked', 'in_house')
                       and daterange(check_in, check_out, '[)') && daterange(p_from, p_to, '[)')
                       and id is distinct from p_exclude)
     and exists (select 1 from rooms where id = p_room and status <> 'out_of_order');
$$;

-- A free room of the type (clean ones first), else a free room of a dearer type (an upgrade).
create or replace function public.pick_room(p_restaurant uuid, p_type uuid, p_from date, p_to date, p_exclude uuid default null, p_upgrade boolean default false)
returns uuid language sql stable set search_path = public
as $$
  select rm.id from rooms rm join room_types rt on rt.id = rm.room_type_id
   where rm.restaurant_id = p_restaurant
     and (rm.room_type_id = p_type or (p_upgrade and rt.base_rate >= (select base_rate from room_types where id = p_type)))
     and room_is_free(rm.id, p_from, p_to, p_exclude)
     and lodge_free(p_restaurant, rm.room_type_id, p_from, p_to, p_exclude) > 0
   order by (rm.room_type_id = p_type) desc, rt.base_rate, (rm.status = 'ready') desc, rm.sort, rm.number
   limit 1;
$$;

create or replace function public.lodge_menu_item(p_restaurant uuid, p_name text, p_price numeric, p_category text, p_unit text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_cat uuid; v_id uuid;
begin
  select id into v_cat from categories where restaurant_id = p_restaurant and name = 'Rooms';
  if v_cat is null then
    insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Rooms', 999) returning id into v_cat;
  end if;
  select id into v_id from menu_items where restaurant_id = p_restaurant and category_id = v_cat and name = p_name;
  if v_id is null then
    insert into menu_items (restaurant_id, category_id, name, price, is_available, sort, unit, hsn, tax_rate, tax_category)
    values (p_restaurant, v_cat, p_name, p_price, false, 999, p_unit, '996311', room_tax_rate(p_restaurant, p_price), p_category)
    returning id into v_id;
  end if;
  return v_id;
end;
$$;
revoke execute on function public.lodge_menu_item(uuid, text, numeric, text, text) from public, anon, authenticated;

-- ---------- Setup ----------
create or replace function public.save_room_type(p_restaurant uuid, p_id uuid, p_info jsonb)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_id uuid := p_id; v_name text := trim(coalesce(p_info ->> 'name', '')); v_rate numeric := coalesce((p_info ->> 'base_rate')::numeric, 0);
begin
  if not can(p_restaurant, 'settings') then raise exception 'You do not have permission to change rooms'; end if;
  if v_name = '' then raise exception 'Give the room type a name'; end if;
  if v_id is null then
    insert into room_types (restaurant_id, name, base_rate, max_adults, max_children, sort)
    values (p_restaurant, v_name, v_rate, coalesce((p_info ->> 'max_adults')::int, 2), coalesce((p_info ->> 'max_children')::int, 1),
            coalesce((p_info ->> 'sort')::int, (select count(*) from room_types where restaurant_id = p_restaurant)))
    returning id into v_id;
  else
    update room_types set name = v_name, base_rate = v_rate,
           max_adults = coalesce((p_info ->> 'max_adults')::int, max_adults),
           max_children = coalesce((p_info ->> 'max_children')::int, max_children),
           sort = coalesce((p_info ->> 'sort')::int, sort)
     where id = v_id and restaurant_id = p_restaurant;
    if not found then raise exception 'Room type not found'; end if;
  end if;
  update room_types set menu_item_id = coalesce(menu_item_id, lodge_menu_item(p_restaurant, 'Room night · ' || v_name, v_rate, 'standard', 'night'))
   where id = v_id;
  update menu_items set name = 'Room night · ' || v_name, price = v_rate where id = (select menu_item_id from room_types where id = v_id);
  return v_id;
end;
$$;

create or replace function public.save_room(p_restaurant uuid, p_id uuid, p_info jsonb)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_id uuid := p_id; v_type uuid := (p_info ->> 'room_type_id')::uuid;
begin
  if not can(p_restaurant, 'settings') then raise exception 'You do not have permission to change rooms'; end if;
  if not exists (select 1 from room_types where id = v_type and restaurant_id = p_restaurant) then raise exception 'Choose a room type'; end if;
  if v_id is null then
    insert into rooms (restaurant_id, room_type_id, number, floor, sort)
    values (p_restaurant, v_type, trim(p_info ->> 'number'), coalesce(trim(p_info ->> 'floor'), ''), coalesce((p_info ->> 'sort')::int, 0))
    returning id into v_id;
  else
    if exists (select 1 from stays where room_id = v_id and status in ('booked', 'in_house')
                and room_type_id <> v_type and check_out > current_date)
       and v_type <> (select room_type_id from rooms where id = v_id) then
      raise exception 'This room has bookings. Move them before changing its type.';
    end if;
    update rooms set room_type_id = v_type, number = trim(p_info ->> 'number'), floor = coalesce(trim(p_info ->> 'floor'), floor),
           sort = coalesce((p_info ->> 'sort')::int, sort)
     where id = v_id and restaurant_id = p_restaurant;
    if not found then raise exception 'Room not found'; end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.delete_room(p_room uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_rid uuid;
begin
  select restaurant_id into v_rid from rooms where id = p_room;
  if v_rid is null or not can(v_rid, 'settings') then raise exception 'Room not found'; end if;
  if exists (select 1 from stays where room_id = p_room) then raise exception 'This room has bookings, so it cannot be deleted. Mark it out of order instead.'; end if;
  delete from rooms where id = p_room;
end;
$$;

create or replace function public.set_room_status(p_room uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public
as $$
declare v_rid uuid;
begin
  select restaurant_id into v_rid from rooms where id = p_room;
  if v_rid is null or not can(v_rid, 'billing') then raise exception 'Room not found'; end if;
  if p_status not in ('ready', 'dirty', 'out_of_order') then raise exception 'Unknown status'; end if;
  perform lodge_lock(v_rid);
  if p_status = 'out_of_order' and exists (select 1 from stays where room_id = p_room and status = 'in_house') then
    raise exception 'A guest is in this room. Move them first.';
  end if;
  update rooms set status = p_status, note = coalesce(p_note, note) where id = p_room;
end;
$$;

create or replace function public.set_room_rates(p_restaurant uuid, p_type uuid, p_from date, p_to date, p_rate numeric)
returns integer language plpgsql security definer set search_path = public
as $$
declare n integer;
begin
  if not can(p_restaurant, 'settings') then raise exception 'You do not have permission to change prices'; end if;
  if not exists (select 1 from room_types where id = p_type and restaurant_id = p_restaurant) then raise exception 'Room type not found'; end if;
  if p_to < p_from or p_to - p_from > 500 then raise exception 'Choose up to 500 days'; end if;
  if p_rate is null then
    delete from room_rates where room_type_id = p_type and day between p_from and p_to;
  else
    if p_rate < 0 then raise exception 'Price cannot be negative'; end if;
    insert into room_rates (room_type_id, day, restaurant_id, rate)
    select p_type, d::date, p_restaurant, p_rate from generate_series(p_from, p_to, interval '1 day') d
    on conflict (room_type_id, day) do update set rate = excluded.rate;
  end if;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- ---------- Folio: the stay's bill ----------
create or replace function public.folio_sync(p_stay uuid)
returns uuid language plpgsql security definer set search_path = public
as $$
declare s stays%rowtype; v_order uuid; v_bill integer; v_room text; v_type text; v_item uuid; v_fee numeric; v_fee_item uuid;
  n record; v_cust text;
begin
  select * into s from stays where id = p_stay;
  select number into v_room from rooms where id = s.room_id;
  select name, menu_item_id into v_type, v_item from room_types where id = s.room_type_id;
  v_order := s.order_id;
  if v_order is null then
    update restaurants set bill_seq = bill_seq + 1 where id = s.restaurant_id returning bill_seq into v_bill;
    insert into orders (restaurant_id, bill_no, token_no, order_type, status, stay_id, customer_id, customer_name, customer_phone, order_note, created_by)
    values (s.restaurant_id, v_bill, next_token(s.restaurant_id), 'takeaway', 'open', s.id, s.customer_id, s.guest_name, s.guest_phone,
            'Room ' || coalesce(v_room, '') || ' · ' || to_char(s.check_in, 'DD Mon') || ' – ' || to_char(s.check_out, 'DD Mon'), auth.uid())
    returning id into v_order;
    update stays set order_id = v_order where id = s.id;
  else
    if (select status from orders where id = v_order) <> 'open' then return v_order; end if;
    update orders set customer_id = s.customer_id, customer_name = s.guest_name, customer_phone = s.guest_phone,
           order_note = 'Room ' || coalesce(v_room, '') || ' · ' || to_char(s.check_in, 'DD Mon') || ' – ' || to_char(s.check_out, 'DD Mon')
     where id = v_order;
  end if;
  -- Room nights and the per-night fee are kept in step with the stay; other charges are left alone.
  delete from order_items where order_id = v_order and note in ('auto:room', 'auto:fee');
  for n in select d::date as day,
                  coalesce((select (e ->> 'amount')::numeric from jsonb_array_elements(s.nightly) e where (e ->> 'date')::date = d::date limit 1),
                           night_rate(s.room_type_id, d::date)) as amount
             from generate_series(s.check_in, s.check_out - 1, interval '1 day') d loop
    insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note, unit, hsn, tax_rate)
    values (v_order, s.restaurant_id, v_item, 'Room ' || coalesce(v_room, '') || ' · ' || v_type || ' · ' || to_char(n.day, 'DD Mon'),
            n.amount, 1, 'auto:room', 'night', '996311', room_tax_rate(s.restaurant_id, n.amount));
  end loop;
  v_fee := coalesce((select (lodge ->> 'tourism_fee')::numeric from restaurant_settings where restaurant_id = s.restaurant_id), 0);
  if v_fee > 0 then
    v_fee_item := lodge_menu_item(s.restaurant_id, 'Tourism fee', v_fee, 'out_of_scope', 'night');
    insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note, unit, tax_rate)
    values (v_order, s.restaurant_id, v_fee_item, 'Tourism fee (per room, per night)', v_fee,
            least(s.check_out - s.check_in, 30), 'auto:fee', 'night', 0);
  end if;
  perform recalc_order(v_order);
  return v_order;
end;
$$;
revoke execute on function public.folio_sync(uuid) from public, anon, authenticated;

-- ---------- Bookings ----------
create or replace function public.save_stay(p_restaurant uuid, p_id uuid, p_info jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare s stays%rowtype; v_type uuid; v_room uuid; v_in date; v_out date; v_rate numeric; v_nightly jsonb; v_total numeric;
  v_free integer; v_name text;
begin
  if not can(p_restaurant, 'billing') then raise exception 'You do not have permission to take bookings'; end if;
  perform lodge_lock(p_restaurant);
  if p_id is not null then
    select * into s from stays where id = p_id and restaurant_id = p_restaurant for update;
    if not found then raise exception 'Booking not found'; end if;
    if s.status not in ('booked', 'in_house') then raise exception 'This booking is closed'; end if;
  end if;
  v_type := coalesce((p_info ->> 'room_type_id')::uuid, s.room_type_id);
  v_room := case when p_info ? 'room_id' then nullif(p_info ->> 'room_id', '')::uuid else s.room_id end;
  v_in := coalesce((p_info ->> 'check_in')::date, s.check_in);
  v_out := coalesce((p_info ->> 'check_out')::date, s.check_out);
  v_name := trim(coalesce(p_info ->> 'guest_name', s.guest_name, ''));
  if v_name = '' then raise exception 'Enter the guest name'; end if;
  if v_in is null or v_out is null or v_out <= v_in then raise exception 'Check-out must be after check-in'; end if;
  if p_id is null and v_in < (now() at time zone (select time_zone from restaurants where id = p_restaurant))::date then
    raise exception 'Check-in cannot be in the past';
  end if;
  if s.status = 'in_house' and v_in <> s.check_in then raise exception 'The guest is already in. Change the check-out date instead.'; end if;
  if not exists (select 1 from room_types where id = v_type and restaurant_id = p_restaurant) then raise exception 'Choose a room type'; end if;
  if s.zs_booking_id is not null and (v_in <> s.check_in or v_out <> s.check_out or v_type <> s.room_type_id) and s.status = 'booked' then
    raise exception 'This booking came from %. Change the dates there; they will update here.', initcap(replace(s.source, '_', '.'));
  end if;
  if v_room is not null then
    if not exists (select 1 from rooms where id = v_room and restaurant_id = p_restaurant) then raise exception 'Room not found'; end if;
    if not room_is_free(v_room, v_in, v_out, p_id) then
      raise exception 'Room % is not free for these nights', (select number from rooms where id = v_room);
    end if;
  else
    v_free := lodge_free(p_restaurant, v_type, v_in, v_out, p_id);
    if v_free < 1 then
      raise exception 'No % room is free for all these nights', (select name from room_types where id = v_type);
    end if;
  end if;
  v_rate := nullif(p_info ->> 'rate', '')::numeric;
  select jsonb_agg(jsonb_build_object('date', d::date, 'amount', coalesce(v_rate, night_rate(v_type, d::date))) order by d),
         sum(coalesce(v_rate, night_rate(v_type, d::date)))
    into v_nightly, v_total
    from generate_series(v_in, v_out - 1, interval '1 day') d;
  if s.zs_booking_id is not null then v_nightly := s.nightly; v_total := s.total; end if;

  if p_id is null then
    insert into stays (restaurant_id, room_type_id, room_id, status, source, guest_name, guest_phone, guest_email, adults, children,
                       check_in, check_out, nightly, total, notes, created_by)
    values (p_restaurant, v_type, v_room, 'booked', coalesce(nullif(p_info ->> 'source', ''), 'direct'), v_name,
            nullif(trim(p_info ->> 'guest_phone'), ''), nullif(trim(p_info ->> 'guest_email'), ''),
            coalesce((p_info ->> 'adults')::int, 1), coalesce((p_info ->> 'children')::int, 0),
            v_in, v_out, v_nightly, v_total, coalesce(p_info ->> 'notes', ''), auth.uid())
    returning * into s;
  else
    update stays set room_type_id = v_type, room_id = v_room, guest_name = v_name,
           guest_phone = case when p_info ? 'guest_phone' then nullif(trim(p_info ->> 'guest_phone'), '') else guest_phone end,
           guest_email = case when p_info ? 'guest_email' then nullif(trim(p_info ->> 'guest_email'), '') else guest_email end,
           adults = coalesce((p_info ->> 'adults')::int, adults), children = coalesce((p_info ->> 'children')::int, children),
           check_in = v_in, check_out = v_out, nightly = v_nightly, total = v_total,
           notes = coalesce(p_info ->> 'notes', notes), updated_at = now()
     where id = p_id returning * into s;
    if s.status = 'in_house' then perform folio_sync(s.id); end if;
  end if;
  return jsonb_build_object('id', s.id, 'room_id', s.room_id);
end;
$$;

create or replace function public.stay_action(p_stay uuid, p_action text, p_info jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare s stays%rowtype; v_room uuid; v_today date; v_phone text; v_cust uuid; v_order orders%rowtype; v_out date; v_country text;
begin
  select * into s from stays where id = p_stay;
  if not found or not can(s.restaurant_id, 'billing') then raise exception 'Booking not found'; end if;
  perform lodge_lock(s.restaurant_id);
  select * into s from stays where id = p_stay for update;
  select (now() at time zone time_zone)::date, country into v_today, v_country from restaurants where id = s.restaurant_id;

  if p_action = 'check_in' then
    if s.status <> 'booked' then raise exception 'Only a booked stay can check in'; end if;
    if s.check_in > v_today then raise exception 'This booking starts on %. Change the dates to check in today.', to_char(s.check_in, 'DD Mon'); end if;
    v_room := coalesce(nullif(p_info ->> 'room_id', '')::uuid, s.room_id, pick_room(s.restaurant_id, s.room_type_id, s.check_in, s.check_out, s.id));
    if v_room is null then raise exception 'No room is free. Choose a room first.'; end if;
    if not room_is_free(v_room, s.check_in, s.check_out, s.id) then raise exception 'That room is not free for this stay'; end if;
    if (select status from rooms where id = v_room) = 'dirty' and not coalesce((p_info ->> 'allow_dirty')::boolean, false) then
      raise exception 'Room % is not cleaned yet', (select number from rooms where id = v_room);
    end if;
    if coalesce((p_info ->> 'foreign_guest')::boolean, s.foreign_guest)
       and coalesce(nullif(trim(p_info ->> 'passport_no'), ''), s.passport_no) is null then
      raise exception 'Enter the passport number for a foreign guest';
    end if;
    v_phone := coalesce(norm_phone(v_country, coalesce(p_info ->> 'guest_phone', s.guest_phone)), nullif(regexp_replace(coalesce(p_info ->> 'guest_phone', s.guest_phone, ''), '[^0-9+]', '', 'g'), ''));
    if v_phone is not null then
      insert into customers (restaurant_id, phone, name) values (s.restaurant_id, v_phone, s.guest_name)
      on conflict (restaurant_id, phone) do update set name = coalesce(nullif(customers.name, ''), excluded.name)
      returning id into v_cust;
    end if;
    update stays set status = 'in_house', room_id = v_room, checked_in_at = now(), customer_id = coalesce(v_cust, customer_id),
           guest_name = coalesce(nullif(trim(p_info ->> 'guest_name'), ''), guest_name),
           guest_phone = coalesce(v_phone, guest_phone),
           adults = coalesce((p_info ->> 'adults')::int, adults), children = coalesce((p_info ->> 'children')::int, children),
           foreign_guest = coalesce((p_info ->> 'foreign_guest')::boolean, foreign_guest),
           nationality = coalesce(nullif(trim(p_info ->> 'nationality'), ''), nationality),
           id_type = coalesce(nullif(trim(p_info ->> 'id_type'), ''), id_type),
           id_last4 = coalesce(nullif(right(regexp_replace(coalesce(p_info ->> 'id_number', ''), '[^A-Za-z0-9]', '', 'g'), 4), ''), id_last4),
           passport_no = coalesce(nullif(upper(trim(p_info ->> 'passport_no')), ''), passport_no),
           visa_no = coalesce(nullif(upper(trim(p_info ->> 'visa_no')), ''), visa_no),
           conflict = null, updated_at = now()
     where id = s.id;
    perform folio_sync(s.id);
  elsif p_action = 'check_out' then
    if s.status <> 'in_house' then raise exception 'The guest is not in house'; end if;
    select * into v_order from orders where id = s.order_id;
    if v_order.status <> 'settled' and coalesce(v_order.total, 0) > 0 then raise exception 'Take payment for the bill first'; end if;
    update stays set status = 'checked_out', checked_out_at = now(),
           check_out = case when check_out > v_today and v_today > check_in then v_today else check_out end, updated_at = now()
     where id = s.id;
    update rooms set status = 'dirty' where id = s.room_id;
  elsif p_action = 'cancel' then
    if s.status <> 'booked' then raise exception 'Only a booking that has not checked in can be cancelled'; end if;
    if s.zs_booking_id is not null then raise exception 'Cancel this booking on %. It will update here.', initcap(replace(s.source, '_', '.')); end if;
    update stays set status = 'cancelled', updated_at = now() where id = s.id;
  elsif p_action = 'no_show' then
    if s.status <> 'booked' or s.check_in > v_today then raise exception 'Only a booking due today or earlier can be a no-show'; end if;
    update stays set status = 'no_show', updated_at = now() where id = s.id;
  elsif p_action = 'move' then
    v_room := nullif(p_info ->> 'room_id', '')::uuid;
    if s.status not in ('booked', 'in_house') then raise exception 'This booking is closed'; end if;
    if v_room is null or not exists (select 1 from rooms where id = v_room and restaurant_id = s.restaurant_id) then raise exception 'Choose a room'; end if;
    if not room_is_free(v_room, greatest(s.check_in, case when s.status = 'in_house' then v_today else s.check_in end), s.check_out, s.id) then
      raise exception 'Room % is not free for this stay', (select number from rooms where id = v_room);
    end if;
    if s.status = 'in_house' and s.room_id is not null and s.room_id <> v_room then update rooms set status = 'dirty' where id = s.room_id; end if;
    update stays set room_id = v_room, conflict = null, updated_at = now() where id = s.id;
    if s.status = 'in_house' then perform folio_sync(s.id); end if;
  elsif p_action = 'change_dates' then
    v_out := (p_info ->> 'check_out')::date;
    if s.status not in ('booked', 'in_house') then raise exception 'This booking is closed'; end if;
    if v_out is null or v_out <= s.check_in then raise exception 'Check-out must be after check-in'; end if;
    if s.room_id is not null and not room_is_free(s.room_id, s.check_in, v_out, s.id) then
      raise exception 'Room % is booked by someone else on those nights. Move the guest first.', (select number from rooms where id = s.room_id);
    end if;
    if s.room_id is null and lodge_free(s.restaurant_id, s.room_type_id, s.check_in, v_out, s.id) < 1 then
      raise exception 'No room of this type is free for the extra nights';
    end if;
    update stays set check_out = v_out, updated_at = now(),
           nightly = (select jsonb_agg(jsonb_build_object('date', d::date, 'amount',
                       coalesce((select (e ->> 'amount')::numeric from jsonb_array_elements(s.nightly) e where (e ->> 'date')::date = d::date limit 1),
                                night_rate(s.room_type_id, d::date))) order by d)
                      from generate_series(s.check_in, v_out - 1, interval '1 day') d)
     where id = s.id;
    update stays set total = (select coalesce(sum((e ->> 'amount')::numeric), 0) from jsonb_array_elements(nightly) e) where id = s.id;
    if s.status = 'in_house' then perform folio_sync(s.id); end if;
  elsif p_action = 'form_c_in' then
    update stays set form_c_in_at = now() where id = s.id;
  elsif p_action = 'form_c_out' then
    update stays set form_c_out_at = now() where id = s.id;
  elsif p_action = 'resolve' then
    update stays set conflict = null where id = s.id;
  else
    raise exception 'Unknown action';
  end if;
  return jsonb_build_object('id', s.id);
end;
$$;

-- Extra charges on the room bill (laundry, extra bed, minibar…).
create or replace function public.add_stay_charge(p_stay uuid, p_name text, p_amount numeric, p_qty numeric default 1, p_tax_rate numeric default null)
returns void language plpgsql security definer set search_path = public
as $$
declare s stays%rowtype; v_item uuid;
begin
  select * into s from stays where id = p_stay;
  if not found or not can(s.restaurant_id, 'billing') then raise exception 'Booking not found'; end if;
  if s.status <> 'in_house' or s.order_id is null then raise exception 'Add charges while the guest is in house'; end if;
  if (select status from orders where id = s.order_id) <> 'open' then raise exception 'The bill is already paid'; end if;
  if coalesce(trim(p_name), '') = '' or p_amount is null or p_amount <= 0 or coalesce(p_qty, 0) <= 0 then raise exception 'Enter what it is for and the amount'; end if;
  v_item := lodge_menu_item(s.restaurant_id, 'Extra charge', 0, 'standard', 'nos');
  insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note, unit, tax_rate)
  values (s.order_id, s.restaurant_id, v_item, trim(p_name), p_amount, p_qty, '', 'nos',
          coalesce(p_tax_rate, (select gst_rate from restaurant_settings where restaurant_id = s.restaurant_id), 0));
  perform recalc_order(s.order_id);
end;
$$;

create or replace function public.remove_stay_charge(p_line uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_order uuid; v_rid uuid;
begin
  select oi.order_id, oi.restaurant_id into v_order, v_rid from order_items oi join orders o on o.id = oi.order_id
   where oi.id = p_line and o.stay_id is not null and o.status = 'open' and oi.note not in ('auto:room', 'auto:fee');
  if v_order is null or not can(v_rid, 'cancel_bill') then raise exception 'You cannot remove this charge'; end if;
  delete from order_items where id = p_line;
  perform recalc_order(v_order);
end;
$$;

-- A restaurant bill charged to the room: its lines move to the room bill, the restaurant bill is closed.
create or replace function public.post_to_room(p_order uuid, p_stay uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare o orders%rowtype; s stays%rowtype;
begin
  select * into o from orders where id = p_order for update;
  select * into s from stays where id = p_stay;
  if o.id is null or s.id is null or o.restaurant_id <> s.restaurant_id or not can(o.restaurant_id, 'billing') then raise exception 'Bill not found'; end if;
  if o.stay_id is not null then raise exception 'This is already a room bill'; end if;
  if o.status not in ('open', 'held') then raise exception 'Only an unpaid bill can go to a room'; end if;
  if s.status <> 'in_house' or s.order_id is null then raise exception 'The guest is not in house'; end if;
  insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note, unit, hsn, tax_rate, tax_category)
  select s.order_id, oi.restaurant_id, oi.menu_item_id, oi.name, oi.unit_price, oi.qty, 'from bill #' || o.bill_no, oi.unit, oi.hsn, oi.tax_rate, oi.tax_category
    from order_items oi where oi.order_id = o.id;
  update orders set status = 'cancelled', order_note = trim(coalesce(order_note, '') || ' Charged to room ' ||
         coalesce((select number from rooms where id = s.room_id), '') || ' (bill #' || (select bill_no from orders where id = s.order_id) || ')'), updated_at = now()
   where id = o.id;
  perform recalc_order(s.order_id);
end;
$$;

create or replace function public.add_stay_payment(p_stay uuid, p_method text, p_amount numeric, p_reference text default null)
returns void language plpgsql security definer set search_path = public
as $$
declare s stays%rowtype;
begin
  select * into s from stays where id = p_stay;
  if not found or not can(s.restaurant_id, 'settle') then raise exception 'You do not have permission to take payments'; end if;
  if s.status not in ('booked', 'in_house') then raise exception 'This booking is closed'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount'; end if;
  insert into stay_payments (stay_id, restaurant_id, method, amount, reference, created_by)
  values (s.id, s.restaurant_id, p_method::payment_method, p_amount, nullif(trim(p_reference), ''), auth.uid());
end;
$$;

-- The room bill is paid through settle_order like any bill; it must not be edited from the billing screen.
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.save_order(uuid, uuid, order_type, uuid, jsonb, text, jsonb, order_status, boolean)'::regprocedure);
  if position('This is a room bill' in d) = 0 then
    d := replace(d, E'    if v_order.status in (''settled'', ''cancelled'') then raise exception ''This bill is already closed''; end if;\n',
      E'    if v_order.status in (''settled'', ''cancelled'') then raise exception ''This bill is already closed''; end if;\n'
      || E'    if v_order.stay_id is not null then raise exception ''This is a room bill. Open it from Rooms.''; end if;\n');
    if position('This is a room bill' in d) = 0 then raise exception 'Could not patch save_order'; end if;
    execute d;
  end if;
end
$do$;

-- ---------- Channel manager (ZimmerStack) ----------
create or replace function public.ingest_token_ok(p_token text)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from lodge_secrets where name = 'ingest' and hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')); $$;
revoke execute on function public.ingest_token_ok(text) from public, anon, authenticated;

-- Rooms free to sell per room type and night, for the channel manager. Rooms held back stay off the sites.
create or replace function public.lodge_availability(p_restaurant uuid, p_from date, p_to date, p_token text default null)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare v_hold integer;
begin
  if not (ingest_token_ok(p_token) or is_staff(p_restaurant)) then raise exception 'Not allowed'; end if;
  if p_to < p_from or p_to - p_from > 500 then raise exception 'Up to 500 days'; end if;
  select coalesce(hold_back, 0) into v_hold from channel_settings where restaurant_id = p_restaurant;
  return coalesce((
    select jsonb_agg(jsonb_build_object('room_type_id', rt.id, 'zs_room_type_id', rt.zs_room_type_id, 'zs_rate_plan_id', rt.zs_rate_plan_id,
                                        'date', d::date, 'available', greatest(lodge_free(p_restaurant, rt.id, d::date, d::date + 1) - coalesce(v_hold, 0), 0),
                                        'rate', night_rate(rt.id, d::date)) order by rt.sort, d)
      from room_types rt cross join generate_series(p_from, p_to, interval '1 day') d
     where rt.restaurant_id = p_restaurant), '[]'::jsonb);
end;
$$;
revoke execute on function public.lodge_availability(uuid, date, date, text) from public;
grant execute on function public.lodge_availability(uuid, date, date, text) to anon, authenticated;

create or replace function public.channel_targets(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  if not ingest_token_ok(p_token) then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('restaurant_id', c.restaurant_id, 'zs_property_id', c.zs_property_id,
                                                       'time_zone', r.time_zone, 'country', r.country, 'last_event_at', c.last_event_at))
                     from channel_settings c join restaurants r on r.id = c.restaurant_id
                    where c.enabled and c.zs_property_id is not null and r.status <> 'suspended'), '[]'::jsonb);
end;
$$;
revoke execute on function public.channel_targets(text) from public;
grant execute on function public.channel_targets(text) to anon;

create or replace function public.channel_mark(p_token text, p_restaurant uuid, p_error text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not ingest_token_ok(p_token) then raise exception 'Not allowed'; end if;
  update channel_settings set last_push_at = case when p_error is null then now() else last_push_at end,
         last_push_error = p_error, updated_at = now()
   where restaurant_id = p_restaurant;
end;
$$;
revoke execute on function public.channel_mark(text, uuid, text) from public;
grant execute on function public.channel_mark(text, uuid, text) to anon;

-- Owner screen: property id, on/off, rooms held back, and the room type ids the channel manager gave.
create or replace function public.save_channel_settings(p_restaurant uuid, p_info jsonb)
returns void language plpgsql security definer set search_path = public
as $$
declare t jsonb;
begin
  if not can(p_restaurant, 'settings') then raise exception 'You do not have permission to change this'; end if;
  insert into channel_settings (restaurant_id) values (p_restaurant) on conflict do nothing;
  update channel_settings set
    zs_property_id = case when p_info ? 'zs_property_id' then nullif(p_info ->> 'zs_property_id', '')::bigint else zs_property_id end,
    enabled = coalesce((p_info ->> 'enabled')::boolean, enabled),
    hold_back = coalesce((p_info ->> 'hold_back')::int, hold_back), updated_at = now()
   where restaurant_id = p_restaurant;
  for t in select * from jsonb_array_elements(coalesce(p_info -> 'room_types', '[]'::jsonb)) loop
    update room_types set zs_room_type_id = nullif(t ->> 'zs_room_type_id', '')::bigint, zs_rate_plan_id = nullif(t ->> 'zs_rate_plan_id', '')::bigint
     where id = (t ->> 'id')::uuid and restaurant_id = p_restaurant;
  end loop;
end;
$$;

-- One webhook event from the channel manager. Safe to receive twice (the event id is remembered) and in any
-- order (an older version of a booking never overwrites a newer one). Returns the hotel to send numbers to.
create or replace function public.channel_ingest(p_token text, p_event jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v_rid uuid; v_type text := p_event ->> 'type'; b jsonb; rm jsonb; i integer; s stays%rowtype; v_rt uuid; v_status text;
  v_in date; v_out date; v_ver integer; v_src text; v_nightly jsonb; v_room uuid; v_conflict text; v_upg uuid; v_new boolean;
  v_from date; v_to date;
begin
  if not ingest_token_ok(p_token) then raise exception 'Not allowed'; end if;
  select restaurant_id into v_rid from channel_settings where zs_property_id = nullif(p_event #>> '{property,id}', '')::bigint;
  insert into channel_events (id, restaurant_id, type) values (p_event ->> 'id', v_rid, coalesce(v_type, '?')) on conflict (id) do nothing;
  if not found then return jsonb_build_object('result', 'duplicate'); end if;
  if v_rid is null then
    update channel_events set result = 'unknown property' where id = p_event ->> 'id';
    return jsonb_build_object('result', 'unknown property');
  end if;
  update channel_settings set last_event_at = now() where restaurant_id = v_rid;

  if v_type in ('channel.sync.alert', 'channel.drift.detected') then
    update channel_settings set last_push_error = coalesce(p_event #>> '{data,sync,message}', 'The sites report a difference; sending all numbers again.') where restaurant_id = v_rid;
    update channel_events set result = 'alert' where id = p_event ->> 'id';
    return jsonb_build_object('result', 'alert', 'restaurant_id', v_rid, 'resync', true);
  end if;
  if v_type not like 'channel.booking.%' then
    update channel_events set result = 'ignored' where id = p_event ->> 'id';
    return jsonb_build_object('result', 'ignored', 'restaurant_id', v_rid);
  end if;

  perform lodge_lock(v_rid);
  b := p_event #> '{data,booking}';
  v_ver := coalesce((b ->> 'version')::int, 0);
  v_in := (b #>> '{stay,checkIn}')::date;
  v_out := (b #>> '{stay,checkOut}')::date;
  v_from := v_in; v_to := v_out;
  v_src := case lower(coalesce(b #>> '{channel,otaName}', ''))
             when 'booking.com' then 'booking_com' when 'agoda' then 'agoda' when 'expedia' then 'expedia'
             when 'airbnb' then 'airbnb' when 'makemytrip' then 'mmt' when 'goibibo' then 'mmt' else 'other' end;

  i := 0;
  for rm in select * from jsonb_array_elements(coalesce(b -> 'rooms', '[]'::jsonb)) loop
    i := i + 1;
    select * into s from stays where restaurant_id = v_rid and zs_booking_id = (b ->> 'id')::bigint and zs_room_index = i for update;
    v_new := not found;
    if not v_new and coalesce(s.zs_version, 0) >= v_ver then continue; end if;
    if not v_new then v_from := least(v_from, s.check_in); v_to := greatest(v_to, s.check_out); end if;
    select id into v_rt from room_types where restaurant_id = v_rid and zs_room_type_id = (rm ->> 'roomTypeId')::bigint;
    v_conflict := null;
    if v_rt is null then
      v_rt := coalesce(s.room_type_id, (select id from room_types where restaurant_id = v_rid order by sort, name limit 1));
      v_conflict := 'Room type "' || coalesce(rm ->> 'roomTypeName', '?') || '" from ' || coalesce(b #>> '{channel,otaName}', 'the site') || ' is not matched to a room type here.';
    end if;
    if v_rt is null then continue; end if;
    v_status := case when b ->> 'status' = 'CANCELLED' or rm ->> 'status' = 'CANCELLED' then 'cancelled' else 'booked' end;
    select coalesce(jsonb_agg(jsonb_build_object('date', n ->> 'date', 'amount', (n ->> 'amount')::numeric)), '[]'::jsonb)
      into v_nightly from jsonb_array_elements(coalesce(rm -> 'nightlyRates', '[]'::jsonb)) n;
    if jsonb_array_length(v_nightly) = 0 then
      select jsonb_agg(jsonb_build_object('date', d::date, 'amount', coalesce((rm ->> 'ratePerNight')::numeric, night_rate(v_rt, d::date))) order by d)
        into v_nightly from generate_series(v_in, v_out - 1, interval '1 day') d;
    end if;

    if v_new then
      insert into stays (restaurant_id, room_type_id, status, source, source_ref, zs_booking_id, zs_room_index, zs_version, guest_name, guest_phone,
                         guest_email, guest_country, adults, children, check_in, check_out, nightly, total, payment_collect, ota_commission, notes)
      values (v_rid, v_rt, v_status, v_src, b #>> '{channel,otaReservationCode}', (b ->> 'id')::bigint, i, v_ver,
              coalesce(nullif(b #>> '{guest,fullName}', ''), 'Guest'), nullif(b #>> '{guest,phone}', ''), nullif(b #>> '{guest,email}', ''),
              nullif(b #>> '{guest,country}', ''), greatest(coalesce((b #>> '{occupancy,adults}')::int, 1), 1), coalesce((b #>> '{occupancy,children}')::int, 0),
              v_in, v_out, v_nightly, coalesce((rm ->> 'amount')::numeric, 0),
              case when b #>> '{amounts,paymentCollect}' in ('ota', 'property') then b #>> '{amounts,paymentCollect}' else 'unknown' end,
              nullif(rm ->> 'commission', '')::numeric, coalesce(b ->> 'notes', ''))
      returning * into s;
    else
      if s.status = 'in_house' and v_status = 'cancelled' then
        update stays set zs_version = v_ver, conflict = 'Cancelled on ' || coalesce(b #>> '{channel,otaName}', 'the site') || ' but the guest is in house.' where id = s.id;
        continue;
      end if;
      update stays set room_type_id = v_rt, status = case when s.status in ('in_house', 'checked_out') then s.status else v_status end,
             zs_version = v_ver, guest_name = coalesce(nullif(b #>> '{guest,fullName}', ''), guest_name),
             guest_phone = coalesce(nullif(b #>> '{guest,phone}', ''), guest_phone), guest_email = coalesce(nullif(b #>> '{guest,email}', ''), guest_email),
             check_in = case when s.status = 'in_house' then check_in else v_in end, check_out = v_out,
             nightly = v_nightly, total = coalesce((rm ->> 'amount')::numeric, total),
             payment_collect = case when b #>> '{amounts,paymentCollect}' in ('ota', 'property') then b #>> '{amounts,paymentCollect}' else payment_collect end,
             updated_at = now()
       where id = s.id returning * into s;
    end if;

    if s.status in ('booked', 'in_house') then
      -- Keep the room if it is still free for the new dates; else find one; else upgrade; else flag it.
      v_room := s.room_id;
      if v_room is not null and (not room_is_free(v_room, s.check_in, s.check_out, s.id)
                                 or ((select room_type_id from rooms where id = v_room) <> v_rt and s.status = 'booked')) then
        if s.status = 'booked' then v_room := null; end if;
      end if;
      update stays set room_id = null where id = s.id and v_room is null and room_id is not null;
      if v_room is null and s.status = 'booked' then
        if lodge_free(v_rid, v_rt, s.check_in, s.check_out, s.id) >= 1 then
          v_room := pick_room(v_rid, v_rt, s.check_in, s.check_out, s.id);
        else
          v_upg := pick_room(v_rid, v_rt, s.check_in, s.check_out, s.id, true);
          if v_upg is not null then
            v_room := v_upg;
            v_conflict := coalesce(v_conflict || ' ', '') || 'No ' || (select name from room_types where id = v_rt) || ' room was free, so this guest was upgraded to room '
                          || (select number from rooms where id = v_upg) || '.';
          else
            v_conflict := coalesce(v_conflict || ' ', '') || 'Overbooked: no room is free for ' || to_char(s.check_in, 'DD Mon') || ' – ' || to_char(s.check_out, 'DD Mon')
                          || '. Move a guest or call this guest.';
          end if;
        end if;
      end if;
      update stays set room_id = v_room, conflict = v_conflict where id = s.id;
      if s.status = 'in_house' then perform folio_sync(s.id); end if;
    end if;
  end loop;

  update channel_events set result = 'ok' where id = p_event ->> 'id';
  return jsonb_build_object('result', 'ok', 'restaurant_id', v_rid, 'from', v_from, 'to', v_to);
end;
$$;
revoke execute on function public.channel_ingest(text, jsonb) from public;
grant execute on function public.channel_ingest(text, jsonb) to anon;

-- Grants for the app's own calls
do $$
declare f text;
begin
  foreach f in array array[
    'save_room_type(uuid, uuid, jsonb)', 'save_room(uuid, uuid, jsonb)', 'delete_room(uuid)', 'set_room_status(uuid, text, text)',
    'set_room_rates(uuid, uuid, date, date, numeric)', 'save_stay(uuid, uuid, jsonb)', 'stay_action(uuid, text, jsonb)',
    'add_stay_charge(uuid, text, numeric, numeric, numeric)', 'remove_stay_charge(uuid)', 'post_to_room(uuid, uuid)',
    'add_stay_payment(uuid, text, numeric, text)', 'save_channel_settings(uuid, jsonb)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['room_tax_rate(uuid, numeric)', 'night_rate(uuid, date)', 'lodge_free(uuid, uuid, date, date, uuid)',
                           'room_is_free(uuid, date, date, uuid)', 'pick_room(uuid, uuid, date, date, uuid, boolean)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
end
$$;

-- ---------- New lodges: allowed in both sign-up paths, with an optional sample ----------
create or replace function public.seed_sample_lodge(p_restaurant uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_std uuid; v_dlx uuid; v_ste uuid; n integer;
begin
  if exists (select 1 from room_types where restaurant_id = p_restaurant) then return; end if;
  insert into room_types (restaurant_id, name, base_rate, max_adults, max_children, sort) values
    (p_restaurant, 'Standard', 1800, 2, 1, 0) returning id into v_std;
  insert into room_types (restaurant_id, name, base_rate, max_adults, max_children, sort) values
    (p_restaurant, 'Deluxe', 2800, 3, 1, 1) returning id into v_dlx;
  insert into room_types (restaurant_id, name, base_rate, max_adults, max_children, sort) values
    (p_restaurant, 'Suite', 4500, 4, 2, 2) returning id into v_ste;
  update room_types set menu_item_id = lodge_menu_item(p_restaurant, 'Room night · ' || name, base_rate, 'standard', 'night')
   where restaurant_id = p_restaurant;
  for n in 1..6 loop
    insert into rooms (restaurant_id, room_type_id, number, floor, sort) values (p_restaurant, v_std, (100 + n)::text, 'First floor', n);
  end loop;
  insert into rooms (restaurant_id, room_type_id, number, floor, sort) values
    (p_restaurant, v_dlx, '201', 'Second floor', 11), (p_restaurant, v_dlx, '202', 'Second floor', 12),
    (p_restaurant, v_dlx, '203', 'Second floor', 13), (p_restaurant, v_ste, '204', 'Second floor', 14);
end;
$$;
revoke execute on function public.seed_sample_lodge(uuid) from public, anon, authenticated;

do $do$
declare d text; f text;
begin
  foreach f in array array['public.create_restaurant(text, boolean, text)', 'public.admin_create_business(text, text, text, text, timestamp with time zone, jsonb, integer, boolean)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('seed_sample_lodge' in d) = 0 then
      d := replace(d, E'if p_business_type not in (''restaurant'', ''retail'', ''salon'') then',
                      E'if p_business_type not in (''restaurant'', ''retail'', ''salon'', ''lodge'') then');
      d := replace(d, E'    elsif p_business_type = ''retail'' then perform seed_sample_retail(v_id);\n',
                      E'    elsif p_business_type = ''retail'' then perform seed_sample_retail(v_id);\n'
                      || E'    elsif p_business_type = ''lodge'' then perform seed_sample_lodge(v_id);\n');
      if position('seed_sample_lodge' in d) = 0 or position('''lodge'') then' in d) = 0 then
        raise exception 'Could not patch %', f;
      end if;
      execute d;
    end if;
  end loop;
end
$do$;

-- Front desk staff may trigger a send; they learn only the hotel id, not the settings.
create or replace function public.channel_property(p_restaurant uuid)
returns jsonb language sql stable security definer set search_path = public
as $$
  select case when is_staff(p_restaurant) then
    (select jsonb_build_object('zs_property_id', case when c.enabled then c.zs_property_id end, 'time_zone', r.time_zone, 'country', r.country)
       from restaurants r left join channel_settings c on c.restaurant_id = r.id where r.id = p_restaurant)
  end;
$$;
revoke execute on function public.channel_property(uuid) from public, anon;
grant execute on function public.channel_property(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'stays') then
      alter publication supabase_realtime add table public.stays;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'rooms') then
      alter publication supabase_realtime add table public.rooms;
    end if;
  end if;
end $$;
