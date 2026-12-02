-- =====================================================================
-- Quotations, delivery challans, sales returns, price levels
--  * items can have wholesale and contractor prices; customers have a price level
--  * save_order prices each line by the bill's price level (server side)
--  * quotations (Q-1, Q-2…) that turn into a bill
--  * delivery challans for a bill or a quotation (vehicle, driver, e-way bill no.)
--  * sales returns with a credit note (CN-…): stock goes back, money back to
--    khata, cash or UPI; cash refunds come out of the shift's expected cash
-- =====================================================================

alter table public.menu_items
  add column if not exists wholesale_price numeric(12,2) check (wholesale_price is null or wholesale_price >= 0),
  add column if not exists contractor_price numeric(12,2) check (contractor_price is null or contractor_price >= 0);
alter table public.customers
  add column if not exists price_level text not null default 'retail' check (price_level in ('retail', 'wholesale', 'contractor'));
alter table public.orders
  add column if not exists price_level text not null default 'retail';
alter table public.restaurants
  add column if not exists quote_seq integer not null default 0,
  add column if not exists challan_seq integer not null default 0,
  add column if not exists return_seq integer not null default 0;

-- ---------- Tables ----------
create table if not exists public.quotes (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  quote_no       integer not null,
  customer_id    uuid references public.customers(id) on delete set null,
  customer_name  text,
  customer_phone text,
  customer_gstin text,
  site_address   text,
  price_level    text not null default 'retail',
  valid_until    date,
  status         text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'billed', 'cancelled')),
  subtotal       numeric(12,2) not null default 0,
  tax            numeric(12,2) not null default 0,
  total          numeric(12,2) not null default 0,
  note           text,
  order_id       uuid references public.orders(id) on delete set null,
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (restaurant_id, quote_no)
);
create table if not exists public.quote_items (
  id            uuid primary key default gen_random_uuid(),
  quote_id      uuid not null references public.quotes(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  menu_item_id  uuid references public.menu_items(id) on delete set null,
  name          text not null,
  unit          text not null default 'nos',
  hsn           text,
  qty           numeric(14,3) not null check (qty > 0),
  unit_price    numeric(12,2) not null,
  tax_rate      numeric(5,2) not null default 0,
  line_total    numeric(12,2) generated always as (round(unit_price * qty, 2)) stored
);
create table if not exists public.challans (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  challan_no     integer not null,
  order_id       uuid references public.orders(id) on delete set null,
  quote_id       uuid references public.quotes(id) on delete set null,
  customer_name  text,
  customer_phone text,
  site_address   text,
  vehicle_no     text,
  driver_name    text,
  driver_phone   text,
  eway_bill_no   text,
  items          jsonb not null default '[]',
  status         text not null default 'dispatched' check (status in ('dispatched', 'delivered', 'cancelled')),
  delivered_at   timestamptz,
  note           text,
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  unique (restaurant_id, challan_no)
);
create table if not exists public.sales_returns (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  return_no     integer not null,
  order_id      uuid not null references public.orders(id) on delete cascade,
  customer_id   uuid references public.customers(id) on delete set null,
  reason        text,
  refund_method text not null check (refund_method in ('khata', 'cash', 'upi', 'exchange')),
  subtotal      numeric(12,2) not null default 0,
  tax           numeric(12,2) not null default 0,
  total         numeric(12,2) not null default 0,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  unique (restaurant_id, return_no)
);
create table if not exists public.return_items (
  id            uuid primary key default gen_random_uuid(),
  return_id     uuid not null references public.sales_returns(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  order_item_id uuid references public.order_items(id) on delete set null,
  menu_item_id  uuid references public.menu_items(id) on delete set null,
  name          text not null,
  unit          text not null default 'nos',
  hsn           text,
  qty           numeric(14,3) not null check (qty > 0),
  unit_price    numeric(12,2) not null,
  tax_rate      numeric(5,2) not null default 0,
  amount        numeric(12,2) not null,
  tax           numeric(12,2) not null
);
create index if not exists quotes_restaurant_idx on public.quotes (restaurant_id, created_at desc);
create index if not exists challans_restaurant_idx on public.challans (restaurant_id, created_at desc);
create index if not exists returns_restaurant_idx on public.sales_returns (restaurant_id, created_at desc);
create index if not exists return_items_order_item_idx on public.return_items (order_item_id);

alter table public.quotes enable row level security;
alter table public.quote_items enable row level security;
alter table public.challans enable row level security;
alter table public.sales_returns enable row level security;
alter table public.return_items enable row level security;
drop policy if exists "staff read quotes" on public.quotes;
create policy "staff read quotes" on public.quotes for select using (is_staff(restaurant_id));
drop policy if exists "staff read quote items" on public.quote_items;
create policy "staff read quote items" on public.quote_items for select using (is_staff(restaurant_id));
drop policy if exists "staff read challans" on public.challans;
create policy "staff read challans" on public.challans for select using (is_staff(restaurant_id));
drop policy if exists "staff read returns" on public.sales_returns;
create policy "staff read returns" on public.sales_returns for select using (is_staff(restaurant_id));
drop policy if exists "staff read return items" on public.return_items;
create policy "staff read return items" on public.return_items for select using (is_staff(restaurant_id));

-- Shops get quotations/challans and returns on by default.
update public.restaurant_settings s
   set modules = s.modules || jsonb_build_object('quotes', r.business_type = 'retail', 'returns', r.business_type = 'retail')
  from public.restaurants r
 where r.id = s.restaurant_id and not (s.modules ? 'quotes');
update public.restaurants set allowed_modules = allowed_modules || '{"quotes": true, "returns": true}'::jsonb
 where not (allowed_modules ? 'quotes');
alter table public.restaurants alter column allowed_modules
  set default '{"dine_in": true, "tables": true, "kot": true, "kitchen": true, "delivery": true, "customers": true, "reports": true, "stock": true, "khata": true, "quotes": true, "returns": true}'::jsonb;

-- Price for one item at a price level (falls back to the normal price).
create or replace function public.price_at_level(p_item menu_items, p_level text)
returns numeric
language sql immutable
as $$
  select case p_level
    when 'wholesale'  then coalesce(p_item.wholesale_price, p_item.price)
    when 'contractor' then coalesce(p_item.contractor_price, p_item.price)
    else p_item.price end;
$$;

-- ---------- Bills are priced by price level ----------
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.save_order(uuid, uuid, public.order_type, uuid, jsonb, text, jsonb, public.order_status, boolean)'::regprocedure);
  if position('v_level' in d) = 0 then
    d := replace(d, E'  v_cancel_id uuid;\nbegin', E'  v_cancel_id uuid;\n  v_level   text;\nbegin');
    d := replace(d,
      E'  select gst_rate into v_rate from restaurant_settings where restaurant_id = p_restaurant;\n',
      E'  select gst_rate into v_rate from restaurant_settings where restaurant_id = p_restaurant;\n'
      || E'  v_level := coalesce(nullif(p_customer ->> ''price_level'', ''''), ''retail'');\n'
      || E'  if v_level not in (''retail'', ''wholesale'', ''contractor'') then v_level := ''retail''; end if;\n');
    d := replace(d,
      E'    values (v_order.id, p_restaurant, v_menu.id, v_menu.name, v_menu.price, v_qty,',
      E'    values (v_order.id, p_restaurant, v_menu.id, v_menu.name, price_at_level(v_menu, v_level), v_qty,');
    d := replace(d,
      E'    customer_gstin   = nullif(upper(trim(p_customer ->> ''gstin'')), ''''),\n',
      E'    customer_gstin   = nullif(upper(trim(p_customer ->> ''gstin'')), ''''),\n    price_level      = v_level,\n');
    if position('price_at_level(v_menu, v_level)' in d) = 0 or position('price_level      = v_level' in d) = 0
       or position('v_level   text' in d) = 0 or position('p_customer ->> ''price_level''' in d) = 0 then
      raise exception 'Could not patch save_order';
    end if;
    execute d;
  end if;
end
$do$;

-- ---------- Quotations ----------
-- p_items: [{"menu_item_id": uuid, "qty": 10}]; prices come from the items at p_customer.price_level.
create or replace function public.save_quote(
  p_restaurant uuid, p_quote uuid, p_customer jsonb, p_items jsonb, p_note text, p_valid_days integer, p_site text
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid; v_no integer; v_it jsonb; v_menu menu_items%rowtype; v_qty numeric; v_rate numeric;
  v_level text; v_phone text; v_cust uuid; v_sub numeric := 0; v_tax numeric := 0; v_line numeric; v_tr numeric;
begin
  if not can(p_restaurant, 'billing') then raise exception 'You do not have permission to make quotations'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item'; end if;
  select gst_rate into v_rate from restaurant_settings where restaurant_id = p_restaurant;
  v_level := coalesce(nullif(p_customer ->> 'price_level', ''), 'retail');
  if v_level not in ('retail', 'wholesale', 'contractor') then v_level := 'retail'; end if;

  v_phone := nullif(regexp_replace(coalesce(p_customer ->> 'phone', ''), '[^0-9+]', '', 'g'), '');
  if v_phone is not null then
    insert into customers (restaurant_id, phone, name, gstin, address)
    values (p_restaurant, v_phone, nullif(trim(p_customer ->> 'name'), ''),
            nullif(upper(trim(p_customer ->> 'gstin')), ''), nullif(trim(p_customer ->> 'address'), ''))
    on conflict (restaurant_id, phone) do update set
      name = coalesce(excluded.name, customers.name), gstin = coalesce(excluded.gstin, customers.gstin),
      address = coalesce(excluded.address, customers.address)
    returning id into v_cust;
  end if;

  if p_quote is null then
    update restaurants set quote_seq = quote_seq + 1 where id = p_restaurant returning quote_seq into v_no;
    insert into quotes (restaurant_id, quote_no) values (p_restaurant, v_no) returning id into v_id;
  else
    select id, quote_no into v_id, v_no from quotes where id = p_quote and restaurant_id = p_restaurant for update;
    if v_id is null then raise exception 'Quotation not found'; end if;
    if exists (select 1 from quotes where id = v_id and status in ('billed', 'cancelled')) then
      raise exception 'This quotation is closed';
    end if;
    delete from quote_items where quote_id = v_id;
  end if;

  for v_it in select value from jsonb_array_elements(p_items) loop
    v_qty := round(coalesce((v_it ->> 'qty')::numeric, 0), 3);
    continue when v_qty <= 0;
    select * into v_menu from menu_items where id = (v_it ->> 'menu_item_id')::uuid and restaurant_id = p_restaurant;
    if not found then raise exception 'An item was not found. Refresh and try again.'; end if;
    if not v_menu.allow_decimal and v_qty <> trunc(v_qty) then raise exception '% is sold in whole %s only', v_menu.name, v_menu.unit; end if;
    v_tr := coalesce(v_menu.tax_rate, v_rate, 0);
    insert into quote_items (quote_id, restaurant_id, menu_item_id, name, unit, hsn, qty, unit_price, tax_rate)
    values (v_id, p_restaurant, v_menu.id, v_menu.name, v_menu.unit, v_menu.hsn, v_qty, price_at_level(v_menu, v_level), v_tr)
    returning line_total into v_line;
    v_sub := v_sub + v_line;
    v_tax := v_tax + v_line * v_tr / 100;
  end loop;
  if v_sub = 0 and not exists (select 1 from quote_items where quote_id = v_id) then raise exception 'Add at least one item'; end if;

  update quotes set
    customer_id = v_cust,
    customer_name = nullif(trim(p_customer ->> 'name'), ''),
    customer_phone = nullif(trim(p_customer ->> 'phone'), ''),
    customer_gstin = nullif(upper(trim(p_customer ->> 'gstin')), ''),
    site_address = nullif(trim(coalesce(p_site, '')), ''),
    price_level = v_level,
    valid_until = current_date + greatest(coalesce(p_valid_days, 15), 0),
    subtotal = round(v_sub, 2), tax = round(v_tax, 2), total = round(v_sub + round(v_tax, 2), 2),
    note = nullif(trim(coalesce(p_note, '')), ''),
    updated_at = now()
  where id = v_id;
  return jsonb_build_object('quote_id', v_id, 'quote_no', v_no);
end;
$$;

create or replace function public.set_quote_status(p_quote uuid, p_status text, p_order uuid default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare q quotes%rowtype;
begin
  select * into q from quotes where id = p_quote for update;
  if not found or not can(q.restaurant_id, 'billing') then raise exception 'Quotation not found'; end if;
  if p_status not in ('draft', 'sent', 'accepted', 'billed', 'cancelled') then raise exception 'Unknown status'; end if;
  if q.status = 'billed' and p_status <> 'billed' then raise exception 'This quotation is already billed'; end if;
  if p_status = 'billed' then
    if p_order is null or not exists (select 1 from orders where id = p_order and restaurant_id = q.restaurant_id) then
      raise exception 'Bill not found';
    end if;
  end if;
  update quotes set status = p_status, order_id = coalesce(p_order, order_id), updated_at = now() where id = p_quote;
end;
$$;

-- ---------- Delivery challans ----------
-- p_info: {"site_address","vehicle_no","driver_name","driver_phone","eway_bill_no","note"}
create or replace function public.create_challan(p_restaurant uuid, p_order uuid, p_quote uuid, p_info jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_no integer; v_id uuid; v_items jsonb; v_name text; v_phone text; v_site text;
begin
  if not can(p_restaurant, 'billing') then raise exception 'You do not have permission to make challans'; end if;
  if (p_order is null) = (p_quote is null) then raise exception 'Choose a bill or a quotation'; end if;
  if p_order is not null then
    select customer_name, customer_phone, delivery_address into v_name, v_phone, v_site
      from orders where id = p_order and restaurant_id = p_restaurant and status <> 'cancelled';
    if not found then raise exception 'Bill not found'; end if;
    select coalesce(jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'unit', unit) order by name), '[]') into v_items
      from (select name, unit, sum(qty) as qty from order_items where order_id = p_order group by name, unit) x;
  else
    select customer_name, customer_phone, site_address into v_name, v_phone, v_site
      from quotes where id = p_quote and restaurant_id = p_restaurant;
    if not found then raise exception 'Quotation not found'; end if;
    select coalesce(jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'unit', unit) order by name), '[]') into v_items
      from quote_items where quote_id = p_quote;
  end if;
  update restaurants set challan_seq = challan_seq + 1 where id = p_restaurant returning challan_seq into v_no;
  insert into challans (restaurant_id, challan_no, order_id, quote_id, customer_name, customer_phone, site_address,
                        vehicle_no, driver_name, driver_phone, eway_bill_no, items, note)
  values (p_restaurant, v_no, p_order, p_quote, v_name, v_phone,
          coalesce(nullif(trim(p_info ->> 'site_address'), ''), v_site),
          nullif(upper(trim(p_info ->> 'vehicle_no')), ''), nullif(trim(p_info ->> 'driver_name'), ''),
          nullif(trim(p_info ->> 'driver_phone'), ''), nullif(trim(p_info ->> 'eway_bill_no'), ''),
          v_items, nullif(trim(p_info ->> 'note'), ''))
  returning id into v_id;
  return jsonb_build_object('challan_id', v_id, 'challan_no', v_no);
end;
$$;

create or replace function public.set_challan_status(p_challan uuid, p_status text)
returns void
language plpgsql security definer set search_path = public
as $$
declare c challans%rowtype;
begin
  select * into c from challans where id = p_challan;
  if not found or not can(c.restaurant_id, 'billing') then raise exception 'Challan not found'; end if;
  if p_status not in ('dispatched', 'delivered', 'cancelled') then raise exception 'Unknown status'; end if;
  update challans set status = p_status, delivered_at = case when p_status = 'delivered' then now() else null end where id = p_challan;
end;
$$;

-- ---------- Sales returns / credit notes ----------
-- p_items: [{"order_item_id": uuid, "qty": 2}]; p_refund: khata | cash | upi | exchange
create or replace function public.create_return(p_order uuid, p_items jsonb, p_reason text, p_refund text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  o orders%rowtype; v_id uuid; v_no integer; v_it jsonb; oi order_items%rowtype; v_qty numeric; v_done numeric;
  v_scale numeric; v_amt numeric; v_tax numeric; v_sub numeric := 0; v_taxsum numeric := 0; v_total numeric;
begin
  select * into o from orders where id = p_order for update;
  if not found or not can(o.restaurant_id, 'cancel_bill') then raise exception 'You do not have permission to take returns'; end if;
  if o.status <> 'settled' then raise exception 'Only a paid bill can have a return. Cancel an unpaid bill instead.'; end if;
  if p_refund not in ('khata', 'cash', 'upi', 'exchange') then raise exception 'Choose how to give the money back'; end if;
  if p_refund = 'khata' and o.customer_id is null then raise exception 'This bill has no customer, so the return cannot go to khata'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Choose what is coming back'; end if;

  update restaurants set return_seq = return_seq + 1 where id = o.restaurant_id returning return_seq into v_no;
  insert into sales_returns (restaurant_id, return_no, order_id, customer_id, reason, refund_method)
  values (o.restaurant_id, v_no, o.id, o.customer_id, nullif(trim(coalesce(p_reason, '')), ''), p_refund)
  returning id into v_id;

  -- The bill discount was spread over every line, so the refund is too.
  v_scale := case when o.subtotal > 0 then greatest(o.subtotal - o.discount, 0) / o.subtotal else 1 end;

  for v_it in select value from jsonb_array_elements(p_items) loop
    v_qty := round(coalesce((v_it ->> 'qty')::numeric, 0), 3);
    continue when v_qty <= 0;
    select * into oi from order_items where id = (v_it ->> 'order_item_id')::uuid and order_id = o.id;
    if not found then raise exception 'That item is not on this bill'; end if;
    select coalesce(sum(qty), 0) into v_done from return_items where order_item_id = oi.id;
    if v_qty > oi.qty - v_done + 0.0005 then
      raise exception 'Only % % of % can still be returned', oi.qty - v_done, oi.unit, oi.name;
    end if;
    v_amt := round(oi.unit_price * v_qty * v_scale, 2);
    v_tax := round(v_amt * oi.tax_rate / 100, 2);
    insert into return_items (return_id, restaurant_id, order_item_id, menu_item_id, name, unit, hsn, qty, unit_price, tax_rate, amount, tax)
    values (v_id, o.restaurant_id, oi.id, oi.menu_item_id, oi.name, oi.unit, oi.hsn, v_qty, oi.unit_price, oi.tax_rate, v_amt, v_tax);
    v_sub := v_sub + v_amt;
    v_taxsum := v_taxsum + v_tax;

    -- Back into stock
    if exists (select 1 from menu_items where id = oi.menu_item_id and track_stock) then
      update menu_items set stock_qty = stock_qty + v_qty where id = oi.menu_item_id;
      insert into stock_moves (restaurant_id, item_id, qty_change, kind, ref_id, note)
      values (o.restaurant_id, oi.menu_item_id, v_qty, 'return', v_id, 'CN-' || v_no);
    end if;
  end loop;
  if v_sub = 0 then raise exception 'Choose what is coming back'; end if;

  v_total := v_sub + v_taxsum;
  update sales_returns set subtotal = v_sub, tax = v_taxsum, total = v_total where id = v_id;
  if p_refund = 'khata' then
    insert into customer_payments (restaurant_id, customer_id, amount, method, note)
    values (o.restaurant_id, o.customer_id, v_total, 'return', 'Credit note CN-' || v_no);
  end if;
  return jsonb_build_object('return_id', v_id, 'return_no', v_no, 'total', v_total);
end;
$$;

-- ---------- Cash refunds leave the drawer; reports show returns ----------
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.shift_summary(uuid)'::regprocedure);
  if position('v_refund' in d) = 0 then
    d := replace(d, E'  v_khata  numeric;\nbegin', E'  v_khata  numeric;\n  v_refund numeric;\nbegin');
    d := replace(d,
      E'  select coalesce(sum(amount) filter (where kind = ''in''), 0)',
      E'  select coalesce(sum(total), 0) into v_refund\n    from sales_returns\n   where restaurant_id = s.restaurant_id and refund_method = ''cash'' and created_at >= s.opened_at and created_at < v_end;\n\n'
      || E'  select coalesce(sum(amount) filter (where kind = ''in''), 0)');
    d := replace(d, E'''khata_cash'', v_khata,', E'''khata_cash'', v_khata,\n    ''cash_refunds'', v_refund,');
    d := replace(d, 'v_cash + v_khata + v_in - v_out', 'v_cash + v_khata - v_refund + v_in - v_out');
    if position('v_khata - v_refund' in d) = 0 or position('into v_refund' in d) = 0 or position('''cash_refunds''' in d) = 0
       or position('v_refund numeric' in d) = 0 then
      raise exception 'Could not patch shift_summary';
    end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.day_report(uuid, date)'::regprocedure);
  if position('sales_returns' in d) = 0 then
    d := replace(d, E'    ''shifts'', v_shifts\n  );',
      E'    ''shifts'', v_shifts,\n    ''returns'', (select jsonb_build_object(''count'', count(*), ''total'', coalesce(sum(total), 0), ''cash'', coalesce(sum(total) filter (where refund_method = ''cash''), 0))\n                  from sales_returns where restaurant_id = p_restaurant and created_at >= v_from and created_at < v_to)\n  );');
    if position('sales_returns' in d) = 0 then raise exception 'Could not patch day_report'; end if;
    execute d;
  end if;
end
$do$;

revoke execute on function public.save_quote(uuid, uuid, jsonb, jsonb, text, integer, text) from public, anon;
grant  execute on function public.save_quote(uuid, uuid, jsonb, jsonb, text, integer, text) to authenticated;
revoke execute on function public.set_quote_status(uuid, text, uuid) from public, anon;
grant  execute on function public.set_quote_status(uuid, text, uuid) to authenticated;
revoke execute on function public.create_challan(uuid, uuid, uuid, jsonb) from public, anon;
grant  execute on function public.create_challan(uuid, uuid, uuid, jsonb) to authenticated;
revoke execute on function public.set_challan_status(uuid, text) from public, anon;
grant  execute on function public.set_challan_status(uuid, text) to authenticated;
revoke execute on function public.create_return(uuid, jsonb, text, text) from public, anon;
grant  execute on function public.create_return(uuid, jsonb, text, text) to authenticated;
