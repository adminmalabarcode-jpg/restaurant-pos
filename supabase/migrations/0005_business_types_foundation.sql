-- =====================================================================
-- Foundation for other business types (restaurant, retail/hardware, salon)
--  * business type + feature switches (modules)
--  * GST rate and HSN per item, units, decimal quantities (2.5 kg, 1.75 ton)
--  * customers, remembered by phone, with GSTIN for B2B bills
--  * sample data for each business type
-- =====================================================================

alter table public.restaurants
  add column if not exists business_type text not null default 'restaurant'
    check (business_type in ('restaurant', 'retail', 'salon'));

alter table public.restaurant_settings
  add column if not exists modules jsonb not null
    default '{"dine_in": true, "tables": true, "kot": true, "kitchen": true, "delivery": true}'::jsonb;

alter table public.menu_items
  add column if not exists tax_rate numeric(5,2) check (tax_rate is null or (tax_rate >= 0 and tax_rate <= 40)),
  add column if not exists hsn text,
  add column if not exists unit text not null default 'nos',
  add column if not exists allow_decimal boolean not null default false;

-- Quantities can now be fractional (kg, ton, sq.ft). line_total depends on qty, so rebuild it.
alter table public.order_items drop column line_total;
alter table public.order_items alter column qty type numeric(12,3);
alter table public.order_items
  add column line_total numeric(12,2) generated always as (round(unit_price * qty, 2)) stored,
  add column if not exists unit text not null default 'nos',
  add column if not exists hsn text,
  add column if not exists tax_rate numeric(5,2) not null default 0;

-- Old bill lines keep the GST rate the restaurant had.
update public.order_items oi set tax_rate = s.gst_rate
  from public.restaurant_settings s where s.restaurant_id = oi.restaurant_id;

alter table public.restaurant_settings drop constraint if exists restaurant_settings_gst_rate_check;
alter table public.restaurant_settings add constraint restaurant_settings_gst_rate_check check (gst_rate >= 0 and gst_rate <= 40);

-- ---------- Customers ----------
create table if not exists public.customers (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  phone          text not null,
  name           text,
  gstin          text,
  address        text,
  notes          text,
  created_at     timestamptz not null default now(),
  unique (restaurant_id, phone)
);
alter table public.customers enable row level security;
create policy "staff read customers"   on public.customers for select using (is_staff(restaurant_id));
create policy "staff add customers"    on public.customers for insert with check (is_staff(restaurant_id));
create policy "staff edit customers"   on public.customers for update using (is_staff(restaurant_id));
create policy "managers delete customers" on public.customers for delete
  using (is_staff(restaurant_id, array['owner','manager']::staff_role[]));

alter table public.orders
  add column if not exists customer_id uuid references public.customers(id) on delete set null,
  add column if not exists customer_gstin text;
create index if not exists orders_customer_idx on public.orders (customer_id);

-- ---------- GST per line ----------
create or replace function public.recalc_order(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  o        orders%rowtype;
  v_sub    numeric;
  v_taxsum numeric;
  v_base   numeric;
  v_tax    numeric;
begin
  select * into o from orders where id = p_order_id;
  select coalesce(sum(line_total), 0), coalesce(sum(line_total * tax_rate), 0)
    into v_sub, v_taxsum
    from order_items where order_id = p_order_id;
  v_base := greatest(v_sub - o.discount, 0);
  -- A bill discount lowers every line in proportion, so GST is taken on the discounted value.
  v_tax := case when v_sub > 0 then round(v_taxsum / 100 * (v_base / v_sub), 2) else 0 end;
  update orders
     set subtotal = round(v_sub, 2),
         tax      = v_tax,
         total    = round(v_base + v_tax + o.delivery_fee, 2)
   where id = p_order_id;
end;
$$;
revoke execute on function public.recalc_order(uuid) from public, anon, authenticated;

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
  v_qty     numeric;
  v_rate    numeric;
  v_cust    uuid;
  v_phone   text;
  v_bill    integer;
  v_delta   jsonb;
  v_kot_id  uuid;
  v_label   text;
  v_cancel  jsonb;
  v_cancel_id uuid;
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

  select gst_rate into v_rate from restaurant_settings where restaurant_id = p_restaurant;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := round(coalesce((v_item ->> 'qty')::numeric, 0), 3);
    continue when v_qty <= 0;
    select * into v_menu from menu_items
     where id = (v_item ->> 'menu_item_id')::uuid and restaurant_id = p_restaurant;
    if not found then raise exception 'An item was not found. Refresh and try again.'; end if;
    if not v_menu.allow_decimal and v_qty <> trunc(v_qty) then
      raise exception '% is sold in whole %s only', v_menu.name, v_menu.unit;
    end if;
    insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note, unit, hsn, tax_rate)
    values (v_order.id, p_restaurant, v_menu.id, v_menu.name, v_menu.price, v_qty,
            coalesce(trim(v_item ->> 'note'), ''), v_menu.unit, v_menu.hsn, coalesce(v_menu.tax_rate, v_rate, 0));
  end loop;

  -- Remember the customer by phone number (all business types).
  v_phone := nullif(regexp_replace(coalesce(p_customer ->> 'phone', ''), '[^0-9+]', '', 'g'), '');
  if v_phone is not null then
    insert into customers (restaurant_id, phone, name, gstin, address)
    values (p_restaurant, v_phone, nullif(trim(p_customer ->> 'name'), ''),
            nullif(upper(trim(p_customer ->> 'gstin')), ''), nullif(trim(p_customer ->> 'address'), ''))
    on conflict (restaurant_id, phone) do update set
      name    = coalesce(excluded.name, customers.name),
      gstin   = coalesce(excluded.gstin, customers.gstin),
      address = coalesce(excluded.address, customers.address)
    returning id into v_cust;
  end if;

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
    customer_id      = v_cust,
    customer_gstin   = nullif(upper(trim(p_customer ->> 'gstin')), ''),
    order_note       = nullif(trim(coalesce(p_note, '')), ''),
    delivery_fee     = coalesce(v_fee, 0),
    updated_at       = now()
  where id = v_order.id;

  perform recalc_order(v_order.id);

  if p_send_kot then
    -- Compare what the bill has now with what the kitchen has been told so far
    -- (add tickets minus cancel tickets). More → an "add" KOT. Less → a "cancel" KOT.
    with cur as (
      select menu_item_id, name, note, max(unit) as unit, sum(qty) as q
        from order_items where order_id = v_order.id
       group by menu_item_id, name, note
    ), sent as (
      select (e.v ->> 'menu_item_id')::uuid as menu_item_id,
             coalesce(e.v ->> 'note', '') as note,
             max(e.v ->> 'name') as name,
             max(e.v ->> 'unit') as unit,
             sum(case when k.kind = 'cancel' then -1 else 1 end * (e.v ->> 'qty')::numeric) as q
        from kot_tickets k
        cross join lateral jsonb_array_elements(k.items) as e(v)
       where k.order_id = v_order.id and k.status <> 'cancelled'
       group by 1, 2
    ), diff as (
      select coalesce(c.menu_item_id, s.menu_item_id) as menu_item_id,
             coalesce(c.name, s.name) as name,
             coalesce(c.note, s.note) as note,
             coalesce(c.unit, s.unit) as unit,
             coalesce(c.q, 0) - coalesce(s.q, 0) as d
        from cur c
        full join sent s on s.menu_item_id = c.menu_item_id and s.note = c.note
    )
    select coalesce(jsonb_agg(jsonb_build_object('menu_item_id', menu_item_id, 'name', name, 'note', note, 'qty', d, 'unit', unit))
                    filter (where d > 0), '[]'::jsonb),
           coalesce(jsonb_agg(jsonb_build_object('menu_item_id', menu_item_id, 'name', name, 'note', note, 'qty', -d, 'unit', unit))
                    filter (where d < 0), '[]'::jsonb)
      into v_delta, v_cancel
      from diff;

    select coalesce((select 'Table ' || code from dining_tables where id = p_table_id and p_order_type = 'dine_in'),
                    'Token ' || v_order.token_no)
      into v_label;

    if jsonb_array_length(v_cancel) > 0 then
      insert into kot_tickets (restaurant_id, order_id, label, items, kind)
      values (p_restaurant, v_order.id, v_label, v_cancel, 'cancel')
      returning id into v_cancel_id;
    end if;
    if jsonb_array_length(v_delta) > 0 then
      insert into kot_tickets (restaurant_id, order_id, label, items, kind)
      values (p_restaurant, v_order.id, v_label, v_delta, 'add')
      returning id into v_kot_id;
    end if;
  end if;

  return jsonb_build_object(
    'order_id', v_order.id,
    'bill_no',  v_order.bill_no,
    'token_no', v_order.token_no,
    'kot_id',   v_kot_id,
    'cancel_kot_id', v_cancel_id
  );
end;
$$;

create or replace function public.cancel_order(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_order orders%rowtype;
  v_items jsonb;
  v_label text;
begin
  select * into v_order from orders where id = p_order_id for update;
  if not found or not is_staff(v_order.restaurant_id, array['owner','manager']::staff_role[]) then
    raise exception 'Only an owner or manager can cancel a bill';
  end if;
  if v_order.status = 'settled' then raise exception 'A settled bill cannot be cancelled'; end if;

  -- Everything the kitchen was told and has not served yet
  select coalesce(jsonb_agg(jsonb_build_object('menu_item_id', menu_item_id, 'name', name, 'note', note, 'qty', q)), '[]'::jsonb)
    into v_items
    from (
      select (e.v ->> 'menu_item_id')::uuid as menu_item_id, coalesce(e.v ->> 'note', '') as note,
             max(e.v ->> 'name') as name,
             sum(case when k.kind = 'cancel' then -1 else 1 end * (e.v ->> 'qty')::numeric) as q
        from kot_tickets k cross join lateral jsonb_array_elements(k.items) as e(v)
       where k.order_id = p_order_id and k.status not in ('cancelled', 'served')
       group by 1, 2
    ) t
   where q > 0;

  update orders set status = 'cancelled', updated_at = now() where id = p_order_id;
  update kot_tickets set status = 'cancelled', updated_at = now()
   where order_id = p_order_id and status not in ('served', 'cancelled');

  if jsonb_array_length(v_items) > 0 then
    select coalesce((select 'Table ' || code from dining_tables where id = v_order.table_id and v_order.order_type = 'dine_in'),
                    'Token ' || v_order.token_no)
      into v_label;
    insert into kot_tickets (restaurant_id, order_id, label, items, kind)
    values (v_order.restaurant_id, p_order_id, v_label || ' · BILL CANCELLED', v_items, 'cancel');
  end if;
end;
$$;

-- ---------- Customers list with visits and spend ----------
create or replace function public.customer_list(p_restaurant uuid, p_search text default '')
returns table (id uuid, phone text, name text, gstin text, address text, notes text,
               visits bigint, spent numeric, last_visit timestamptz)
language sql stable security definer set search_path = public
as $$
  select c.id, c.phone, c.name, c.gstin, c.address, c.notes,
         count(o.id) filter (where o.status = 'settled'),
         coalesce(sum(o.total) filter (where o.status = 'settled'), 0),
         max(o.settled_at)
    from customers c
    left join orders o on o.customer_id = c.id
   where c.restaurant_id = p_restaurant
     and is_staff(p_restaurant)
     and (coalesce(p_search, '') = ''
          or c.phone ilike '%' || p_search || '%'
          or c.name ilike '%' || p_search || '%')
   group by c.id
   order by max(o.settled_at) desc nulls last, c.created_at desc
   limit 200;
$$;

-- ---------- Samples for each business type ----------
create or replace function public.seed_sample_retail(p_restaurant uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare c1 uuid; c2 uuid; c3 uuid; c4 uuid; c5 uuid;
begin
  if not is_staff(p_restaurant, array['owner','manager']::staff_role[]) then raise exception 'Not allowed'; end if;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Cement', 1) returning id into c1;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Steel', 2) returning id into c2;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Sand & Aggregates', 3) returning id into c3;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Tiles', 4) returning id into c4;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Plumbing', 5) returning id into c5;
  insert into menu_items (restaurant_id, category_id, name, description, price, is_veg, unit, allow_decimal, tax_rate, hsn, sort) values
    (p_restaurant, c1, 'Cement OPC 53 Grade', '50 kg bag',              380, true, 'bag',  false, 18, '2523', 1),
    (p_restaurant, c1, 'Cement PPC',          '50 kg bag',              360, true, 'bag',  false, 18, '2523', 2),
    (p_restaurant, c2, 'TMT Bar 8 mm',        'Fe 500D',                 66, true, 'kg',   true,  18, '7214', 1),
    (p_restaurant, c2, 'TMT Bar 12 mm',       'Fe 500D',                 64, true, 'kg',   true,  18, '7214', 2),
    (p_restaurant, c2, 'Binding Wire',        '',                        85, true, 'kg',   true,  18, '7217', 3),
    (p_restaurant, c3, 'M-Sand',              'Manufactured sand',       55, true, 'cft',  true,  5,  '2517', 1),
    (p_restaurant, c3, 'Metal 20 mm',         'Crushed stone',           48, true, 'cft',  true,  5,  '2517', 2),
    (p_restaurant, c4, 'Vitrified Tile 2x2',  'Per square foot',         52, true, 'sqft', true,  18, '6907', 1),
    (p_restaurant, c5, 'PVC Pipe 1 inch',     '3 metre length',         210, true, 'nos',  false, 18, '3917', 1),
    (p_restaurant, c5, 'Elbow 1 inch',        '',                        18, true, 'nos',  false, 18, '3917', 2);
end;
$$;

create or replace function public.seed_sample_salon(p_restaurant uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare c1 uuid; c2 uuid; c3 uuid; c4 uuid;
begin
  if not is_staff(p_restaurant, array['owner','manager']::staff_role[]) then raise exception 'Not allowed'; end if;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Hair', 1) returning id into c1;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Beard', 2) returning id into c2;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Skin', 3) returning id into c3;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Products', 4) returning id into c4;
  insert into menu_items (restaurant_id, category_id, name, description, price, is_veg, unit, allow_decimal, tax_rate, hsn, sort) values
    (p_restaurant, c1, 'Haircut (Men)',     '30 min', 150, true, 'service', false, 18, '9997', 1),
    (p_restaurant, c1, 'Haircut (Women)',   '45 min', 400, true, 'service', false, 18, '9997', 2),
    (p_restaurant, c1, 'Hair Colour',       '90 min', 1200, true, 'service', false, 18, '9997', 3),
    (p_restaurant, c1, 'Head Massage',      '20 min', 200, true, 'service', false, 18, '9997', 4),
    (p_restaurant, c2, 'Beard Trim',        '15 min', 80,  true, 'service', false, 18, '9997', 1),
    (p_restaurant, c2, 'Clean Shave',       '20 min', 100, true, 'service', false, 18, '9997', 2),
    (p_restaurant, c3, 'Facial',            '60 min', 800, true, 'service', false, 18, '9997', 1),
    (p_restaurant, c3, 'De-tan',            '30 min', 500, true, 'service', false, 18, '9997', 2),
    (p_restaurant, c4, 'Shampoo 200 ml',    '',       250, true, 'nos',     false, 18, '3305', 1),
    (p_restaurant, c4, 'Hair Wax',          '',       300, true, 'nos',     false, 18, '3305', 2);
end;
$$;

drop function if exists public.create_restaurant(text, boolean);
create or replace function public.create_restaurant(p_name text, p_with_sample boolean default true, p_business_type text default 'restaurant')
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
  v_modules jsonb;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Business name is required'; end if;
  if p_business_type not in ('restaurant', 'retail', 'salon') then raise exception 'Unknown business type'; end if;

  v_modules := case p_business_type
    when 'restaurant' then '{"dine_in": true,  "tables": true,  "kot": true,  "kitchen": true,  "delivery": true}'
    when 'retail'     then '{"dine_in": false, "tables": false, "kot": false, "kitchen": false, "delivery": true}'
    else                   '{"dine_in": false, "tables": false, "kot": false, "kitchen": false, "delivery": false}'
  end::jsonb;

  insert into restaurants (name, business_type) values (trim(p_name), p_business_type) returning id into v_id;
  insert into restaurant_settings (restaurant_id, modules, gst_rate, delivery_fee)
  values (v_id, v_modules,
          case when p_business_type = 'restaurant' then 5 else 18 end,
          case when p_business_type = 'restaurant' then 40 else 0 end);
  insert into staff_members (restaurant_id, user_id, role) values (v_id, auth.uid(), 'owner');
  if p_with_sample then
    if p_business_type = 'restaurant' then perform seed_sample_menu(v_id);
    elsif p_business_type = 'retail' then perform seed_sample_retail(v_id);
    else perform seed_sample_salon(v_id);
    end if;
  end if;
  return v_id;
end;
$$;

revoke execute on function public.seed_sample_retail(uuid) from public, anon, authenticated;
revoke execute on function public.seed_sample_salon(uuid)  from public, anon, authenticated;
revoke execute on function public.create_restaurant(text, boolean, text) from public, anon;
grant  execute on function public.create_restaurant(text, boolean, text) to authenticated;
revoke execute on function public.customer_list(uuid, text) from public, anon;
grant  execute on function public.customer_list(uuid, text) to authenticated;
revoke execute on function public.save_order(uuid, uuid, public.order_type, uuid, jsonb, text, jsonb, public.order_status, boolean) from public, anon;
grant  execute on function public.save_order(uuid, uuid, public.order_type, uuid, jsonb, text, jsonb, public.order_status, boolean) to authenticated;
revoke execute on function public.cancel_order(uuid) from public, anon;
grant  execute on function public.cancel_order(uuid) to authenticated;
