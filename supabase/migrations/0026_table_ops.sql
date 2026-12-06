-- Tables: move a bill to another table, join two bills, split a bill, reservations, and "to clean" after payment.

alter table public.dining_tables add column if not exists cleaning_since timestamptz;
alter table public.restaurant_settings add column if not exists table_cleaning boolean not null default false;

create table if not exists public.table_reservations (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id uuid references public.dining_tables(id) on delete set null,
  guest_name text not null check (length(trim(guest_name)) between 1 and 120),
  phone text,
  guests integer not null default 2 check (guests between 1 and 100),
  at timestamptz not null,
  note text not null default '',
  status text not null default 'booked' check (status in ('booked', 'seated', 'cancelled', 'no_show')),
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists table_reservations_at on public.table_reservations (restaurant_id, at);
alter table public.table_reservations enable row level security;
drop policy if exists "staff read reservations" on public.table_reservations;
create policy "staff read reservations" on public.table_reservations for select using (is_staff(restaurant_id));

-- A paid (or cancelled) dine-in bill leaves its table to clean, when the business wants that.
create or replace function public.table_after_order()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.table_id is null then return new; end if;
  if new.status in ('open', 'held') then
    update dining_tables set cleaning_since = null where id = new.table_id and cleaning_since is not null;
  elsif (tg_op = 'UPDATE' and old.status in ('open', 'held') and new.status in ('settled', 'cancelled'))
        and coalesce((select table_cleaning from restaurant_settings where restaurant_id = new.restaurant_id), false)
        and not exists (select 1 from orders o where o.table_id = new.table_id and o.id <> new.id and o.status in ('open', 'held')) then
    update dining_tables set cleaning_since = now() where id = new.table_id;
  end if;
  return new;
end;
$$;
drop trigger if exists z_table_after_order on public.orders;
create trigger z_table_after_order after insert or update of status, table_id on public.orders
  for each row execute function public.table_after_order();
revoke execute on function public.table_after_order() from public, anon, authenticated;

create or replace function public.set_table_clean(p_table uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_rid uuid;
begin
  select restaurant_id into v_rid from dining_tables where id = p_table;
  if v_rid is null or not can(v_rid, 'billing') then raise exception 'Table not found'; end if;
  update dining_tables set cleaning_since = null where id = p_table;
end;
$$;

-- Guests change tables: the bill and any food still coming go with them.
create or replace function public.move_table(p_order uuid, p_table uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare o orders%rowtype; v_code text; v_busy integer;
begin
  select * into o from orders where id = p_order for update;
  if not found or not can(o.restaurant_id, 'billing') then raise exception 'Bill not found'; end if;
  if o.status not in ('open', 'held') or o.order_type <> 'dine_in' then raise exception 'Only an unpaid dine-in bill can move'; end if;
  if o.table_id = p_table then return; end if;
  select code into v_code from dining_tables where id = p_table and restaurant_id = o.restaurant_id;
  if v_code is null then raise exception 'Table not found'; end if;
  select bill_no into v_busy from orders where table_id = p_table and status in ('open', 'held') and id <> o.id limit 1;
  if v_busy is not null then raise exception 'Table % has bill #%. Use Join bills to put them together.', v_code, v_busy; end if;
  update orders set table_id = p_table, updated_at = now() where id = o.id;
  update kot_tickets set label = 'Table ' || v_code, updated_at = now()
   where order_id = o.id and status in ('new', 'preparing', 'ready');
end;
$$;

-- Two bills become one: items, kitchen tickets and guests move into the bill that stays.
create or replace function public.join_bills(p_from uuid, p_into uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare a orders%rowtype; b orders%rowtype;
begin
  if p_from = p_into then raise exception 'Choose another bill'; end if;
  select * into a from orders where id = p_from for update;
  select * into b from orders where id = p_into for update;
  if a.id is null or b.id is null or a.restaurant_id <> b.restaurant_id or not can(a.restaurant_id, 'billing') then raise exception 'Bill not found'; end if;
  if a.status not in ('open', 'held') or b.status not in ('open', 'held') then raise exception 'Only unpaid bills can be joined'; end if;
  if a.stay_id is not null or b.stay_id is not null then raise exception 'Room bills cannot be joined here'; end if;
  update order_items set order_id = b.id where order_id = a.id;
  update kot_tickets set order_id = b.id,
         label = coalesce((select 'Table ' || code from dining_tables where id = b.table_id), label), updated_at = now()
   where order_id = a.id;
  update orders set guests = nullif(coalesce(b.guests, 0) + coalesce(a.guests, 0), 0),
         customer_id = coalesce(b.customer_id, a.customer_id), customer_name = coalesce(b.customer_name, a.customer_name),
         customer_phone = coalesce(b.customer_phone, a.customer_phone), bill_printed_at = null, updated_at = now()
   where id = b.id;
  update orders set status = 'cancelled', subtotal = 0, tax = 0, total = 0, service_charge = 0, municipality_fee = 0, delivery_tax = 0,
         order_note = trim(coalesce(order_note, '') || ' Joined into bill #' || b.bill_no), updated_at = now()
   where id = a.id;
  perform recalc_order(b.id);
end;
$$;

-- Part of a bill becomes its own bill on the same table, so each group pays for what it had.
create or replace function public.split_bill(p_order uuid, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare o orders%rowtype; n orders%rowtype; l jsonb; li order_items%rowtype; v_qty numeric; v_bill integer;
  v_sent numeric; v_move numeric; v_left integer; v_label text; v_out jsonb := '[]'::jsonb; v_in jsonb := '[]'::jsonb;
begin
  select * into o from orders where id = p_order for update;
  if not found or not can(o.restaurant_id, 'billing') then raise exception 'Bill not found'; end if;
  if o.status not in ('open', 'held') or o.stay_id is not null then raise exception 'Only an unpaid bill can be split'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Choose what goes on the new bill'; end if;

  update restaurants set bill_seq = bill_seq + 1 where id = o.restaurant_id returning bill_seq into v_bill;
  insert into orders (restaurant_id, bill_no, token_no, order_type, status, table_id, guests, price_level, created_by, order_note)
  values (o.restaurant_id, v_bill, next_token(o.restaurant_id), o.order_type, 'open', o.table_id, null, o.price_level, auth.uid(),
          'Split from bill #' || o.bill_no)
  returning * into n;

  for l in select value from jsonb_array_elements(p_lines) loop
    select * into li from order_items where id = (l ->> 'id')::uuid and order_id = o.id for update;
    if not found then raise exception 'An item was not found. Refresh and try again.'; end if;
    v_qty := round(coalesce((l ->> 'qty')::numeric, 0), 3);
    if v_qty <= 0 then continue; end if;
    if v_qty > li.qty then raise exception 'Only % of % on the bill', li.qty, li.name; end if;
    if v_qty = li.qty then
      update order_items set order_id = n.id where id = li.id;
    else
      update order_items set qty = qty - v_qty where id = li.id;
      insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note, unit, hsn, tax_rate, stylist_id, tax_category)
      values (n.id, li.restaurant_id, li.menu_item_id, li.name, li.unit_price, v_qty, li.note, li.unit, li.hsn, li.tax_rate, li.stylist_id, li.tax_category);
    end if;
    -- What the kitchen already has for this item moves with it, so neither bill sends a false cancel later.
    select coalesce(sum(case when k.kind = 'cancel' then -1 else 1 end * (e.v ->> 'qty')::numeric), 0) into v_sent
      from kot_tickets k cross join lateral jsonb_array_elements(k.items) e(v)
     where k.order_id = o.id and k.status <> 'cancelled'
       and (e.v ->> 'menu_item_id')::uuid is not distinct from li.menu_item_id and coalesce(e.v ->> 'note', '') = coalesce(li.note, '');
    v_move := least(v_qty, greatest(v_sent, 0));
    if v_move > 0 then
      v_out := v_out || jsonb_build_object('menu_item_id', li.menu_item_id, 'name', li.name, 'note', coalesce(li.note, ''), 'qty', v_move, 'unit', li.unit);
    end if;
  end loop;

  select count(*) into v_left from order_items where order_id = o.id;
  if v_left = 0 then raise exception 'Leave at least one item on the first bill'; end if;
  if not exists (select 1 from order_items where order_id = n.id) then raise exception 'Choose what goes on the new bill'; end if;

  if jsonb_array_length(v_out) > 0 then
    v_label := coalesce((select 'Table ' || code from dining_tables where id = o.table_id), 'Token ' || o.token_no);
    insert into kot_tickets (restaurant_id, order_id, label, items, kind, status, served_at)
    values (o.restaurant_id, o.id, v_label, v_out, 'cancel', 'served', now()),
           (o.restaurant_id, n.id, v_label, v_out, 'add', 'served', now());
  end if;
  update orders set bill_printed_at = null, updated_at = now() where id = o.id;
  perform recalc_order(o.id);
  perform recalc_order(n.id);
  return jsonb_build_object('id', n.id, 'bill_no', n.bill_no);
end;
$$;

create or replace function public.save_reservation(p_restaurant uuid, p_id uuid, p_info jsonb)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_id uuid := p_id; v_table uuid := nullif(p_info ->> 'table_id', '')::uuid; v_at timestamptz := (p_info ->> 'at')::timestamptz;
begin
  if not can(p_restaurant, 'billing') then raise exception 'You do not have permission to take bookings'; end if;
  if coalesce(trim(p_info ->> 'guest_name'), '') = '' then raise exception 'Enter the guest name'; end if;
  if v_at is null then raise exception 'Choose the time'; end if;
  if v_id is null and v_at < now() - interval '30 minutes' then raise exception 'That time has passed'; end if;
  if v_table is not null and not exists (select 1 from dining_tables where id = v_table and restaurant_id = p_restaurant) then raise exception 'Table not found'; end if;
  if v_table is not null and exists (select 1 from table_reservations r where r.table_id = v_table and r.status = 'booked'
         and r.id is distinct from v_id and abs(extract(epoch from (r.at - v_at))) < 5400) then
    raise exception 'This table is already booked within 90 minutes of that time';
  end if;
  if v_id is null then
    insert into table_reservations (restaurant_id, table_id, guest_name, phone, guests, at, note, created_by)
    values (p_restaurant, v_table, trim(p_info ->> 'guest_name'), nullif(trim(p_info ->> 'phone'), ''),
            coalesce((p_info ->> 'guests')::int, 2), v_at, coalesce(trim(p_info ->> 'note'), ''), auth.uid())
    returning id into v_id;
  else
    update table_reservations set table_id = v_table, guest_name = trim(p_info ->> 'guest_name'), phone = nullif(trim(p_info ->> 'phone'), ''),
           guests = coalesce((p_info ->> 'guests')::int, guests), at = v_at, note = coalesce(trim(p_info ->> 'note'), note)
     where id = v_id and restaurant_id = p_restaurant and status = 'booked';
    if not found then raise exception 'Booking not found'; end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.set_reservation_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_rid uuid;
begin
  select restaurant_id into v_rid from table_reservations where id = p_id;
  if v_rid is null or not can(v_rid, 'billing') then raise exception 'Booking not found'; end if;
  if p_status not in ('booked', 'seated', 'cancelled', 'no_show') then raise exception 'Unknown status'; end if;
  update table_reservations set status = p_status where id = p_id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['set_table_clean(uuid)', 'move_table(uuid, uuid)', 'join_bills(uuid, uuid)', 'split_bill(uuid, jsonb)',
                           'save_reservation(uuid, uuid, jsonb)', 'set_reservation_status(uuid, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end
$$;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'dining_tables') then
      alter publication supabase_realtime add table public.dining_tables;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'table_reservations') then
      alter publication supabase_realtime add table public.table_reservations;
    end if;
  end if;
end $$;
