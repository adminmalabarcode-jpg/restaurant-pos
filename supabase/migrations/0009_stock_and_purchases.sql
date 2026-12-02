-- =====================================================================
-- Stock and purchases
--  * items can track stock: quantity, reorder level, cost price, barcode
--  * every change is a stock move (sale, purchase, adjustment, opening, return)
--  * settling a bill takes sold items out of stock
--  * suppliers, purchase bills with input GST, payments and dues
--  * new permission "stock"; new feature "stock" for the super admin
-- =====================================================================

-- Server-side jobs (migrations, no signed-in user) may change plan fields.
create or replace function public.protect_plan_fields()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or is_platform_admin() then return new; end if;
  if new.business_type   is distinct from old.business_type
  or new.status          is distinct from old.status
  or new.valid_until     is distinct from old.valid_until
  or new.allowed_modules is distinct from old.allowed_modules
  or new.max_staff       is distinct from old.max_staff then
    raise exception 'Only your software provider can change the plan, type or limits';
  end if;
  return new;
end;
$$;
revoke execute on function public.protect_plan_fields() from public, anon, authenticated;

alter table public.menu_items
  add column if not exists track_stock boolean not null default false,
  add column if not exists stock_qty numeric(14,3) not null default 0,
  add column if not exists reorder_level numeric(14,3),
  add column if not exists cost_price numeric(12,2),
  add column if not exists barcode text;
create index if not exists menu_items_barcode_idx on public.menu_items (restaurant_id, barcode) where barcode is not null;

create table if not exists public.stock_moves (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  item_id       uuid not null references public.menu_items(id) on delete cascade,
  qty_change    numeric(14,3) not null,
  kind          text not null check (kind in ('opening', 'sale', 'purchase', 'adjust', 'return', 'purchase_return')),
  ref_id        uuid,
  note          text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists stock_moves_item_idx on public.stock_moves (item_id, created_at desc);
alter table public.stock_moves enable row level security;
drop policy if exists "staff read stock moves" on public.stock_moves;
create policy "staff read stock moves" on public.stock_moves for select using (is_staff(restaurant_id));

create table if not exists public.suppliers (
  id              uuid primary key default gen_random_uuid(),
  restaurant_id   uuid not null references public.restaurants(id) on delete cascade,
  name            text not null,
  phone           text,
  gstin           text,
  address         text,
  opening_balance numeric(12,2) not null default 0,
  created_at      timestamptz not null default now()
);
alter table public.suppliers enable row level security;
drop policy if exists "staff read suppliers" on public.suppliers;
create policy "staff read suppliers" on public.suppliers for select using (is_staff(restaurant_id));
drop policy if exists "stock add suppliers" on public.suppliers;
create policy "stock add suppliers" on public.suppliers for insert with check (can(restaurant_id, 'stock'));
drop policy if exists "stock edit suppliers" on public.suppliers;
create policy "stock edit suppliers" on public.suppliers for update using (can(restaurant_id, 'stock'));

create table if not exists public.purchases (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  supplier_id   uuid references public.suppliers(id) on delete set null,
  bill_no       text,
  bill_date     date not null default current_date,
  subtotal      numeric(12,2) not null default 0,
  tax           numeric(12,2) not null default 0,
  total         numeric(12,2) not null default 0,
  paid          numeric(12,2) not null default 0,
  note          text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists purchases_supplier_idx on public.purchases (supplier_id);
alter table public.purchases enable row level security;
drop policy if exists "staff read purchases" on public.purchases;
create policy "staff read purchases" on public.purchases for select using (is_staff(restaurant_id));

create table if not exists public.purchase_items (
  id          uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  item_id     uuid references public.menu_items(id) on delete set null,
  name        text not null,
  unit        text not null default 'nos',
  qty         numeric(14,3) not null check (qty > 0),
  unit_cost   numeric(12,2) not null check (unit_cost >= 0),
  tax_rate    numeric(5,2) not null default 0,
  line_total  numeric(12,2) generated always as (round(qty * unit_cost, 2)) stored
);
alter table public.purchase_items enable row level security;
drop policy if exists "staff read purchase items" on public.purchase_items;
create policy "staff read purchase items" on public.purchase_items for select using (is_staff(restaurant_id));

create table if not exists public.supplier_payments (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  supplier_id   uuid not null references public.suppliers(id) on delete cascade,
  purchase_id   uuid references public.purchases(id) on delete set null,
  amount        numeric(12,2) not null check (amount > 0),
  method        text not null default 'cash',
  note          text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
alter table public.supplier_payments enable row level security;
drop policy if exists "staff read supplier payments" on public.supplier_payments;
create policy "staff read supplier payments" on public.supplier_payments for select using (is_staff(restaurant_id));

-- ---------- Permission and feature ----------
alter table public.staff_members drop constraint if exists staff_perms_known;
alter table public.staff_members add constraint staff_perms_known check (perms <@ array['billing','settle','discount','cancel_bill','kitchen','shift','reports','menu','settings','customers','stock']);
alter table public.staff_invites drop constraint if exists staff_invites_perms_check;
alter table public.staff_invites add constraint staff_invites_perms_check check (perms <@ array['billing','settle','discount','cancel_bill','kitchen','shift','reports','menu','settings','customers','stock']);
update public.staff_members set perms = array_append(perms, 'stock')
 where role = 'manager' or (perms @> array['menu','settings'] and not perms @> array['stock']);

-- Shops get stock on by default; restaurants and salons can switch it on.
update public.restaurant_settings s
   set modules = s.modules || jsonb_build_object('stock', r.business_type = 'retail')
  from public.restaurants r
 where r.id = s.restaurant_id and not (s.modules ? 'stock');
update public.restaurants set allowed_modules = allowed_modules || '{"stock": true}'::jsonb
 where not (allowed_modules ? 'stock');
alter table public.restaurants alter column allowed_modules
  set default '{"dine_in": true, "tables": true, "kot": true, "kitchen": true, "delivery": true, "customers": true, "reports": true, "stock": true}'::jsonb;

create or replace function public.can(p_restaurant uuid, p_perm text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from staff_members s
      join restaurants r on r.id = s.restaurant_id
    where s.restaurant_id = p_restaurant
      and s.user_id = auth.uid()
      and s.active
      and (s.role = 'owner' or p_perm = any (s.perms))
      and (p_perm = 'reports' or (r.status <> 'suspended' and (r.valid_until is null or r.valid_until > now())))
      and (p_perm not in ('reports', 'customers', 'stock') or coalesce((r.allowed_modules ->> p_perm)::boolean, true))
  );
$$;

-- ---------- Change stock by hand (count, damage, opening) ----------
create or replace function public.adjust_stock(p_item uuid, p_change numeric, p_kind text, p_note text)
returns numeric
language plpgsql security definer set search_path = public
as $$
declare v_item menu_items%rowtype; v_new numeric;
begin
  select * into v_item from menu_items where id = p_item for update;
  if not found or not can(v_item.restaurant_id, 'stock') then raise exception 'You do not have permission to change stock'; end if;
  if p_kind not in ('opening', 'adjust') then raise exception 'Unknown stock change'; end if;
  if coalesce(p_change, 0) = 0 then raise exception 'Enter a quantity'; end if;
  if not v_item.allow_decimal and p_change <> trunc(p_change) then raise exception '% is counted in whole %s', v_item.name, v_item.unit; end if;
  update menu_items set stock_qty = stock_qty + round(p_change, 3), track_stock = true where id = p_item returning stock_qty into v_new;
  insert into stock_moves (restaurant_id, item_id, qty_change, kind, note)
  values (v_item.restaurant_id, p_item, round(p_change, 3), p_kind, nullif(trim(coalesce(p_note, '')), ''));
  return v_new;
end;
$$;

-- ---------- Purchase bill: stock goes up, supplier dues change ----------
-- p_items: [{"item_id": uuid, "qty": 10, "unit_cost": 318}]
create or replace function public.save_purchase(
  p_restaurant uuid, p_supplier uuid, p_bill_no text, p_bill_date date,
  p_items jsonb, p_paid numeric, p_method text, p_note text
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid; v_it jsonb; v_item menu_items%rowtype; v_qty numeric; v_cost numeric;
  v_sub numeric := 0; v_tax numeric := 0; v_total numeric; v_paid numeric; v_rate numeric;
begin
  if not can(p_restaurant, 'stock') then raise exception 'You do not have permission to enter purchases'; end if;
  if p_supplier is not null and not exists (select 1 from suppliers where id = p_supplier and restaurant_id = p_restaurant) then
    raise exception 'Supplier not found';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item'; end if;
  select gst_rate into v_rate from restaurant_settings where restaurant_id = p_restaurant;

  insert into purchases (restaurant_id, supplier_id, bill_no, bill_date, note)
  values (p_restaurant, p_supplier, nullif(trim(coalesce(p_bill_no, '')), ''), coalesce(p_bill_date, current_date), nullif(trim(coalesce(p_note, '')), ''))
  returning id into v_id;

  for v_it in select value from jsonb_array_elements(p_items) loop
    v_qty := round(coalesce((v_it ->> 'qty')::numeric, 0), 3);
    v_cost := round(coalesce((v_it ->> 'unit_cost')::numeric, 0), 2);
    continue when v_qty <= 0;
    if v_cost < 0 then raise exception 'Cost cannot be negative'; end if;
    select * into v_item from menu_items where id = (v_it ->> 'item_id')::uuid and restaurant_id = p_restaurant for update;
    if not found then raise exception 'An item was not found. Refresh and try again.'; end if;
    if not v_item.allow_decimal and v_qty <> trunc(v_qty) then raise exception '% is counted in whole %s', v_item.name, v_item.unit; end if;
    insert into purchase_items (purchase_id, restaurant_id, item_id, name, unit, qty, unit_cost, tax_rate)
    values (v_id, p_restaurant, v_item.id, v_item.name, v_item.unit, v_qty, v_cost, coalesce(v_item.tax_rate, v_rate, 0));
    update menu_items set stock_qty = stock_qty + v_qty, track_stock = true, cost_price = v_cost where id = v_item.id;
    insert into stock_moves (restaurant_id, item_id, qty_change, kind, ref_id)
    values (p_restaurant, v_item.id, v_qty, 'purchase', v_id);
    v_sub := v_sub + round(v_qty * v_cost, 2);
    v_tax := v_tax + round(v_qty * v_cost * coalesce(v_item.tax_rate, v_rate, 0) / 100, 2);
  end loop;
  if v_sub = 0 then raise exception 'Add at least one item with a quantity'; end if;

  v_total := v_sub + v_tax;
  v_paid := least(greatest(coalesce(p_paid, 0), 0), v_total);
  if p_supplier is null and v_paid < v_total then raise exception 'Choose a supplier to keep a balance due'; end if;
  update purchases set subtotal = v_sub, tax = v_tax, total = v_total, paid = v_paid where id = v_id;
  if v_paid > 0 and p_supplier is not null then
    insert into supplier_payments (restaurant_id, supplier_id, purchase_id, amount, method)
    values (p_restaurant, p_supplier, v_id, v_paid, coalesce(nullif(p_method, ''), 'cash'));
  end if;
  return v_id;
end;
$$;

-- ---------- Pay a supplier later ----------
create or replace function public.pay_supplier(p_supplier uuid, p_amount numeric, p_method text, p_note text)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_sup suppliers%rowtype;
begin
  select * into v_sup from suppliers where id = p_supplier;
  if not found or not can(v_sup.restaurant_id, 'stock') then raise exception 'You do not have permission to pay suppliers'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Enter an amount'; end if;
  insert into supplier_payments (restaurant_id, supplier_id, amount, method, note)
  values (v_sup.restaurant_id, p_supplier, round(p_amount, 2), coalesce(nullif(p_method, ''), 'cash'), nullif(trim(coalesce(p_note, '')), ''));
end;
$$;

-- What we owe each supplier: opening + purchases − everything paid.
create or replace function public.supplier_list(p_restaurant uuid)
returns table (id uuid, name text, phone text, gstin text, address text, opening_balance numeric,
               purchased numeric, paid numeric, balance numeric, last_purchase date)
language sql stable security definer set search_path = public
as $$
  select s.id, s.name, s.phone, s.gstin, s.address, s.opening_balance,
         coalesce((select sum(total) from purchases p where p.supplier_id = s.id), 0),
         coalesce((select sum(amount) from supplier_payments sp where sp.supplier_id = s.id), 0),
         s.opening_balance
           + coalesce((select sum(total) from purchases p where p.supplier_id = s.id), 0)
           - coalesce((select sum(amount) from supplier_payments sp where sp.supplier_id = s.id), 0),
         (select max(bill_date) from purchases p where p.supplier_id = s.id)
    from suppliers s
   where s.restaurant_id = p_restaurant and is_staff(p_restaurant)
   order by s.name;
$$;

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
  if not can(v_order.restaurant_id, 'settle') then raise exception 'You do not have permission to take payment'; end if;
  if coalesce(p_discount, 0) > 0 and not can(v_order.restaurant_id, 'discount') then
    raise exception 'You do not have permission to give a discount';
  end if;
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

  -- Take sold quantities out of stock for items that track stock.
  insert into stock_moves (restaurant_id, item_id, qty_change, kind, ref_id, created_by)
  select v_order.restaurant_id, oi.menu_item_id, -sum(oi.qty), 'sale', p_order_id, auth.uid()
    from order_items oi join menu_items m on m.id = oi.menu_item_id
   where oi.order_id = p_order_id and m.track_stock
   group by oi.menu_item_id;
  update menu_items m set stock_qty = m.stock_qty - s.q
    from (select menu_item_id, sum(qty) as q from order_items where order_id = p_order_id group by menu_item_id) s
   where m.id = s.menu_item_id and m.track_stock;
  return jsonb_build_object('order_id', p_order_id, 'total', v_order.total, 'paid', v_paid);
end;
$$;

revoke execute on function public.adjust_stock(uuid, numeric, text, text) from public, anon;
grant  execute on function public.adjust_stock(uuid, numeric, text, text) to authenticated;
revoke execute on function public.save_purchase(uuid, uuid, text, date, jsonb, numeric, text, text) from public, anon;
grant  execute on function public.save_purchase(uuid, uuid, text, date, jsonb, numeric, text, text) to authenticated;
revoke execute on function public.pay_supplier(uuid, numeric, text, text) from public, anon;
grant  execute on function public.pay_supplier(uuid, numeric, text, text) to authenticated;
revoke execute on function public.supplier_list(uuid) from public, anon;
grant  execute on function public.supplier_list(uuid) to authenticated;
