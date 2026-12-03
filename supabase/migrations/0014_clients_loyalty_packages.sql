-- =====================================================================
-- Clients, loyalty points, packages and memberships
--  * customers: birthday, notes, tags (VIP…), points balance
--  * offers: packs (e.g. 5 haircuts) and memberships (e.g. 10% off a year).
--    Each offer has its own item on the bill, so selling one is a normal sale;
--    settling that bill gives the pack/membership to the client.
--  * settle_order takes p_benefits: use pack sessions, membership discount, points
--  * points are earned on every settled bill with a client
-- =====================================================================

alter table public.customers
  add column if not exists birthday date,
  add column if not exists notes text,
  add column if not exists tags text[] not null default '{}',
  add column if not exists points integer not null default 0 check (points >= 0);
alter table public.orders
  add column if not exists benefits jsonb;
alter table public.restaurant_settings
  add column if not exists loyalty jsonb not null
  default '{"on": false, "earn_per_100": 5, "point_value": 0.1, "min_redeem": 100, "max_pct": 20}'::jsonb;

create table if not exists public.offers (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  kind          text not null check (kind in ('pack', 'membership')),
  name          text not null check (length(trim(name)) between 1 and 60),
  price         numeric(12,2) not null check (price >= 0),
  valid_days    integer not null default 365 check (valid_days between 1 and 3650),
  menu_item_id  uuid references public.menu_items(id) on delete set null,  -- pack: which service
  sessions      integer check (sessions is null or sessions between 1 and 100),
  discount_pct  numeric(5,2) check (discount_pct is null or (discount_pct > 0 and discount_pct <= 100)),
  applies_to    text not null default 'services' check (applies_to in ('services', 'all')),
  sell_item_id  uuid references public.menu_items(id) on delete set null,  -- the item put on a bill to sell it
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);
create index if not exists offers_restaurant_idx on public.offers (restaurant_id);
create index if not exists offers_sell_item_idx on public.offers (sell_item_id);

create table if not exists public.client_offers (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  customer_id    uuid not null references public.customers(id) on delete cascade,
  offer_id       uuid references public.offers(id) on delete set null,
  kind           text not null check (kind in ('pack', 'membership')),
  name           text not null,
  menu_item_id   uuid references public.menu_items(id) on delete set null,
  sessions_total integer,
  sessions_left  integer check (sessions_left is null or sessions_left >= 0),
  discount_pct   numeric(5,2),
  applies_to     text not null default 'services',
  starts_on      date not null default current_date,
  expires_on     date,
  order_id       uuid references public.orders(id) on delete set null,
  status         text not null default 'active' check (status in ('active', 'used', 'cancelled')),
  created_at     timestamptz not null default now()
);
create index if not exists client_offers_customer_idx on public.client_offers (customer_id);

create table if not exists public.pack_uses (
  id              uuid primary key default gen_random_uuid(),
  restaurant_id   uuid not null references public.restaurants(id) on delete cascade,
  client_offer_id uuid not null references public.client_offers(id) on delete cascade,
  order_id        uuid references public.orders(id) on delete set null,
  order_item_id   uuid references public.order_items(id) on delete set null,
  sessions        integer not null check (sessions > 0),
  amount          numeric(12,2) not null,
  created_at      timestamptz not null default now()
);
create index if not exists pack_uses_offer_idx on public.pack_uses (client_offer_id);

create table if not exists public.loyalty_moves (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  customer_id   uuid not null references public.customers(id) on delete cascade,
  points        integer not null,
  kind          text not null check (kind in ('earn', 'redeem', 'adjust')),
  order_id      uuid references public.orders(id) on delete set null,
  note          text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists loyalty_moves_customer_idx on public.loyalty_moves (customer_id, created_at desc);

alter table public.offers enable row level security;
alter table public.client_offers enable row level security;
alter table public.pack_uses enable row level security;
alter table public.loyalty_moves enable row level security;
drop policy if exists "staff read offers" on public.offers;
create policy "staff read offers" on public.offers for select using (is_staff(restaurant_id));
drop policy if exists "staff read client offers" on public.client_offers;
create policy "staff read client offers" on public.client_offers for select using (is_staff(restaurant_id));
drop policy if exists "staff read pack uses" on public.pack_uses;
create policy "staff read pack uses" on public.pack_uses for select using (is_staff(restaurant_id));
drop policy if exists "staff read loyalty" on public.loyalty_moves;
create policy "staff read loyalty" on public.loyalty_moves for select using (is_staff(restaurant_id));

-- ---------- Feature switch ----------
update public.restaurant_settings s
   set modules = s.modules || jsonb_build_object('loyalty', r.business_type = 'salon')
  from public.restaurants r
 where r.id = s.restaurant_id and not (s.modules ? 'loyalty');
update public.restaurant_settings s
   set loyalty = s.loyalty || '{"on": true}'::jsonb
  from public.restaurants r
 where r.id = s.restaurant_id and r.business_type = 'salon';
update public.restaurants set allowed_modules = allowed_modules || '{"loyalty": true}'::jsonb
 where not (allowed_modules ? 'loyalty');
alter table public.restaurants alter column allowed_modules
  set default '{"dine_in": true, "tables": true, "kot": true, "kitchen": true, "delivery": true, "customers": true, "reports": true, "stock": true, "khata": true, "quotes": true, "returns": true, "appointments": true, "loyalty": true}'::jsonb;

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
      'loyalty',      v_type = 'salon')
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

-- ---------- Offers ----------
-- p_offer: {"kind","name","price","valid_days","menu_item_id","sessions","discount_pct","applies_to","active"}
create or replace function public.save_offer(p_restaurant uuid, p_id uuid, p_offer jsonb)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid := p_id; v_kind text; v_name text; v_price numeric; v_cat uuid; v_sell uuid; v_active boolean;
begin
  if not can(p_restaurant, 'menu') then raise exception 'You do not have permission to change offers'; end if;
  v_kind := p_offer ->> 'kind';
  if v_kind not in ('pack', 'membership') then raise exception 'Choose package or membership'; end if;
  v_name := nullif(trim(p_offer ->> 'name'), '');
  if v_name is null then raise exception 'Give the offer a name'; end if;
  v_price := round(coalesce((p_offer ->> 'price')::numeric, -1), 2);
  if v_price < 0 then raise exception 'Enter the price'; end if;
  v_active := coalesce((p_offer ->> 'active')::boolean, true);
  if v_kind = 'pack' then
    if nullif(p_offer ->> 'menu_item_id', '') is null
       or not exists (select 1 from menu_items where id = (p_offer ->> 'menu_item_id')::uuid and restaurant_id = p_restaurant) then
      raise exception 'Choose the service in the package';
    end if;
    if coalesce((p_offer ->> 'sessions')::integer, 0) < 1 then raise exception 'How many times can it be used?'; end if;
  else
    if coalesce((p_offer ->> 'discount_pct')::numeric, 0) <= 0 then raise exception 'Enter the member discount %%'; end if;
  end if;

  if v_id is null then
    insert into offers (restaurant_id, kind, name, price) values (p_restaurant, v_kind, v_name, v_price) returning id into v_id;
  elsif not exists (select 1 from offers where id = v_id and restaurant_id = p_restaurant) then
    raise exception 'Offer not found';
  end if;
  update offers set
    kind = v_kind, name = v_name, price = v_price,
    valid_days = greatest(coalesce((p_offer ->> 'valid_days')::integer, 365), 1),
    menu_item_id = case when v_kind = 'pack' then (p_offer ->> 'menu_item_id')::uuid end,
    sessions = case when v_kind = 'pack' then (p_offer ->> 'sessions')::integer end,
    discount_pct = case when v_kind = 'membership' then (p_offer ->> 'discount_pct')::numeric end,
    applies_to = coalesce(nullif(p_offer ->> 'applies_to', ''), 'services'),
    active = v_active
  where id = v_id
  returning sell_item_id into v_sell;

  -- The item used to sell it on a bill, in a "Packages" category.
  select id into v_cat from categories where restaurant_id = p_restaurant and name = 'Packages and memberships' limit 1;
  if v_cat is null then
    insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Packages and memberships', 999) returning id into v_cat;
  end if;
  if v_sell is null or not exists (select 1 from menu_items where id = v_sell) then
    insert into menu_items (restaurant_id, category_id, name, price, is_veg, is_available, sort, unit)
    values (p_restaurant, v_cat, v_name, v_price, true, v_active, 999, 'nos')
    returning id into v_sell;
    update offers set sell_item_id = v_sell where id = v_id;
  else
    update menu_items set name = v_name, price = v_price, is_available = v_active where id = v_sell;
  end if;
  return v_id;
end;
$$;

-- Give points by hand (+ or −).
create or replace function public.adjust_points(p_customer uuid, p_points integer, p_note text)
returns integer
language plpgsql security definer set search_path = public
as $$
declare c customers%rowtype;
begin
  select * into c from customers where id = p_customer for update;
  if not found or not can(c.restaurant_id, 'customers') then raise exception 'Client not found'; end if;
  if coalesce(p_points, 0) = 0 then raise exception 'Enter the points'; end if;
  if c.points + p_points < 0 then raise exception 'Only % points to take away', c.points; end if;
  update customers set points = points + p_points where id = p_customer;
  insert into loyalty_moves (restaurant_id, customer_id, points, kind, note)
  values (c.restaurant_id, p_customer, p_points, 'adjust', nullif(trim(coalesce(p_note, '')), ''));
  return c.points + p_points;
end;
$$;

-- Stop a pack or membership.
create or replace function public.cancel_client_offer(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare co client_offers%rowtype;
begin
  select * into co from client_offers where id = p_id for update;
  if not found or not can(co.restaurant_id, 'customers') then raise exception 'Not found'; end if;
  update client_offers set status = 'cancelled' where id = p_id;
end;
$$;

-- ---------- Settle with client benefits ----------
-- p_benefits: {"packs": [{"order_item_id","client_offer_id"}], "membership": client_offer_id, "points": 250}
drop function if exists public.settle_order(uuid, jsonb, numeric);
create or replace function public.settle_order(p_order_id uuid, p_payments jsonb, p_discount numeric default 0, p_benefits jsonb default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_order orders%rowtype;
  v_p     jsonb;
  v_amt   numeric;
  v_paid  numeric := 0;
  v_credit numeric;
  v_cust  customers%rowtype;
  oi      order_items%rowtype;
  co      client_offers%rowtype;
  v_loy   jsonb;
  v_use   integer;
  v_cov   jsonb := '{}';
  v_pack  numeric := 0;
  v_mem   numeric := 0;
  v_memname text;
  v_pts   integer := 0;
  v_ptval numeric := 0;
  v_cap   numeric;
  v_earn  integer := 0;
  v_base  numeric;
  v_sold  integer := 0;
  r       record;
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
  select loyalty into v_loy from restaurant_settings where restaurant_id = v_order.restaurant_id;

  -- Client benefits
  if p_benefits is not null and (jsonb_array_length(coalesce(p_benefits -> 'packs', '[]')) > 0
       or nullif(p_benefits ->> 'membership', '') is not null or coalesce((p_benefits ->> 'points')::integer, 0) > 0) then
    if v_order.customer_id is null then raise exception 'Add the client''s phone number to the bill first'; end if;

    for v_p in select value from jsonb_array_elements(coalesce(p_benefits -> 'packs', '[]')) loop
      select * into oi from order_items where id = (v_p ->> 'order_item_id')::uuid and order_id = p_order_id;
      if not found then raise exception 'That service is not on this bill'; end if;
      select * into co from client_offers
       where id = (v_p ->> 'client_offer_id')::uuid and customer_id = v_order.customer_id and kind = 'pack'
         and status = 'active' and (expires_on is null or expires_on >= current_date)
       for update;
      if not found or co.menu_item_id is distinct from oi.menu_item_id then raise exception 'That package cannot be used for %', oi.name; end if;
      v_use := least(floor(oi.qty)::integer, co.sessions_left);
      continue when v_use <= 0;
      v_amt := round(oi.unit_price * v_use, 2);
      update client_offers set sessions_left = sessions_left - v_use,
             status = case when sessions_left - v_use = 0 then 'used' else status end
       where id = co.id;
      insert into pack_uses (restaurant_id, client_offer_id, order_id, order_item_id, sessions, amount)
      values (v_order.restaurant_id, co.id, p_order_id, oi.id, v_use, v_amt);
      v_cov := v_cov || jsonb_build_object(oi.id::text, coalesce((v_cov ->> oi.id::text)::numeric, 0) + v_amt);
      v_pack := v_pack + v_amt;
    end loop;

    if nullif(p_benefits ->> 'membership', '') is not null then
      select * into co from client_offers
       where id = (p_benefits ->> 'membership')::uuid and customer_id = v_order.customer_id and kind = 'membership'
         and status = 'active' and (expires_on is null or expires_on >= current_date);
      if not found then raise exception 'This membership is not active'; end if;
      select coalesce(sum(x.line_total - coalesce((v_cov ->> x.id::text)::numeric, 0)), 0) into v_base
        from order_items x left join menu_items m on m.id = x.menu_item_id
       where x.order_id = p_order_id
         and (co.applies_to = 'all' or m.duration_min is not null)
         and not exists (select 1 from offers f where f.sell_item_id = x.menu_item_id);
      v_mem := round(v_base * co.discount_pct / 100, 2);
      v_memname := co.name;
    end if;

    v_pts := coalesce((p_benefits ->> 'points')::integer, 0);
    if v_pts > 0 then
      if not coalesce((v_loy ->> 'on')::boolean, false) then raise exception 'Loyalty points are off'; end if;
      select * into v_cust from customers where id = v_order.customer_id for update;
      if v_pts > v_cust.points then raise exception 'Only % points available', v_cust.points; end if;
      if v_pts < coalesce((v_loy ->> 'min_redeem')::integer, 0) then
        raise exception 'At least % points are needed to use them', (v_loy ->> 'min_redeem');
      end if;
      v_ptval := round(v_pts * coalesce((v_loy ->> 'point_value')::numeric, 0), 2);
      v_cap := round(greatest(v_order.subtotal - v_pack - v_mem - coalesce(p_discount, 0), 0) * coalesce((v_loy ->> 'max_pct')::numeric, 100) / 100, 2);
      if v_ptval > v_cap + 0.009 then raise exception 'Points can cover at most % on this bill', v_cap; end if;
      update customers set points = points - v_pts where id = v_order.customer_id;
      insert into loyalty_moves (restaurant_id, customer_id, points, kind, order_id, note)
      values (v_order.restaurant_id, v_order.customer_id, -v_pts, 'redeem', p_order_id, 'Used on bill #' || v_order.bill_no);
    end if;
  end if;

  if coalesce(p_discount, 0) + v_pack + v_mem + v_ptval > v_order.subtotal + 0.009 then
    raise exception 'Discounts are more than the bill';
  end if;
  update orders set discount = coalesce(p_discount, 0) + v_pack + v_mem + v_ptval,
         benefits = case when v_pack + v_mem + v_ptval > 0 then jsonb_build_object(
           'packs', v_pack, 'membership', v_mem, 'membership_name', v_memname, 'points', v_pts, 'points_value', v_ptval,
           'manual', coalesce(p_discount, 0)) end
   where id = p_order_id;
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

  -- Anything on credit goes to the customer's khata, within their limit.
  select coalesce(sum(amount), 0) into v_credit from payments where order_id = p_order_id and method = 'credit';
  if v_credit > 0 then
    if v_order.customer_id is null then
      raise exception 'Add the customer''s phone number to the bill before giving credit';
    end if;
    select * into v_cust from customers where id = v_order.customer_id;
    if v_cust.credit_limit is not null
       and customer_balance(v_cust.id) + v_credit > v_cust.credit_limit + 0.009 then
      raise exception 'Credit limit of % crossed for %. Balance would be %.',
        v_cust.credit_limit, coalesce(v_cust.name, v_cust.phone), customer_balance(v_cust.id) + v_credit;
    end if;
  end if;

  -- Packages and memberships sold on this bill go to the client.
  for r in select x.qty, f.* from order_items x join offers f on f.sell_item_id = x.menu_item_id where x.order_id = p_order_id loop
    if v_order.customer_id is null then
      raise exception 'Add the client''s phone number to the bill to sell %', r.name;
    end if;
    for i in 1 .. greatest(floor(r.qty)::integer, 1) loop
      insert into client_offers (restaurant_id, customer_id, offer_id, kind, name, menu_item_id, sessions_total, sessions_left,
                                 discount_pct, applies_to, expires_on, order_id)
      values (v_order.restaurant_id, v_order.customer_id, r.id, r.kind, r.name, r.menu_item_id, r.sessions, r.sessions,
              r.discount_pct, r.applies_to, current_date + r.valid_days, p_order_id);
      v_sold := v_sold + 1;
    end loop;
  end loop;

  -- Earn points on what was paid.
  if v_order.customer_id is not null and coalesce((v_loy ->> 'on')::boolean, false) then
    v_earn := floor(v_order.total / 100 * coalesce((v_loy ->> 'earn_per_100')::numeric, 0))::integer;
    if v_earn > 0 then
      update customers set points = points + v_earn where id = v_order.customer_id;
      insert into loyalty_moves (restaurant_id, customer_id, points, kind, order_id, note)
      values (v_order.restaurant_id, v_order.customer_id, v_earn, 'earn', p_order_id, 'Bill #' || v_order.bill_no);
    end if;
  end if;
  if v_earn > 0 then
    update orders set benefits = coalesce(benefits, '{}'::jsonb) || jsonb_build_object('earned', v_earn) where id = p_order_id;
  end if;

  update orders set status = 'settled', settled_at = now(), updated_at = now() where id = p_order_id;

  -- Take sold quantities out of stock for items that track stock.
  insert into stock_moves (restaurant_id, item_id, qty_change, kind, ref_id, created_by)
  select v_order.restaurant_id, x.menu_item_id, -sum(x.qty), 'sale', p_order_id, auth.uid()
    from order_items x join menu_items m on m.id = x.menu_item_id
   where x.order_id = p_order_id and m.track_stock
   group by x.menu_item_id;
  update menu_items m set stock_qty = m.stock_qty - s.q
    from (select menu_item_id, sum(qty) as q from order_items where order_id = p_order_id group by menu_item_id) s
   where m.id = s.menu_item_id and m.track_stock;
  return jsonb_build_object('order_id', p_order_id, 'total', v_order.total, 'paid', v_paid, 'earned', v_earn, 'sold', v_sold);
end;
$$;

revoke execute on function public.settle_order(uuid, jsonb, numeric, jsonb) from public, anon;
grant  execute on function public.settle_order(uuid, jsonb, numeric, jsonb) to authenticated;
revoke execute on function public.save_offer(uuid, uuid, jsonb) from public, anon;
grant  execute on function public.save_offer(uuid, uuid, jsonb) to authenticated;
revoke execute on function public.adjust_points(uuid, integer, text) from public, anon;
grant  execute on function public.adjust_points(uuid, integer, text) to authenticated;
revoke execute on function public.cancel_client_offer(uuid) from public, anon;
grant  execute on function public.cancel_client_offer(uuid) to authenticated;
