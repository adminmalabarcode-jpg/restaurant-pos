-- =====================================================================
-- Staff logins with permissions
--  * Each staff member has a job title (Cashier, Waiter, Stylist, Store keeper…)
--    and a list of permissions. The owner can do everything.
--  * The owner invites staff by email. When that person signs in (or signs up)
--    with the same email, they join the business automatically.
--  * Money actions check permissions on the server, not just in the app.
-- =====================================================================

alter table public.staff_members
  add column if not exists email  text,
  add column if not exists title  text,
  add column if not exists perms  text[] not null default '{}',
  add column if not exists active boolean not null default true;

alter table public.staff_members add constraint staff_perms_known
  check (perms <@ array['billing','settle','discount','cancel_bill','kitchen','shift','reports','menu','settings','customers']);

-- Fill in email, title and permissions for existing staff from their old role.
update public.staff_members s set email = lower(u.email) from auth.users u where u.id = s.user_id and s.email is null;
update public.staff_members set
  title = coalesce(title, initcap(role::text)),
  perms = case role
    when 'owner'   then array['billing','settle','discount','cancel_bill','kitchen','shift','reports','menu','settings','customers']
    when 'manager' then array['billing','settle','discount','cancel_bill','kitchen','shift','reports','menu','settings','customers']
    when 'cashier' then array['billing','settle','shift','customers']
    when 'waiter'  then array['billing']
    when 'kitchen' then array['kitchen']
  end
 where perms = '{}';

-- Anyone in the team, and still active.
create or replace function public.is_staff(p_restaurant uuid, p_roles public.staff_role[] default null)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from staff_members s
    where s.restaurant_id = p_restaurant
      and s.user_id = auth.uid()
      and s.active
      and (p_roles is null or s.role = any (p_roles))
  );
$$;

-- Is the signed-in person allowed to do this? The owner always is.
create or replace function public.can(p_restaurant uuid, p_perm text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from staff_members s
    where s.restaurant_id = p_restaurant
      and s.user_id = auth.uid()
      and s.active
      and (s.role = 'owner' or p_perm = any (s.perms))
  );
$$;
revoke execute on function public.can(uuid, text) from public, anon;
grant  execute on function public.can(uuid, text) to authenticated;

-- A business must always keep at least one active owner.
create or replace function public.keep_an_owner()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (
    select 1 from staff_members
     where restaurant_id = old.restaurant_id and role = 'owner' and active
  ) and exists (select 1 from restaurants where id = old.restaurant_id) then
    raise exception 'The business needs at least one owner';
  end if;
  return null;
end;
$$;
drop trigger if exists keep_an_owner on public.staff_members;
create constraint trigger keep_an_owner
  after update or delete on public.staff_members
  deferrable initially deferred
  for each row when (old.role = 'owner')
  execute function public.keep_an_owner();
revoke execute on function public.keep_an_owner() from public, anon, authenticated;

-- ---------- Invites ----------
create table if not exists public.staff_invites (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  email          text not null check (email = lower(email) and email like '%@%'),
  display_name   text,
  title          text,
  perms          text[] not null default '{}' check (perms <@ array['billing','settle','discount','cancel_bill','kitchen','shift','reports','menu','settings','customers']),
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  unique (restaurant_id, email)
);
alter table public.staff_invites enable row level security;
create policy "owners manage invites" on public.staff_invites for all
  using (is_staff(restaurant_id, array['owner']::staff_role[]))
  with check (is_staff(restaurant_id, array['owner']::staff_role[]));

-- Called by the app after sign-in: joins every business that invited this email.
create or replace function public.accept_invites()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_email text;
  v_n integer := 0;
  i staff_invites%rowtype;
begin
  if auth.uid() is null then return 0; end if;
  select lower(email) into v_email from auth.users where id = auth.uid();
  if v_email is null then return 0; end if;
  for i in select * from staff_invites where email = v_email loop
    insert into staff_members (restaurant_id, user_id, role, email, display_name, title, perms)
    values (i.restaurant_id, auth.uid(), 'cashier', v_email, i.display_name, i.title, i.perms)
    on conflict (restaurant_id, user_id) do nothing;
    delete from staff_invites where id = i.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.accept_invites() from public, anon;
grant  execute on function public.accept_invites() to authenticated;

-- ---------- Table access by permission ----------
drop policy if exists "managers update restaurant" on public.restaurants;
create policy "settings update restaurant" on public.restaurants for update using (can(id, 'settings'));

drop policy if exists "managers update settings" on public.restaurant_settings;
create policy "settings update settings" on public.restaurant_settings for update using (can(restaurant_id, 'settings'));

drop policy if exists "managers write categories" on public.categories;
create policy "menu write categories" on public.categories for all
  using (can(restaurant_id, 'menu')) with check (can(restaurant_id, 'menu'));

drop policy if exists "managers write menu" on public.menu_items;
create policy "menu write items" on public.menu_items for all
  using (can(restaurant_id, 'menu')) with check (can(restaurant_id, 'menu'));

drop policy if exists "managers write areas" on public.dining_areas;
create policy "settings write areas" on public.dining_areas for all
  using (can(restaurant_id, 'settings')) with check (can(restaurant_id, 'settings'));

drop policy if exists "managers write tables" on public.dining_tables;
create policy "settings write tables" on public.dining_tables for all
  using (can(restaurant_id, 'settings')) with check (can(restaurant_id, 'settings'));

drop policy if exists "managers delete customers" on public.customers;
create policy "customers delete" on public.customers for delete using (can(restaurant_id, 'customers'));
drop policy if exists "staff edit customers" on public.customers;
create policy "customers edit" on public.customers for update using (can(restaurant_id, 'customers'));

drop policy if exists "managers upload dish photos" on storage.objects;
drop policy if exists "managers update dish photos" on storage.objects;
drop policy if exists "managers delete dish photos" on storage.objects;
create policy "menu upload photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'menu-images' and can(((storage.foldername(name))[1])::uuid, 'menu'));
create policy "menu update photos" on storage.objects for update to authenticated
  using (bucket_id = 'menu-images' and can(((storage.foldername(name))[1])::uuid, 'menu'));
create policy "menu delete photos" on storage.objects for delete to authenticated
  using (bucket_id = 'menu-images' and can(((storage.foldername(name))[1])::uuid, 'menu'));

-- ---------- Money and shift functions check permissions ----------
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
  if not can(p_restaurant, 'billing') then raise exception 'You do not have permission to make bills'; end if;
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
  return jsonb_build_object('order_id', p_order_id, 'total', v_order.total, 'paid', v_paid);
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
  if not found or not can(v_order.restaurant_id, 'cancel_bill') then
    raise exception 'You do not have permission to cancel bills';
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

create or replace function public.open_shift(p_restaurant uuid, p_opening_cash numeric)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid;
begin
  if not can(p_restaurant, 'shift') then raise exception 'You do not have permission to open a cash shift'; end if;
  if coalesce(p_opening_cash, -1) < 0 then raise exception 'Enter the cash in the drawer (0 or more)'; end if;
  if exists (select 1 from shifts where restaurant_id = p_restaurant and status = 'open') then
    raise exception 'A shift is already open. Close it first.';
  end if;
  insert into shifts (restaurant_id, opened_by, opening_cash)
  values (p_restaurant, auth.uid(), round(p_opening_cash, 2))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.add_cash_movement(p_shift uuid, p_kind text, p_amount numeric, p_reason text)
returns void
language plpgsql security definer set search_path = public
as $$
declare s shifts%rowtype;
begin
  select * into s from shifts where id = p_shift;
  if not found or not is_staff(s.restaurant_id) then raise exception 'Shift not found'; end if;
  if not can(s.restaurant_id, 'shift') then raise exception 'You do not have permission to handle the cash shift'; end if;
  if s.status <> 'open' then raise exception 'This shift is closed'; end if;
  if p_kind not in ('in', 'out') then raise exception 'Choose cash in or cash out'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Enter an amount'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Enter a reason'; end if;
  insert into cash_movements (restaurant_id, shift_id, kind, amount, reason, created_by)
  values (s.restaurant_id, p_shift, p_kind, round(p_amount, 2), trim(p_reason), auth.uid());
end;
$$;

create or replace function public.close_shift(p_shift uuid, p_counted_cash numeric, p_note text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  s     shifts%rowtype;
  v_sum jsonb;
  v_exp numeric;
begin
  select * into s from shifts where id = p_shift for update;
  if not found or not is_staff(s.restaurant_id) then raise exception 'Shift not found'; end if;
  if not can(s.restaurant_id, 'shift') then raise exception 'You do not have permission to handle the cash shift'; end if;
  if s.status <> 'open' then raise exception 'This shift is already closed'; end if;
  if coalesce(p_counted_cash, -1) < 0 then raise exception 'Enter the cash you counted (0 or more)'; end if;

  update shifts set closed_at = now() where id = p_shift;
  v_sum := shift_summary(p_shift);
  v_exp := (v_sum ->> 'expected_cash')::numeric;

  update shifts set
    status        = 'closed',
    closed_by     = auth.uid(),
    expected_cash = v_exp,
    counted_cash  = round(p_counted_cash, 2),
    difference    = round(p_counted_cash - v_exp, 2),
    note          = nullif(trim(coalesce(p_note, '')), '')
  where id = p_shift;

  v_sum := shift_summary(p_shift);
  update shifts set summary = v_sum where id = p_shift;
  return v_sum;
end;
$$;

create or replace function public.day_report(p_restaurant uuid, p_day date)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_tz     text;
  v_from   timestamptz;
  v_to     timestamptz;
  v_tot    jsonb;
  v_pay    jsonb;
  v_types  jsonb;
  v_items  jsonb;
  v_hours  jsonb;
  v_cancel jsonb;
  v_open   jsonb;
  v_shifts jsonb;
begin
  if not can(p_restaurant, 'reports') then
    raise exception 'You do not have permission to see reports';
  end if;
  select time_zone into v_tz from restaurants where id = p_restaurant;
  v_from := (p_day::timestamp) at time zone v_tz;
  v_to   := ((p_day + 1)::timestamp) at time zone v_tz;

  select jsonb_build_object(
           'bills',        count(*),
           'subtotal',     coalesce(sum(subtotal), 0),
           'discount',     coalesce(sum(discount), 0),
           'tax',          coalesce(sum(tax), 0),
           'delivery_fee', coalesce(sum(delivery_fee), 0),
           'total',        coalesce(sum(total), 0),
           'avg_bill',     coalesce(round(avg(total), 2), 0),
           'guests',       coalesce(sum(guests), 0))
    into v_tot
    from orders
   where restaurant_id = p_restaurant and status = 'settled' and settled_at >= v_from and settled_at < v_to;

  select coalesce(jsonb_object_agg(method, amt), '{}'::jsonb) into v_pay
    from (select p.method::text as method, sum(p.amount) as amt
            from payments p join orders o on o.id = p.order_id
           where p.restaurant_id = p_restaurant and o.status = 'settled'
             and o.settled_at >= v_from and o.settled_at < v_to
           group by 1) x;

  select coalesce(jsonb_object_agg(order_type, jsonb_build_object('bills', n, 'total', amt)), '{}'::jsonb) into v_types
    from (select order_type::text, count(*) as n, sum(total) as amt
            from orders
           where restaurant_id = p_restaurant and status = 'settled' and settled_at >= v_from and settled_at < v_to
           group by 1) x;

  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'amount', amt) order by qty desc, amt desc), '[]'::jsonb)
    into v_items
    from (select i.name, sum(i.qty) as qty, sum(i.line_total) as amt
            from order_items i join orders o on o.id = i.order_id
           where o.restaurant_id = p_restaurant and o.status = 'settled'
             and o.settled_at >= v_from and o.settled_at < v_to
           group by i.name
           order by 2 desc, 3 desc
           limit 15) x;

  select coalesce(jsonb_agg(jsonb_build_object('hour', h, 'bills', n, 'total', amt) order by h), '[]'::jsonb)
    into v_hours
    from (select extract(hour from settled_at at time zone v_tz)::int as h, count(*) as n, sum(total) as amt
            from orders
           where restaurant_id = p_restaurant and status = 'settled' and settled_at >= v_from and settled_at < v_to
           group by 1) x;

  select jsonb_build_object('bills', count(*), 'total', coalesce(sum(total), 0)) into v_cancel
    from orders
   where restaurant_id = p_restaurant and status = 'cancelled' and updated_at >= v_from and updated_at < v_to;

  select jsonb_build_object('bills', count(*), 'total', coalesce(sum(total), 0)) into v_open
    from orders where restaurant_id = p_restaurant and status in ('open', 'held');

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'status', status, 'opened_at', opened_at, 'closed_at', closed_at,
           'opening_cash', opening_cash, 'expected_cash', expected_cash,
           'counted_cash', counted_cash, 'difference', difference) order by opened_at), '[]'::jsonb)
    into v_shifts
    from shifts
   where restaurant_id = p_restaurant and opened_at < v_to and coalesce(closed_at, now()) >= v_from;

  return jsonb_build_object(
    'day', p_day,
    'totals', v_tot,
    'payments', v_pay,
    'order_types', v_types,
    'top_items', v_items,
    'hours', v_hours,
    'cancelled', v_cancel,
    'open_now', v_open,
    'shifts', v_shifts
  );
end;
$$;

create or replace function public.day_bills(p_restaurant uuid, p_day date)
returns table (
  bill_no integer, settled_at timestamptz, order_type text, table_code text,
  subtotal numeric, discount numeric, tax numeric, delivery_fee numeric, total numeric, paid_by text
)
language plpgsql stable security definer set search_path = public
as $$
declare v_tz text; v_from timestamptz; v_to timestamptz;
begin
  if not can(p_restaurant, 'reports') then
    raise exception 'You do not have permission to see reports';
  end if;
  select time_zone into v_tz from restaurants where id = p_restaurant;
  v_from := (p_day::timestamp) at time zone v_tz;
  v_to   := ((p_day + 1)::timestamp) at time zone v_tz;
  return query
    select o.bill_no, o.settled_at, o.order_type::text, t.code,
           o.subtotal, o.discount, o.tax, o.delivery_fee, o.total,
           (select string_agg(p.method::text || ' ' || p.amount::text, ', ' order by p.created_at)
              from payments p where p.order_id = o.id)
      from orders o left join dining_tables t on t.id = o.table_id
     where o.restaurant_id = p_restaurant and o.status = 'settled'
       and o.settled_at >= v_from and o.settled_at < v_to
     order by o.settled_at;
end;
$$;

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
  insert into staff_members (restaurant_id, user_id, role, email, title)
  values (v_id, auth.uid(), 'owner', (select lower(email) from auth.users where id = auth.uid()), 'Owner');
  if p_with_sample then
    if p_business_type = 'restaurant' then perform seed_sample_menu(v_id);
    elsif p_business_type = 'retail' then perform seed_sample_retail(v_id);
    else perform seed_sample_salon(v_id);
    end if;
  end if;
  return v_id;
end;
$$;
