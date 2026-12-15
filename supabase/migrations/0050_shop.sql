-- Shops of every kind: sizes and colours, barcodes made by the app, IMEI / serial numbers,
-- batches and expiry for shops, supplier purchases with due dates, purchase orders,
-- returns to suppliers, exchanges, and the numbers the shop screens show.

alter type public.payment_method add value if not exists 'exchange';

-- ---------- Products ----------
alter table public.menu_items add column if not exists parent_id uuid references public.menu_items(id) on delete cascade;
alter table public.menu_items add column if not exists has_variants boolean not null default false;
alter table public.menu_items add column if not exists var_size text;
alter table public.menu_items add column if not exists var_colour text;
alter table public.menu_items add column if not exists colour_hex text check (colour_hex is null or colour_hex ~ '^#[0-9A-Fa-f]{6}$');
alter table public.menu_items add column if not exists style_no text;
alter table public.menu_items add column if not exists brand text;
alter table public.menu_items add column if not exists mrp numeric(12,2) check (mrp is null or mrp >= 0);
alter table public.menu_items add column if not exists warranty_months integer check (warranty_months is null or warranty_months between 0 and 120);
alter table public.menu_items add column if not exists serial_tracked boolean not null default false;
alter table public.menu_items add column if not exists batch_tracked boolean not null default false;
alter table public.menu_items add column if not exists short_code text check (short_code is null or short_code ~ '^[0-9]{1,5}$');
alter table public.menu_items add column if not exists salt text;
alter table public.menu_items add column if not exists schedule text check (schedule is null or schedule in ('H', 'H1', 'X'));
create index if not exists menu_items_parent_idx on public.menu_items (parent_id) where parent_id is not null;

-- Barcodes: one per product (per size and colour), unique in the shop.
alter table public.restaurants add column if not exists barcode_seq bigint not null default 0;
drop index if exists public.menu_items_barcode_idx;
create unique index if not exists menu_items_barcode_uq on public.menu_items (restaurant_id, barcode) where barcode is not null;
create unique index if not exists menu_items_short_code_uq on public.menu_items (restaurant_id, short_code) where short_code is not null;

create or replace function public.ean13_check(p_12 text)
returns text language sql immutable set search_path = public as $$
  select ((10 - (sum(substr(p_12, i, 1)::int * case when i % 2 = 0 then 3 else 1 end) % 10)) % 10)::text
    from generate_series(1, 12) i;
$$;

-- Codes start with 200: a range kept for a shop's own use, so they never clash with company barcodes.
create or replace function public.next_barcode(p_restaurant uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_seq bigint; v_code text;
begin
  loop
    update restaurants set barcode_seq = barcode_seq + 1 where id = p_restaurant returning barcode_seq into v_seq;
    v_code := '200' || lpad(v_seq::text, 9, '0');
    v_code := v_code || ean13_check(v_code);
    exit when not exists (select 1 from menu_items where restaurant_id = p_restaurant and barcode = v_code);
  end loop;
  return v_code;
end;
$$;
revoke execute on function public.next_barcode(uuid) from public, anon, authenticated;

create or replace function public.c_item_barcode()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.barcode is not null then
    new.barcode := nullif(regexp_replace(new.barcode, '\s', '', 'g'), '');
  end if;
  if new.barcode is null and not new.has_variants
     and exists (select 1 from restaurants r where r.id = new.restaurant_id and r.business_type = 'retail') then
    new.barcode := next_barcode(new.restaurant_id);
  end if;
  if new.has_variants then new.barcode := null; end if;
  return new;
end;
$$;
drop trigger if exists c_item_barcode on public.menu_items;
create trigger c_item_barcode before insert or update of barcode, has_variants on public.menu_items
  for each row execute function public.c_item_barcode();

-- Give every product that a shop already has a barcode.
update public.menu_items m set barcode = public.next_barcode(m.restaurant_id)
  from public.restaurants r
 where r.id = m.restaurant_id and r.business_type = 'retail' and m.barcode is null and not m.has_variants;

-- Sizes and colours: each one is its own product row under the parent, with its own stock and barcode.
create or replace function public.save_variants(p_parent uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p menu_items; r jsonb; v_id uuid; v_name text; v_keep uuid[] := '{}'; v_open numeric; v_new integer := 0; v_off integer := 0;
begin
  select * into p from menu_items where id = p_parent for update;
  if not found or not can(p.restaurant_id, 'menu') then raise exception 'You do not have permission to change products'; end if;
  if p.parent_id is not null then raise exception 'Pick the main product, not one of its sizes'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'Add at least one size or colour'; end if;
  if jsonb_array_length(p_rows) > 200 then raise exception 'Up to 200 sizes and colours on one product'; end if;
  if exists (select 1 from order_items where menu_item_id = p.id) and not p.has_variants and p.stock_qty <> 0 then
    raise exception 'This product has stock of its own. Bring its stock to zero on the Stock page before adding sizes.';
  end if;

  update menu_items set has_variants = true, track_stock = false, barcode = null where id = p.id;

  for r in select value from jsonb_array_elements(p_rows) loop
    v_name := p.name
      || coalesce(' · ' || nullif(trim(r ->> 'size'), ''), '')
      || coalesce(' · ' || nullif(trim(r ->> 'colour'), ''), '');
    if nullif(trim(r ->> 'size'), '') is null and nullif(trim(r ->> 'colour'), '') is null then
      raise exception 'Each row needs a size or a colour';
    end if;
    v_id := nullif(r ->> 'id', '')::uuid;
    if v_id is not null and not exists (select 1 from menu_items where id = v_id and parent_id = p.id) then
      raise exception 'A size was not found. Refresh and try again.';
    end if;
    if v_id is null then
      select id into v_id from menu_items
       where parent_id = p.id and coalesce(var_size, '') = coalesce(nullif(trim(r ->> 'size'), ''), '')
         and coalesce(var_colour, '') = coalesce(nullif(trim(r ->> 'colour'), ''), '');
    end if;
    if v_id is null then
      insert into menu_items (restaurant_id, category_id, name, price, is_available, sort, tax_rate, hsn, unit, allow_decimal,
                              track_stock, cost_price, wholesale_price, contractor_price, tax_category, parent_id,
                              var_size, var_colour, colour_hex, style_no, brand, mrp, image_url, barcode, warranty_months)
      values (p.restaurant_id, p.category_id, v_name, coalesce(nullif(r ->> 'price', '')::numeric, p.price), p.is_available, p.sort,
              p.tax_rate, p.hsn, p.unit, p.allow_decimal, true, p.cost_price, p.wholesale_price, p.contractor_price, p.tax_category, p.id,
              nullif(trim(r ->> 'size'), ''), nullif(trim(r ->> 'colour'), ''), nullif(r ->> 'hex', ''), p.style_no, p.brand, p.mrp,
              p.image_url, nullif(trim(r ->> 'barcode'), ''), p.warranty_months)
      returning id into v_id;
      v_new := v_new + 1;
      v_open := coalesce(nullif(r ->> 'opening', '')::numeric, 0);
      if v_open > 0 then
        update menu_items set stock_qty = v_open where id = v_id;
        insert into stock_moves (restaurant_id, item_id, qty_change, kind, note) values (p.restaurant_id, v_id, v_open, 'opening', 'Opening stock');
      end if;
    else
      update menu_items set
        name = v_name, category_id = p.category_id, price = coalesce(nullif(r ->> 'price', '')::numeric, price),
        var_size = nullif(trim(r ->> 'size'), ''), var_colour = nullif(trim(r ->> 'colour'), ''),
        colour_hex = coalesce(nullif(r ->> 'hex', ''), colour_hex), tax_rate = p.tax_rate, hsn = p.hsn, unit = p.unit,
        cost_price = p.cost_price, mrp = p.mrp, style_no = p.style_no, brand = p.brand, tax_category = p.tax_category,
        wholesale_price = p.wholesale_price, contractor_price = p.contractor_price,
        barcode = coalesce(nullif(trim(r ->> 'barcode'), ''), barcode),
        is_available = case when p.is_available then coalesce((r ->> 'on')::boolean, true) else false end
      where id = v_id;
    end if;
    v_keep := v_keep || v_id;
  end loop;

  -- Rows taken out: removed if never sold or bought, else switched off (old bills keep them).
  with gone as (select id from menu_items where parent_id = p.id and not (id = any (v_keep)))
  delete from menu_items m using gone g
   where m.id = g.id and m.stock_qty = 0
     and not exists (select 1 from order_items where menu_item_id = m.id)
     and not exists (select 1 from purchase_items where item_id = m.id);
  update menu_items set is_available = false where parent_id = p.id and not (id = any (v_keep));
  get diagnostics v_off = row_count;
  return jsonb_build_object('added', v_new, 'switched_off', v_off);
end;
$$;
revoke execute on function public.save_variants(uuid, jsonb) from public, anon;
grant execute on function public.save_variants(uuid, jsonb) to authenticated;

-- ---------- IMEI and serial numbers ----------
create table if not exists public.item_serials (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  item_id       uuid not null references public.menu_items(id) on delete cascade,
  serial        text not null check (serial ~ '^[A-Za-z0-9/-]{4,40}$'),
  status        text not null default 'in_stock' check (status in ('in_stock', 'sold', 'returned_to_supplier')),
  purchase_id   uuid references public.purchases(id) on delete set null,
  order_item_id uuid references public.order_items(id) on delete set null,
  received_at   timestamptz not null default now(),
  sold_at       timestamptz,
  unique (restaurant_id, serial)
);
create index if not exists item_serials_item_idx on public.item_serials (item_id, status);
alter table public.item_serials enable row level security;
drop policy if exists "staff read serials" on public.item_serials;
create policy "staff read serials" on public.item_serials for select to authenticated using (is_staff(restaurant_id));

alter table public.order_items add column if not exists serial text;
alter table public.order_items add column if not exists batch_id uuid references public.med_batches(id) on delete set null;

-- ---------- Purchases ----------
alter table public.purchases add column if not exists due_date date;
alter table public.purchases add column if not exists discount numeric(12,2) not null default 0;
alter table public.purchase_items add column if not exists mrp numeric(12,2);
alter table public.purchase_items add column if not exists batch_no text;
alter table public.purchase_items add column if not exists expiry date;
alter table public.purchase_items add column if not exists free_qty numeric(14,3) not null default 0;
alter table public.purchase_items add column if not exists serials text[];
alter table public.purchase_items add column if not exists sell_price numeric(12,2);

create table if not exists public.purchase_orders (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  supplier_id   uuid not null references public.suppliers(id) on delete cascade,
  items         jsonb not null default '[]',
  status        text not null default 'sent' check (status in ('sent', 'received', 'cancelled')),
  purchase_id   uuid references public.purchases(id) on delete set null,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists purchase_orders_rid_idx on public.purchase_orders (restaurant_id, status);
alter table public.purchase_orders enable row level security;
drop policy if exists "staff read purchase orders" on public.purchase_orders;
create policy "staff read purchase orders" on public.purchase_orders for select to authenticated using (is_staff(restaurant_id));

create or replace function public.make_purchase_order(p_restaurant uuid, p_supplier uuid, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_clean jsonb;
begin
  if not can(p_restaurant, 'stock') then raise exception 'You do not have permission to order stock'; end if;
  if not exists (select 1 from suppliers where id = p_supplier and restaurant_id = p_restaurant) then raise exception 'Supplier not found'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('item_id', m.id, 'name', m.name, 'unit', m.unit, 'qty', greatest(coalesce((e ->> 'qty')::numeric, 0), 0))), '[]')
    into v_clean
    from jsonb_array_elements(coalesce(p_items, '[]')) e join menu_items m on m.id = (e ->> 'item_id')::uuid and m.restaurant_id = p_restaurant;
  if jsonb_array_length(v_clean) = 0 then raise exception 'Add at least one item to the order'; end if;
  insert into purchase_orders (restaurant_id, supplier_id, items) values (p_restaurant, p_supplier, v_clean) returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.make_purchase_order(uuid, uuid, jsonb) from public, anon;
grant execute on function public.make_purchase_order(uuid, uuid, jsonb) to authenticated;

create or replace function public.cancel_purchase_order(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_rid uuid;
begin
  select restaurant_id into v_rid from purchase_orders where id = p_id;
  if v_rid is null or not can(v_rid, 'stock') then raise exception 'Not allowed'; end if;
  update purchase_orders set status = 'cancelled' where id = p_id and status = 'sent';
end;
$$;
revoke execute on function public.cancel_purchase_order(uuid) from public, anon;
grant execute on function public.cancel_purchase_order(uuid) to authenticated;

-- A supplier bill: stock goes up, batches and serial numbers are kept, prices can be updated,
-- and what is owed is noted with its due date.
create or replace function public.save_shop_purchase(
  p_restaurant uuid, p_supplier uuid, p_bill_no text, p_bill_date date, p_due_date date,
  p_items jsonb, p_discount numeric, p_paid numeric, p_method text, p_note text, p_order uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_it jsonb; v_item menu_items%rowtype; v_qty numeric; v_free numeric; v_cost numeric; v_rate numeric; v_lrate numeric;
  v_sub numeric := 0; v_taxable numeric := 0; v_tax numeric := 0; v_total numeric; v_paid numeric; v_disc numeric; v_ser text[]; v_s text;
  v_pieces numeric := 0; v_price numeric; v_mrp numeric; v_lines jsonb := '[]';
begin
  if not can(p_restaurant, 'stock') then raise exception 'You do not have permission to enter purchases'; end if;
  if p_supplier is not null and not exists (select 1 from suppliers where id = p_supplier and restaurant_id = p_restaurant) then
    raise exception 'Supplier not found';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item'; end if;
  if p_due_date is not null and p_due_date < coalesce(p_bill_date, current_date) then raise exception 'The due date is before the bill date'; end if;
  if p_bill_no is not null and p_supplier is not null and exists (
       select 1 from purchases where restaurant_id = p_restaurant and supplier_id = p_supplier and lower(bill_no) = lower(trim(p_bill_no))) then
    raise exception 'Bill % from this supplier is already entered', trim(p_bill_no);
  end if;
  select gst_rate into v_rate from restaurant_settings where restaurant_id = p_restaurant;

  insert into purchases (restaurant_id, supplier_id, bill_no, bill_date, due_date, note)
  values (p_restaurant, p_supplier, nullif(trim(coalesce(p_bill_no, '')), ''), coalesce(p_bill_date, current_date), p_due_date,
          nullif(trim(coalesce(p_note, '')), ''))
  returning id into v_id;

  for v_it in select value from jsonb_array_elements(p_items) loop
    v_qty := round(coalesce((v_it ->> 'qty')::numeric, 0), 3);
    v_free := round(greatest(coalesce((v_it ->> 'free_qty')::numeric, 0), 0), 3);
    v_cost := round(coalesce((v_it ->> 'unit_cost')::numeric, 0), 2);
    continue when v_qty <= 0 and v_free <= 0;
    if v_qty < 0 then raise exception 'Quantity cannot be negative'; end if;
    if v_cost < 0 then raise exception 'Cost cannot be negative'; end if;
    select * into v_item from menu_items where id = (v_it ->> 'item_id')::uuid and restaurant_id = p_restaurant for update;
    if not found then raise exception 'An item was not found. Refresh and try again.'; end if;
    if v_item.has_variants then raise exception '% has sizes or colours: enter how many of each', v_item.name; end if;
    if not v_item.allow_decimal and (v_qty <> trunc(v_qty) or v_free <> trunc(v_free)) then
      raise exception '% is counted in whole %s', v_item.name, v_item.unit;
    end if;

    -- Serial / IMEI numbers: one for every piece.
    v_ser := null;
    if v_item.serial_tracked then
      select array_agg(distinct upper(trim(x))) into v_ser
        from jsonb_array_elements_text(coalesce(v_it -> 'serials', '[]')) x where trim(x) <> '';
      if coalesce(array_length(v_ser, 1), 0) <> (v_qty + v_free)::int then
        raise exception '% needs % IMEI / serial numbers, one for each piece (% given)', v_item.name, (v_qty + v_free)::int, coalesce(array_length(v_ser, 1), 0);
      end if;
      foreach v_s in array v_ser loop
        if exists (select 1 from item_serials where restaurant_id = p_restaurant and serial = v_s) then
          raise exception 'IMEI / serial % is already in your stock list', v_s;
        end if;
        insert into item_serials (restaurant_id, item_id, serial, purchase_id) values (p_restaurant, v_item.id, v_s, v_id);
      end loop;
    end if;

    -- Batch and expiry.
    if nullif(trim(v_it ->> 'batch_no'), '') is not null or nullif(v_it ->> 'expiry', '') is not null then
      if nullif(trim(v_it ->> 'batch_no'), '') is null or nullif(v_it ->> 'expiry', '') is null then
        raise exception '% needs both a batch number and an expiry date', v_item.name;
      end if;
      insert into med_batches (restaurant_id, item_id, batch_no, expiry, qty, cost, mrp, purchase_id)
      values (p_restaurant, v_item.id, upper(trim(v_it ->> 'batch_no')), (v_it ->> 'expiry')::date, v_qty + v_free, v_cost,
              nullif(v_it ->> 'mrp', '')::numeric, v_id);
    elsif v_item.batch_tracked then
      raise exception '% needs a batch number and expiry date', v_item.name;
    end if;

    v_lrate := coalesce(v_item.tax_rate, v_rate, 0);
    v_price := nullif(v_it ->> 'sell_price', '')::numeric;
    v_mrp := nullif(v_it ->> 'mrp', '')::numeric;
    if v_price is not null and v_price < 0 then raise exception 'Selling price cannot be negative'; end if;
    insert into purchase_items (purchase_id, restaurant_id, item_id, name, unit, qty, unit_cost, tax_rate, mrp, batch_no, expiry, free_qty, serials, sell_price)
    values (v_id, p_restaurant, v_item.id, v_item.name, v_item.unit, greatest(v_qty, 0.001), v_cost, v_lrate, v_mrp,
            nullif(upper(trim(v_it ->> 'batch_no')), ''), nullif(v_it ->> 'expiry', '')::date, v_free, v_ser, v_price);
    update menu_items set stock_qty = stock_qty + v_qty + v_free, track_stock = true, cost_price = v_cost,
           price = coalesce(v_price, price), mrp = coalesce(v_mrp, mrp)
     where id = v_item.id;
    insert into stock_moves (restaurant_id, item_id, qty_change, kind, ref_id)
    values (p_restaurant, v_item.id, v_qty + v_free, 'purchase', v_id);
    v_sub := v_sub + round(v_qty * v_cost, 2);
    v_lines := v_lines || jsonb_build_object('amt', round(v_qty * v_cost, 2), 'rate', v_lrate);
    v_pieces := v_pieces + v_qty + v_free;
  end loop;
  if v_sub = 0 and v_pieces = 0 then raise exception 'Add at least one item with a quantity'; end if;

  v_disc := least(greatest(coalesce(p_discount, 0), 0), v_sub);
  -- Tax on each line after its share of the bill discount.
  select coalesce(sum(round((l ->> 'amt')::numeric * case when v_sub > 0 then (v_sub - v_disc) / v_sub else 0 end * (l ->> 'rate')::numeric / 100, 2)), 0)
    into v_tax from jsonb_array_elements(v_lines) l;
  v_total := v_sub - v_disc + v_tax;
  v_paid := least(greatest(coalesce(p_paid, 0), 0), v_total);
  if p_supplier is null and v_paid < v_total then raise exception 'Choose a supplier to keep a balance due'; end if;
  update purchases set subtotal = v_sub, discount = v_disc, tax = v_tax, total = v_total, paid = v_paid where id = v_id;
  if v_paid > 0 and p_supplier is not null then
    insert into supplier_payments (restaurant_id, supplier_id, purchase_id, amount, method)
    values (p_restaurant, p_supplier, v_id, v_paid, coalesce(nullif(p_method, ''), 'cash'));
  end if;
  if p_order is not null then
    update purchase_orders set status = 'received', purchase_id = v_id
     where id = p_order and restaurant_id = p_restaurant and status = 'sent';
  end if;
  return jsonb_build_object('purchase_id', v_id, 'total', v_total, 'paid', v_paid, 'pieces', v_pieces,
    'owed', (select balance from supplier_list(p_restaurant) s where s.id = p_supplier));
end;
$$;
revoke execute on function public.save_shop_purchase(uuid, uuid, text, date, date, jsonb, numeric, numeric, text, text, uuid) from public, anon;
grant execute on function public.save_shop_purchase(uuid, uuid, text, date, date, jsonb, numeric, numeric, text, text, uuid) to authenticated;

-- Goods sent back to a supplier: stock goes down and what you owe them goes down.
create or replace function public.return_to_supplier(p_supplier uuid, p_items jsonb, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_rid uuid; e jsonb; v_item menu_items%rowtype; v_qty numeric; v_cost numeric; v_total numeric := 0; v_s text;
begin
  select restaurant_id into v_rid from suppliers where id = p_supplier;
  if v_rid is null or not can(v_rid, 'stock') then raise exception 'You do not have permission to return stock'; end if;
  for e in select value from jsonb_array_elements(coalesce(p_items, '[]')) loop
    v_qty := round(coalesce((e ->> 'qty')::numeric, 0), 3);
    continue when v_qty <= 0;
    select * into v_item from menu_items where id = (e ->> 'item_id')::uuid and restaurant_id = v_rid for update;
    if not found then raise exception 'An item was not found'; end if;
    if v_qty > v_item.stock_qty then raise exception 'Only % % of % in stock', v_item.stock_qty, v_item.unit, v_item.name; end if;
    v_cost := round(coalesce(nullif(e ->> 'unit_cost', '')::numeric, v_item.cost_price, 0), 2);
    if v_item.serial_tracked then
      for v_s in select upper(trim(x)) from jsonb_array_elements_text(coalesce(e -> 'serials', '[]')) x loop
        update item_serials set status = 'returned_to_supplier' where restaurant_id = v_rid and serial = v_s and item_id = v_item.id and status = 'in_stock';
        if not found then raise exception 'IMEI / serial % is not in stock', v_s; end if;
      end loop;
    end if;
    update menu_items set stock_qty = stock_qty - v_qty where id = v_item.id;
    insert into stock_moves (restaurant_id, item_id, qty_change, kind, note)
    values (v_rid, v_item.id, -v_qty, 'purchase_return', nullif(trim(coalesce(p_note, '')), ''));
    v_total := v_total + round(v_qty * v_cost * (1 + coalesce(v_item.tax_rate, 0) / 100), 2);
  end loop;
  if v_total <= 0 then raise exception 'Choose what goes back'; end if;
  insert into supplier_payments (restaurant_id, supplier_id, amount, method, note)
  values (v_rid, p_supplier, v_total, 'return', coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Goods returned'));
  return jsonb_build_object('total', v_total);
end;
$$;
revoke execute on function public.return_to_supplier(uuid, jsonb, text) from public, anon;
grant execute on function public.return_to_supplier(uuid, jsonb, text) to authenticated;

-- ---------- Sales: serial numbers and batches leave stock when the bill is paid ----------
-- save_order keeps the IMEI / serial and the batch picked on each line.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.save_order(uuid,uuid,order_type,uuid,jsonb,text,jsonb,order_status,boolean)'::regprocedure);
  if position('batch_id' in d) > 0 then return; end if;
  d := replace(d, 'insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note, unit, hsn, tax_rate, stylist_id)',
                  'insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note, unit, hsn, tax_rate, stylist_id, serial, batch_id)');
  d := replace(d, E'and st.id::text = nullif(v_item ->> ''stylist_id'', '''')));',
                  E'and st.id::text = nullif(v_item ->> ''stylist_id'', '''')),\n            nullif(upper(trim(v_item ->> ''serial'')), ''''),\n            (select b.id from med_batches b where b.restaurant_id = p_restaurant and b.item_id = v_menu.id and b.id::text = nullif(v_item ->> ''batch_id'', '''')));');
  d := replace(d, E'    if not found then raise exception ''An item was not found. Refresh and try again.''; end if;\n    if not v_menu.allow_decimal',
                  E'    if not found then raise exception ''An item was not found. Refresh and try again.''; end if;\n    if v_menu.has_variants then raise exception ''Pick a size or colour of %'', v_menu.name; end if;\n    if v_menu.serial_tracked and nullif(trim(v_item ->> ''serial''), '''') is null then raise exception ''Pick the IMEI / serial number for %'', v_menu.name; end if;\n    if v_menu.serial_tracked and v_qty <> 1 then raise exception ''Add each % on its own line with its IMEI'', v_menu.name; end if;\n    if not v_menu.allow_decimal');
  if position('serial, batch_id)' in d) = 0 or position('''batch_id''' in d) = 0 or position('Pick a size or colour' in d) = 0 then
    raise exception 'save_order did not match the expected text; not changed';
  end if;
  execute d;
end $$;

create or replace function public.shop_stock_on_settle()
returns trigger language plpgsql security definer set search_path = public as $$
declare l record; b record; v_left numeric; v_first boolean;
begin
  if not (new.status = 'settled' and old.status is distinct from 'settled') then return new; end if;
  for l in select oi.*, m.serial_tracked, m.batch_tracked from order_items oi join menu_items m on m.id = oi.menu_item_id where oi.order_id = new.id loop
    if l.serial is not null then
      update item_serials set status = 'sold', order_item_id = l.id, sold_at = now()
       where restaurant_id = new.restaurant_id and item_id = l.menu_item_id and serial = l.serial and status = 'in_stock';
      if not found then raise exception 'IMEI / serial % of % is not in stock', l.serial, l.name; end if;
    end if;
    if l.batch_id is not null then
      update med_batches set qty = greatest(qty - l.qty, 0) where id = l.batch_id;
    elsif l.batch_tracked then
      -- No batch picked: take from the batch that expires first.
      v_left := l.qty; v_first := true;
      for b in select id, qty from med_batches where item_id = l.menu_item_id and qty > 0
                order by (expiry < current_date), expiry, created_at loop
        exit when v_left <= 0;
        update med_batches set qty = qty - least(b.qty, v_left) where id = b.id;
        if v_first then update order_items set batch_id = b.id where id = l.id; v_first := false; end if;
        v_left := v_left - least(b.qty, v_left);
      end loop;
    end if;
  end loop;
  return new;
end;
$$;
drop trigger if exists y_shop_stock_on_settle on public.orders;
create trigger y_shop_stock_on_settle after update of status on public.orders
  for each row execute function public.shop_stock_on_settle();

create or replace function public.shop_stock_on_return()
returns trigger language plpgsql security definer set search_path = public as $$
declare oi order_items;
begin
  select * into oi from order_items where id = new.order_item_id;
  if oi.id is null then return new; end if;
  if oi.serial is not null then
    update item_serials set status = 'in_stock', order_item_id = null, sold_at = null
     where restaurant_id = new.restaurant_id and serial = oi.serial and status = 'sold';
  end if;
  if oi.batch_id is not null then
    update med_batches set qty = qty + new.qty where id = oi.batch_id;
  end if;
  return new;
end;
$$;
drop trigger if exists shop_stock_on_return on public.return_items;
create trigger shop_stock_on_return after insert on public.return_items
  for each row execute function public.shop_stock_on_return();

-- ---------- Exchange: what comes back pays for what goes out ----------
alter table public.sales_returns add column if not exists exchange_order_id uuid references public.orders(id) on delete set null;
alter table public.sales_returns add column if not exists given_back numeric(12,2) not null default 0;
alter table public.sales_returns add column if not exists given_back_method text check (given_back_method is null or given_back_method in ('cash', 'upi', 'khata'));

create or replace function public.guard_exchange_payment()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.method::text = 'exchange' and coalesce(current_setting('app.exchange', true), '') <> '1' then
    raise exception 'Exchange credit is used only from Returns & exchange';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_exchange_payment on public.payments;
create trigger guard_exchange_payment before insert on public.payments
  for each row execute function public.guard_exchange_payment();

create or replace function public.exchange_items(p_order uuid, p_back jsonb, p_new jsonb, p_reason text, p_pay jsonb, p_give_back text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o orders; r jsonb; v_credit numeric; v_new jsonb; v_new_id uuid; v_total numeric; v_use numeric; v_pay jsonb; v_rest numeric; v_back numeric := 0;
begin
  select * into o from orders where id = p_order;
  if o.id is null or not can(o.restaurant_id, 'cancel_bill') or not can(o.restaurant_id, 'billing') then
    raise exception 'You do not have permission to take returns';
  end if;
  if jsonb_typeof(p_new) <> 'array' or jsonb_array_length(p_new) = 0 then raise exception 'Choose what the customer takes instead'; end if;
  r := create_return(p_order, p_back, p_reason, 'exchange');
  v_credit := (r ->> 'total')::numeric;

  v_new := save_order(o.restaurant_id, null, 'takeaway', null,
             jsonb_build_object('name', o.customer_name, 'phone', o.customer_phone, 'gstin', o.customer_gstin, 'price_level', o.price_level),
             'Exchange for bill #' || o.bill_no, p_new, 'open', false);
  v_new_id := (v_new ->> 'order_id')::uuid;
  select total into v_total from orders where id = v_new_id;
  v_use := least(v_credit, v_total);
  v_rest := v_total - v_use;
  v_pay := case when v_use > 0 then jsonb_build_array(jsonb_build_object('method', 'exchange', 'amount', v_use)) else '[]'::jsonb end;
  if v_rest > 0 then
    -- One way to pay and no amount: it pays whatever is left.
    if jsonb_typeof(p_pay) = 'array' and jsonb_array_length(p_pay) = 1 and (p_pay -> 0 ->> 'amount') is null then
      p_pay := jsonb_build_array(jsonb_build_object('method', p_pay -> 0 ->> 'method', 'amount', v_rest));
    end if;
    if coalesce((select sum((e ->> 'amount')::numeric) from jsonb_array_elements(coalesce(p_pay, '[]')) e), 0) <> v_rest then
      raise exception 'Take % more from the customer', v_rest;
    end if;
    v_pay := v_pay || coalesce(p_pay, '[]');
  end if;
  perform set_config('app.exchange', '1', true);
  perform settle_order(v_new_id, v_pay, 0, null);
  perform set_config('app.exchange', '', true);

  v_back := greatest(v_credit - v_total, 0);
  if v_back > 0 then
    if p_give_back not in ('cash', 'upi', 'khata') then raise exception 'Choose how to give back %', v_back; end if;
    if p_give_back = 'khata' then
      if o.customer_id is null then raise exception 'This bill has no customer for a credit note'; end if;
      insert into customer_payments (restaurant_id, customer_id, amount, method, note)
      values (o.restaurant_id, o.customer_id, v_back, 'return', 'Credit note CN-' || (r ->> 'return_no'));
    end if;
  end if;
  update sales_returns set exchange_order_id = v_new_id, given_back = v_back, given_back_method = case when v_back > 0 then p_give_back end
   where id = (r ->> 'return_id')::uuid;
  return jsonb_build_object('return_no', r ->> 'return_no', 'credit', v_credit, 'new_order_id', v_new_id,
                            'new_bill_no', v_new ->> 'bill_no', 'new_total', v_total, 'took', v_rest, 'gave_back', v_back);
end;
$$;
revoke execute on function public.exchange_items(uuid, jsonb, jsonb, text, jsonb, text) from public, anon;
grant execute on function public.exchange_items(uuid, jsonb, jsonb, text, jsonb, text) to authenticated;

-- ---------- Prescriptions (medical stores) ----------
alter table public.orders add column if not exists rx_doctor text;
alter table public.orders add column if not exists rx_patient text;

-- ---------- More kinds of shop ----------
create or replace function public.shop_kind_preset(p_kind text)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
  select case p_kind
    when 'grocery' then '{"cats":["Rice and grains","Pulses","Oil and ghee","Spices and masala","Vegetables","Snacks","Beverages","Dairy","Personal care","Household"],"units":[["nos","Piece",false],["kg","Kilogram",true],["g","Gram",true],["litre","Litre",true],["ml","Millilitre",true],["pkt","Packet",false],["dozen","Dozen",false]]}'
    when 'hardware' then '{"cats":["Cement","Steel","Sand and aggregates","Tiles","Pipes and fittings","Paints","Electricals","Tools"],"units":[["nos","Piece",false],["kg","Kilogram",true],["bag","Bag",false],["ton","Ton",true],["cft","Cubic feet",true],["sqft","Square feet",true],["ft","Feet",true],["m","Metre",true],["litre","Litre",true],["box","Box",false]]}'
    when 'electronics' then '{"cats":["Mobiles","Accessories","Chargers and cables","Audio","Appliances","Repairs"],"units":[["nos","Piece",false],["pair","Pair",false],["set","Set",false],["service","Service",false]]}'
    when 'fashion' then '{"cats":["Men","Women","Kids","Ethnic","Sarees","Fabric"],"units":[["nos","Piece",false],["m","Metre",true],["pair","Pair",false],["set","Set",false]]}'
    when 'footwear' then '{"cats":["Men","Women","Kids","Sports","Sandals","Accessories"],"units":[["pair","Pair",false],["nos","Piece",false]]}'
    when 'pharmacy' then '{"cats":["Tablets","Syrups","Ointments","Rx (Schedule H)","Surgical","Baby care","Personal care"],"units":[["nos","Piece",false],["strip","Strip",false],["tablet","Tablet",false],["bottle","Bottle",false],["tube","Tube",false],["box","Box",false]]}'
    when 'electrical' then '{"cats":["Wires and cables","Switches","Lights","Fans","Pipes and conduits","Tools"],"units":[["nos","Piece",false],["m","Metre",true],["coil","Coil",false],["box","Box",false]]}'
    when 'stationery' then '{"cats":["Notebooks","Pens and pencils","Art supplies","Office","Books"],"units":[["nos","Piece",false],["pkt","Packet",false],["box","Box",false],["ream","Ream",false],["dozen","Dozen",false]]}'
    when 'bakery' then '{"cats":["Cakes","Breads","Sweets","Snacks","Beverages"],"units":[["nos","Piece",false],["kg","Kilogram",true],["g","Gram",true],["pkt","Packet",false],["box","Box",false]]}'
    else '{"cats":["General"],"units":[["nos","Piece",false],["kg","Kilogram",true],["litre","Litre",true],["pkt","Packet",false],["box","Box",false]]}'
  end::jsonb;
$$;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.apply_shop_kind(uuid,text)'::regprocedure);
  d := replace(d, $q$('general','grocery','hardware','electronics','fashion','pharmacy','stationery','bakery')$q$,
                  $q$('general','grocery','hardware','electronics','fashion','footwear','pharmacy','electrical','stationery','bakery')$q$);
  if position('footwear' in d) = 0 then raise exception 'apply_shop_kind did not match'; end if;
  execute d;
end $$;

-- ---------- Numbers for the shop screens ----------
create or replace function public.shop_overview(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_tz text; v_today date; v_week timestamptz; v_out jsonb;
begin
  if not is_staff(p_restaurant) then raise exception 'Not allowed'; end if;
  select coalesce(time_zone, 'Asia/Kolkata') into v_tz from restaurants where id = p_restaurant;
  v_today := (now() at time zone v_tz)::date;
  v_week := now() - interval '7 days';
  with sold as (
    select oi.menu_item_id, sum(oi.qty) q, max(o.settled_at) last_at
      from order_items oi join orders o on o.id = oi.order_id
     where o.restaurant_id = p_restaurant and o.status = 'settled' and o.settled_at > now() - interval '90 days'
     group by 1
  ), week as (
    select oi.menu_item_id, sum(oi.qty) q from order_items oi join orders o on o.id = oi.order_id
     where o.restaurant_id = p_restaurant and o.status = 'settled' and o.settled_at > v_week group by 1
  ), last_sup as (
    select distinct on (pi.item_id) pi.item_id, p.supplier_id, s.name sup
      from purchase_items pi join purchases p on p.id = pi.purchase_id left join suppliers s on s.id = p.supplier_id
     where pi.restaurant_id = p_restaurant order by pi.item_id, p.bill_date desc, p.created_at desc
  ), items as (
    select m.id, m.name, m.unit, m.stock_qty, m.reorder_level, m.cost_price, m.price, m.parent_id, m.created_at,
           coalesce(w.q, 0) week_q, s.last_at, ls.supplier_id, ls.sup
      from menu_items m left join week w on w.menu_item_id = m.id left join sold s on s.menu_item_id = m.id
      left join last_sup ls on ls.item_id = m.id
     where m.restaurant_id = p_restaurant and m.track_stock and not m.has_variants and m.is_available
  )
  select jsonb_build_object(
    'worth', (select coalesce(sum(greatest(stock_qty, 0) * coalesce(cost_price, 0)), 0) from items),
    'pieces', (select coalesce(sum(greatest(stock_qty, 0)), 0) from items),
    'low', coalesce((select jsonb_agg(to_jsonb(x) order by x.stock_qty) from (
        select id, name, unit, stock_qty, week_q, supplier_id, sup from items
         where stock_qty > 0 and stock_qty <= coalesce(reorder_level, case when parent_id is not null then 2 else 5 end) limit 200) x), '[]'),
    'none', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select id, name, unit, stock_qty, week_q, supplier_id, sup from items where stock_qty <= 0 limit 200) x), '[]'),
    'idle', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select id, name, unit, stock_qty, week_q, supplier_id, sup from items
         where stock_qty > 0 and (last_at is null or last_at < now() - interval '90 days') and created_at < now() - interval '30 days' limit 200) x), '[]'),
    'fresh', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select distinct on (pi.item_id) pi.item_id id, pi.name, pi.unit, m.stock_qty, 0 week_q, p.supplier_id, s.name sup
          from purchase_items pi join purchases p on p.id = pi.purchase_id join menu_items m on m.id = pi.item_id
          left join suppliers s on s.id = p.supplier_id
         where p.restaurant_id = p_restaurant and p.created_at > v_week limit 200) x), '[]'),
    'expiring', coalesce((select jsonb_agg(to_jsonb(x) order by x.expiry) from (
        select b.id batch_id, m.id, m.name, m.unit, b.qty stock_qty, b.batch_no, b.expiry, round(b.qty * coalesce(b.cost, m.cost_price, 0), 2) worth,
               ls.supplier_id, ls.sup
          from med_batches b join menu_items m on m.id = b.item_id left join last_sup ls on ls.item_id = m.id
         where b.restaurant_id = p_restaurant and b.qty > 0 and b.expiry <= v_today + 30 limit 200) x), '[]'),
    'orders', coalesce((select jsonb_agg(jsonb_build_object('id', po.id, 'supplier_id', po.supplier_id, 'sup', s.name, 'items', po.items, 'created_at', po.created_at) order by po.created_at desc)
        from purchase_orders po join suppliers s on s.id = po.supplier_id where po.restaurant_id = p_restaurant and po.status = 'sent'), '[]')
  ) into v_out;
  return v_out;
end;
$$;
revoke execute on function public.shop_overview(uuid) from public, anon;
grant execute on function public.shop_overview(uuid) to authenticated;

create or replace function public.shop_home(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_tz text; v_today date; v_start timestamptz; v_lastwk timestamptz; v_out jsonb;
begin
  if not is_staff(p_restaurant) then raise exception 'Not allowed'; end if;
  select coalesce(time_zone, 'Asia/Kolkata') into v_tz from restaurants where id = p_restaurant;
  v_today := (now() at time zone v_tz)::date;
  v_start := v_today::timestamp at time zone v_tz;
  v_lastwk := v_start - interval '7 days';
  select jsonb_build_object(
    'sales', (select coalesce(sum(total), 0) from orders where restaurant_id = p_restaurant and status = 'settled' and settled_at >= v_start),
    'bills', (select count(*) from orders where restaurant_id = p_restaurant and status = 'settled' and settled_at >= v_start),
    'last_week_same_time', (select coalesce(sum(total), 0) from orders where restaurant_id = p_restaurant and status = 'settled'
                              and settled_at >= v_lastwk and settled_at < now() - interval '7 days'),
    'profit', (select coalesce(sum(coalesce(oi.net_amount, oi.line_total) - oi.qty * m.cost_price), 0)
                 from order_items oi join orders o on o.id = oi.order_id join menu_items m on m.id = oi.menu_item_id
                where o.restaurant_id = p_restaurant and o.status = 'settled' and o.settled_at >= v_start and m.cost_price is not null),
    'no_cost_sales', (select coalesce(sum(oi.line_total), 0)
                 from order_items oi join orders o on o.id = oi.order_id join menu_items m on m.id = oi.menu_item_id
                where o.restaurant_id = p_restaurant and o.status = 'settled' and o.settled_at >= v_start and m.cost_price is null),
    'bought', (select coalesce(sum(total), 0) from purchases where restaurant_id = p_restaurant and created_at >= v_start),
    'bought_bills', (select count(*) from purchases where restaurant_id = p_restaurant and created_at >= v_start),
    'credit_today', (select coalesce(sum(p.amount), 0) from payments p join orders o on o.id = p.order_id
                      where o.restaurant_id = p_restaurant and p.method = 'credit' and o.settled_at >= v_start),
    'credit_bills', (select count(distinct o.id) from payments p join orders o on o.id = p.order_id
                      where o.restaurant_id = p_restaurant and p.method = 'credit' and o.settled_at >= v_start),
    'pay', (select coalesce(jsonb_object_agg(method, amt), '{}') from (select p.method::text method, sum(p.amount) amt from payments p join orders o on o.id = p.order_id
              where o.restaurant_id = p_restaurant and o.status = 'settled' and o.settled_at >= v_start group by 1) x),
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('h', h, 't', t) order by h), '[]') from (
              select extract(hour from settled_at at time zone v_tz)::int h, sum(total) t from orders
               where restaurant_id = p_restaurant and status = 'settled' and settled_at >= v_start group by 1) x),
    'top', (select coalesce(jsonb_agg(to_jsonb(x) order by x.amt desc), '[]') from (
              select coalesce(m.parent_id, m.id) id, coalesce(pm.name, m.name) name, sum(oi.qty) qty, sum(coalesce(oi.net_amount, oi.line_total)) amt,
                     case when sum(case when m.cost_price is not null then coalesce(oi.net_amount, oi.line_total) end) > 0 then
                       round(100 * sum(case when m.cost_price is not null then coalesce(oi.net_amount, oi.line_total) - oi.qty * m.cost_price end)
                             / sum(case when m.cost_price is not null then coalesce(oi.net_amount, oi.line_total) end)) end margin,
                     string_agg(distinct m.var_size, ' · ') sizes
                from order_items oi join orders o on o.id = oi.order_id join menu_items m on m.id = oi.menu_item_id
                left join menu_items pm on pm.id = m.parent_id
               where o.restaurant_id = p_restaurant and o.status = 'settled' and o.settled_at >= now() - interval '7 days'
               group by 1, 2 order by 4 desc limit 5) x),
    'customers_owe', (select coalesce(sum(greatest(balance, 0)), 0) from khata_list(p_restaurant)),
    'customers_owing', (select count(*) from khata_list(p_restaurant) where balance > 0),
    'suppliers', (select coalesce(jsonb_agg(to_jsonb(x) order by x.due_date nulls last), '[]') from (
              select s.id, s.name, s.balance,
                     (select min(p.due_date) from purchases p where p.supplier_id = s.id and p.due_date >= v_today - 60
                         and p.total > p.paid) due_date
                from supplier_list(p_restaurant) s where s.balance > 0) x)
  ) into v_out;
  return v_out;
end;
$$;
revoke execute on function public.shop_home(uuid) from public, anon;
grant execute on function public.shop_home(uuid) to authenticated;
