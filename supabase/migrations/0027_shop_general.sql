-- Any kind of shop: own units, a shop kind that sets up categories and units,
-- bulk product import, and reports for any period (hour, day, month, quarter, year).

-- ---------- Units ----------
create table if not exists public.units (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  code          text not null check (length(trim(code)) between 1 and 12),
  name          text not null default '',
  allow_decimal boolean not null default false,
  sort          integer not null default 0,
  created_at    timestamptz not null default now(),
  unique (restaurant_id, code)
);
alter table public.units enable row level security;
drop policy if exists "staff read units" on public.units;
create policy "staff read units" on public.units for select using (is_staff(restaurant_id));
drop policy if exists "menu write units" on public.units;
create policy "menu write units" on public.units for all
  using (can(restaurant_id, 'menu')) with check (can(restaurant_id, 'menu'));

alter table public.restaurant_settings add column if not exists shop_kind text;

-- Every business starts with the units its products already use.
insert into public.units (restaurant_id, code, name, allow_decimal, sort)
select x.restaurant_id, x.unit, '', bool_or(x.allow_decimal), 0
  from (select restaurant_id, lower(trim(unit)) as unit, allow_decimal from public.menu_items where coalesce(trim(unit), '') <> ''
        union all select id, 'nos', false from public.restaurants) x
 group by 1, 2
on conflict (restaurant_id, code) do nothing;

-- Unit used on a product must exist in the business's unit list (added on the fly).
create or replace function public.ensure_unit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.unit := lower(trim(coalesce(new.unit, 'nos')));
  if new.unit = '' then new.unit := 'nos'; end if;
  insert into units (restaurant_id, code, allow_decimal) values (new.restaurant_id, new.unit, new.allow_decimal)
  on conflict (restaurant_id, code) do nothing;
  return new;
end;
$$;
revoke execute on function public.ensure_unit() from public, anon, authenticated;
drop trigger if exists a_ensure_unit on public.menu_items;
create trigger a_ensure_unit before insert or update of unit on public.menu_items
  for each row execute function public.ensure_unit();

-- Rename a unit everywhere in the catalogue, or delete it if unused.
create or replace function public.save_unit(p_restaurant uuid, p_id uuid, p_code text, p_name text, p_decimal boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_old text; v_id uuid; v_code text := lower(trim(coalesce(p_code, '')));
begin
  if not can(p_restaurant, 'menu') then raise exception 'You do not have permission to change units'; end if;
  if v_code = '' or length(v_code) > 12 then raise exception 'Unit short name must be 1 to 12 letters'; end if;
  if p_id is null then
    insert into units (restaurant_id, code, name, allow_decimal, sort)
    values (p_restaurant, v_code, coalesce(trim(p_name), ''), coalesce(p_decimal, false),
            (select coalesce(max(sort), 0) + 1 from units where restaurant_id = p_restaurant))
    returning id into v_id;
    return v_id;
  end if;
  select code into v_old from units where id = p_id and restaurant_id = p_restaurant;
  if not found then raise exception 'Unit not found'; end if;
  if v_old <> v_code and exists (select 1 from units where restaurant_id = p_restaurant and code = v_code) then
    raise exception 'A unit called % already exists', v_code;
  end if;
  update units set code = v_code, name = coalesce(trim(p_name), ''), allow_decimal = coalesce(p_decimal, false) where id = p_id;
  if v_old <> v_code then
    update menu_items set unit = v_code where restaurant_id = p_restaurant and unit = v_old;
  end if;
  update menu_items set allow_decimal = coalesce(p_decimal, false) where restaurant_id = p_restaurant and unit = v_code;
  return p_id;
end;
$$;

create or replace function public.delete_unit(p_restaurant uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_code text; v_n integer;
begin
  if not can(p_restaurant, 'menu') then raise exception 'You do not have permission to change units'; end if;
  select code into v_code from units where id = p_id and restaurant_id = p_restaurant;
  if not found then return; end if;
  select count(*) into v_n from menu_items where restaurant_id = p_restaurant and unit = v_code;
  if v_n > 0 then raise exception '% products use this unit. Move them to another unit first.', v_n; end if;
  delete from units where id = p_id;
end;
$$;

-- Move products from one unit to another (used before deleting a unit).
create or replace function public.move_unit(p_restaurant uuid, p_from text, p_to text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_n integer; v_dec boolean;
begin
  if not can(p_restaurant, 'menu') then raise exception 'You do not have permission to change units'; end if;
  select allow_decimal into v_dec from units where restaurant_id = p_restaurant and code = lower(trim(p_to));
  if not found then raise exception 'Unit % not found', p_to; end if;
  update menu_items set unit = lower(trim(p_to)), allow_decimal = v_dec
   where restaurant_id = p_restaurant and unit = lower(trim(p_from));
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ---------- Shop kinds: ready categories and units ----------
create or replace function public.shop_kind_preset(p_kind text)
returns jsonb language sql immutable as $$
  select case p_kind
    when 'grocery' then '{"cats":["Rice and grains","Pulses","Oil and ghee","Spices and masala","Snacks","Beverages","Dairy","Personal care","Household"],"units":[["nos","Piece",false],["kg","Kilogram",true],["g","Gram",true],["litre","Litre",true],["ml","Millilitre",true],["pkt","Packet",false],["dozen","Dozen",false]]}'
    when 'hardware' then '{"cats":["Cement","Steel","Sand and aggregates","Tiles","Pipes and fittings","Paints","Electricals","Tools"],"units":[["nos","Piece",false],["kg","Kilogram",true],["bag","Bag",false],["ton","Ton",true],["cft","Cubic feet",true],["sqft","Square feet",true],["ft","Feet",true],["m","Metre",true],["litre","Litre",true],["box","Box",false]]}'
    when 'electronics' then '{"cats":["Mobiles","Accessories","Chargers and cables","Audio","Appliances","Repairs"],"units":[["nos","Piece",false],["pair","Pair",false],["set","Set",false],["service","Service",false]]}'
    when 'fashion' then '{"cats":["Men","Women","Kids","Sarees","Fabric","Footwear"],"units":[["nos","Piece",false],["m","Metre",true],["pair","Pair",false],["set","Set",false]]}'
    when 'pharmacy' then '{"cats":["Tablets","Syrups","Ointments","Surgical","Baby care","Personal care"],"units":[["nos","Piece",false],["strip","Strip",false],["bottle","Bottle",false],["tube","Tube",false],["box","Box",false]]}'
    when 'stationery' then '{"cats":["Notebooks","Pens and pencils","Art supplies","Office","Books"],"units":[["nos","Piece",false],["pkt","Packet",false],["box","Box",false],["ream","Ream",false],["dozen","Dozen",false]]}'
    when 'bakery' then '{"cats":["Cakes","Breads","Sweets","Snacks","Beverages"],"units":[["nos","Piece",false],["kg","Kilogram",true],["g","Gram",true],["pkt","Packet",false]]}'
    else '{"cats":["General"],"units":[["nos","Piece",false],["kg","Kilogram",true],["litre","Litre",true],["pkt","Packet",false],["box","Box",false]]}'
  end::jsonb;
$$;

create or replace function public.apply_shop_kind(p_restaurant uuid, p_kind text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb; v_c text; v_u jsonb; v_cats integer := 0; v_units integer := 0; v_sort integer;
begin
  if not can(p_restaurant, 'menu') then raise exception 'You do not have permission to change products'; end if;
  if p_kind not in ('general','grocery','hardware','electronics','fashion','pharmacy','stationery','bakery') then
    raise exception 'Unknown shop kind';
  end if;
  v := shop_kind_preset(p_kind);
  select coalesce(max(sort), 0) into v_sort from categories where restaurant_id = p_restaurant;
  for v_c in select jsonb_array_elements_text(v->'cats') loop
    if not exists (select 1 from categories where restaurant_id = p_restaurant and lower(name) = lower(v_c)) then
      v_sort := v_sort + 1;
      insert into categories (restaurant_id, name, sort) values (p_restaurant, v_c, v_sort);
      v_cats := v_cats + 1;
    end if;
  end loop;
  for v_u in select * from jsonb_array_elements(v->'units') loop
    insert into units (restaurant_id, code, name, allow_decimal)
    values (p_restaurant, v_u->>0, v_u->>1, (v_u->>2)::boolean)
    on conflict (restaurant_id, code) do update set name = case when units.name = '' then excluded.name else units.name end;
    v_units := v_units + 1;
  end loop;
  update restaurant_settings set shop_kind = p_kind where restaurant_id = p_restaurant;
  return jsonb_build_object('categories', v_cats, 'units', v_units);
end;
$$;

-- ---------- Bulk product import ----------
-- p_rows: [{name, category, price, unit, tax_rate, hsn, barcode, cost_price, stock, reorder_level}]
create or replace function public.import_products(p_restaurant uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_name text; v_cat text; v_cat_id uuid; v_unit text; v_dec boolean; v_id uuid;
  v_price numeric; v_cost numeric; v_stock numeric; v_reorder numeric; v_tax numeric; v_bar text;
  v_added integer := 0; v_updated integer := 0; v_errors jsonb := '[]'::jsonb; v_i integer := 0; v_sort integer;
begin
  if not can(p_restaurant, 'menu') then raise exception 'You do not have permission to add products'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Nothing to import'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'Import at most 2000 rows at a time'; end if;
  select coalesce(max(sort), 0) into v_sort from categories where restaurant_id = p_restaurant;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1;
    begin
      v_name := trim(coalesce(r->>'name', ''));
      if v_name = '' then raise exception 'Name is empty'; end if;
      v_price := nullif(trim(coalesce(r->>'price', '')), '')::numeric;
      if v_price is null or v_price < 0 then raise exception 'Price is missing or wrong'; end if;
      v_cost := nullif(trim(coalesce(r->>'cost_price', '')), '')::numeric;
      v_stock := nullif(trim(coalesce(r->>'stock', '')), '')::numeric;
      v_reorder := nullif(trim(coalesce(r->>'reorder_level', '')), '')::numeric;
      v_tax := nullif(trim(coalesce(r->>'tax_rate', '')), '')::numeric;
      if v_tax is not null and (v_tax < 0 or v_tax > 40) then raise exception 'Tax %% must be 0 to 40'; end if;
      v_bar := nullif(trim(coalesce(r->>'barcode', '')), '');
      v_unit := lower(nullif(trim(coalesce(r->>'unit', '')), ''));
      if v_unit is null then v_unit := 'nos'; end if;
      if length(v_unit) > 12 then raise exception 'Unit is too long'; end if;
      insert into units (restaurant_id, code, allow_decimal)
      values (p_restaurant, v_unit, v_unit in ('kg','g','litre','ml','m','ft','sqft','cft','ton'))
      on conflict (restaurant_id, code) do nothing;
      select allow_decimal into v_dec from units where restaurant_id = p_restaurant and code = v_unit;

      v_cat := nullif(trim(coalesce(r->>'category', '')), '');
      v_cat_id := null;
      if v_cat is not null then
        select id into v_cat_id from categories where restaurant_id = p_restaurant and lower(name) = lower(v_cat) limit 1;
        if v_cat_id is null then
          v_sort := v_sort + 1;
          insert into categories (restaurant_id, name, sort) values (p_restaurant, v_cat, v_sort) returning id into v_cat_id;
        end if;
      end if;

      v_id := null;
      if v_bar is not null then
        select id into v_id from menu_items where restaurant_id = p_restaurant and barcode = v_bar limit 1;
      end if;
      if v_id is null then
        select id into v_id from menu_items where restaurant_id = p_restaurant and lower(name) = lower(v_name) limit 1;
      end if;

      if v_id is null then
        insert into menu_items (restaurant_id, category_id, name, price, unit, allow_decimal, tax_rate, hsn, barcode,
                                cost_price, reorder_level, track_stock, is_veg)
        values (p_restaurant, v_cat_id, v_name, v_price, v_unit, v_dec, v_tax, nullif(trim(coalesce(r->>'hsn', '')), ''), v_bar,
                v_cost, v_reorder, v_stock is not null, true)
        returning id into v_id;
        if coalesce(v_stock, 0) <> 0 then
          update menu_items set stock_qty = round(v_stock, 3) where id = v_id;
          insert into stock_moves (restaurant_id, item_id, qty_change, kind, note)
          values (p_restaurant, v_id, round(v_stock, 3), 'opening', 'Imported');
        end if;
        v_added := v_added + 1;
      else
        update menu_items set
          price = v_price,
          category_id = coalesce(v_cat_id, category_id),
          unit = case when nullif(trim(coalesce(r->>'unit', '')), '') is null then unit else v_unit end,
          allow_decimal = case when nullif(trim(coalesce(r->>'unit', '')), '') is null then allow_decimal else v_dec end,
          tax_rate = coalesce(v_tax, tax_rate),
          hsn = coalesce(nullif(trim(coalesce(r->>'hsn', '')), ''), hsn),
          barcode = coalesce(v_bar, barcode),
          cost_price = coalesce(v_cost, cost_price),
          reorder_level = coalesce(v_reorder, reorder_level)
        where id = v_id;
        v_updated := v_updated + 1;
      end if;
    exception when others then
      v_errors := v_errors || jsonb_build_object('row', v_i, 'name', coalesce(r->>'name', ''), 'error',
        case when sqlstate = '22P02' then 'A number is written wrongly' else sqlerrm end);
    end;
  end loop;
  return jsonb_build_object('added', v_added, 'updated', v_updated, 'errors', v_errors);
end;
$$;

-- ---------- Reports for any period ----------
create or replace function public.period_key(p_ts timestamp, p_group text)
returns text language sql immutable as $$
  select case p_group
    when 'hour' then to_char(p_ts, 'HH24')
    when 'day' then to_char(p_ts, 'YYYY-MM-DD')
    when 'month' then to_char(p_ts, 'YYYY-MM')
    when 'quarter' then to_char(p_ts, 'YYYY-"Q"Q')
    else to_char(p_ts, 'YYYY') end;
$$;

create or replace function public.period_report(p_restaurant uuid, p_from date, p_to date, p_group text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text; v_from timestamptz; v_to timestamptz; v_pfrom timestamptz; v_days integer;
  v_tot jsonb; v_prev jsonb; v_pay jsonb; v_items jsonb; v_cats jsonb; v_buckets jsonb;
  v_pur jsonb; v_sup jsonb; v_profit jsonb; v_ret jsonb; v_cancel jsonb;
begin
  if not can(p_restaurant, 'reports') then raise exception 'You do not have permission to see reports'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Pick a correct date range'; end if;
  if p_to - p_from > 1830 then raise exception 'Pick a range of five years or less'; end if;
  if p_group not in ('hour', 'day', 'month', 'quarter', 'year') then raise exception 'Unknown grouping'; end if;
  select time_zone into v_tz from restaurants where id = p_restaurant;
  v_from := p_from::timestamp at time zone v_tz;
  v_to := (p_to + 1)::timestamp at time zone v_tz;
  v_days := p_to - p_from + 1;
  v_pfrom := (p_from - v_days)::timestamp at time zone v_tz;

  select jsonb_build_object('bills', count(*), 'subtotal', coalesce(sum(subtotal), 0), 'discount', coalesce(sum(discount), 0),
           'tax', coalesce(sum(tax), 0), 'total', coalesce(sum(total), 0), 'avg_bill', coalesce(round(avg(total), 2), 0))
    into v_tot from orders
   where restaurant_id = p_restaurant and status = 'settled' and settled_at >= v_from and settled_at < v_to;

  select jsonb_build_object('bills', count(*), 'total', coalesce(sum(total), 0))
    into v_prev from orders
   where restaurant_id = p_restaurant and status = 'settled' and settled_at >= v_pfrom and settled_at < v_from;

  select coalesce(jsonb_object_agg(method, amt), '{}'::jsonb) into v_pay
    from (select p.method::text as method, sum(p.amount) as amt
            from payments p join orders o on o.id = p.order_id
           where p.restaurant_id = p_restaurant and o.status = 'settled' and o.settled_at >= v_from and o.settled_at < v_to
           group by 1) x;

  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'unit', unit, 'qty', qty, 'amount', amt) order by amt desc), '[]'::jsonb)
    into v_items
    from (select i.name, max(i.unit) as unit, sum(i.qty) as qty, sum(i.line_total) as amt
            from order_items i join orders o on o.id = i.order_id
           where o.restaurant_id = p_restaurant and o.status = 'settled' and o.settled_at >= v_from and o.settled_at < v_to
           group by i.name order by 4 desc limit 20) x;

  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'amount', amt) order by amt desc), '[]'::jsonb)
    into v_cats
    from (select coalesce(c.name, 'No category') as name, sum(i.qty) as qty, sum(i.line_total) as amt
            from order_items i join orders o on o.id = i.order_id
            left join menu_items m on m.id = i.menu_item_id
            left join categories c on c.id = m.category_id
           where o.restaurant_id = p_restaurant and o.status = 'settled' and o.settled_at >= v_from and o.settled_at < v_to
           group by 1 order by 3 desc) x;

  select jsonb_build_object(
           'sales_with_cost', coalesce(sum(i.line_total) filter (where m.cost_price is not null), 0),
           'cost', coalesce(sum(i.qty * m.cost_price) filter (where m.cost_price is not null), 0),
           'sales_without_cost', coalesce(sum(i.line_total) filter (where m.cost_price is null), 0))
    into v_profit
    from order_items i join orders o on o.id = i.order_id
    left join menu_items m on m.id = i.menu_item_id
   where o.restaurant_id = p_restaurant and o.status = 'settled' and o.settled_at >= v_from and o.settled_at < v_to;

  select coalesce(jsonb_agg(jsonb_build_object('k', k, 'bills', coalesce(bills, 0), 'sales', coalesce(sales, 0), 'purchases', coalesce(pur, 0)) order by k), '[]'::jsonb)
    into v_buckets
    from (
      select coalesce(s.k, p.k) as k, s.bills, s.sales, p.pur
        from (select period_key(settled_at at time zone v_tz, p_group) as k, count(*) as bills, sum(total) as sales
                from orders
               where restaurant_id = p_restaurant and status = 'settled' and settled_at >= v_from and settled_at < v_to
               group by 1) s
        full join (select period_key(case when p_group = 'hour' then created_at at time zone v_tz else bill_date::timestamp end, p_group) as k,
                          sum(total) as pur
                     from purchases
                    where restaurant_id = p_restaurant and bill_date between p_from and p_to
                    group by 1) p on p.k = s.k
    ) x;

  select jsonb_build_object('bills', count(*), 'total', coalesce(sum(total), 0), 'paid', coalesce(sum(paid), 0))
    into v_pur from purchases where restaurant_id = p_restaurant and bill_date between p_from and p_to;

  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'bills', n, 'total', amt) order by amt desc), '[]'::jsonb)
    into v_sup
    from (select coalesce(s.name, 'No supplier') as name, count(*) as n, sum(p.total) as amt
            from purchases p left join suppliers s on s.id = p.supplier_id
           where p.restaurant_id = p_restaurant and p.bill_date between p_from and p_to
           group by 1 order by 3 desc limit 10) x;

  select jsonb_build_object('count', count(*), 'total', coalesce(sum(total), 0))
    into v_ret from sales_returns where restaurant_id = p_restaurant and created_at >= v_from and created_at < v_to;

  select jsonb_build_object('bills', count(*), 'total', coalesce(sum(total), 0))
    into v_cancel from orders
   where restaurant_id = p_restaurant and status = 'cancelled' and updated_at >= v_from and updated_at < v_to;

  return jsonb_build_object('from', p_from, 'to', p_to, 'group', p_group,
    'totals', v_tot, 'previous', v_prev, 'payments', v_pay, 'top_items', v_items, 'categories', v_cats,
    'profit', v_profit, 'buckets', v_buckets, 'purchases', v_pur, 'suppliers', v_sup,
    'returns', v_ret, 'cancelled', v_cancel);
end;
$$;

revoke execute on function public.save_unit(uuid, uuid, text, text, boolean) from public, anon;
grant execute on function public.save_unit(uuid, uuid, text, text, boolean) to authenticated;
revoke execute on function public.delete_unit(uuid, uuid) from public, anon;
grant execute on function public.delete_unit(uuid, uuid) to authenticated;
revoke execute on function public.move_unit(uuid, text, text) from public, anon;
grant execute on function public.move_unit(uuid, text, text) to authenticated;
revoke execute on function public.apply_shop_kind(uuid, text) from public, anon;
grant execute on function public.apply_shop_kind(uuid, text) to authenticated;
revoke execute on function public.import_products(uuid, jsonb) from public, anon;
grant execute on function public.import_products(uuid, jsonb) to authenticated;
revoke execute on function public.period_report(uuid, date, date, text) from public, anon;
grant execute on function public.period_report(uuid, date, date, text) to authenticated;
