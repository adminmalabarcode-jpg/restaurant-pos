-- =====================================================================
-- Phase 3: kitchen display
--  * KOT tickets are "add" or "cancel" (items reduced after sending)
--  * status timestamps, set_kot_status() for the kitchen screen
--  * cancelling a bill tells the kitchen
--  * setting to keep or stop printing paper KOT slips
-- =====================================================================

alter table public.kot_tickets
  add column if not exists kind text not null default 'add' check (kind in ('add', 'cancel')),
  add column if not exists started_at timestamptz,
  add column if not exists ready_at   timestamptz,
  add column if not exists served_at  timestamptz;

alter table public.restaurant_settings
  add column if not exists print_kot boolean not null default true;

create index if not exists kot_tickets_order_idx on public.kot_tickets (order_id);

-- Tickets change only through set_kot_status from now on.
drop policy if exists "staff update kots" on public.kot_tickets;

create or replace function public.set_kot_status(p_kot_id uuid, p_status public.kot_status)
returns void
language plpgsql security definer set search_path = public
as $$
declare k kot_tickets%rowtype;
begin
  select * into k from kot_tickets where id = p_kot_id for update;
  if not found or not is_staff(k.restaurant_id) then raise exception 'Ticket not found'; end if;
  if k.status = 'cancelled' then raise exception 'This ticket was cancelled'; end if;
  if p_status not in ('new', 'preparing', 'ready', 'served') then raise exception 'Invalid status'; end if;
  update kot_tickets set
    status     = p_status,
    started_at = case when p_status = 'preparing' then coalesce(started_at, now()) else started_at end,
    ready_at   = case when p_status = 'ready'     then now() else ready_at end,
    served_at  = case when p_status = 'served'    then now() else served_at end,
    updated_at = now()
  where id = p_kot_id;
end;
$$;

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
    -- Compare what the bill has now with what the kitchen has been told so far
    -- (add tickets minus cancel tickets). More → an "add" KOT. Less → a "cancel" KOT.
    with cur as (
      select menu_item_id, name, note, sum(qty) as q
        from order_items where order_id = v_order.id
       group by menu_item_id, name, note
    ), sent as (
      select (e.v ->> 'menu_item_id')::uuid as menu_item_id,
             coalesce(e.v ->> 'note', '') as note,
             max(e.v ->> 'name') as name,
             sum(case when k.kind = 'cancel' then -1 else 1 end * (e.v ->> 'qty')::integer) as q
        from kot_tickets k
        cross join lateral jsonb_array_elements(k.items) as e(v)
       where k.order_id = v_order.id and k.status <> 'cancelled'
       group by 1, 2
    ), diff as (
      select coalesce(c.menu_item_id, s.menu_item_id) as menu_item_id,
             coalesce(c.name, s.name) as name,
             coalesce(c.note, s.note) as note,
             coalesce(c.q, 0) - coalesce(s.q, 0) as d
        from cur c
        full join sent s on s.menu_item_id = c.menu_item_id and s.note = c.note
    )
    select coalesce(jsonb_agg(jsonb_build_object('menu_item_id', menu_item_id, 'name', name, 'note', note, 'qty', d))
                    filter (where d > 0), '[]'::jsonb),
           coalesce(jsonb_agg(jsonb_build_object('menu_item_id', menu_item_id, 'name', name, 'note', note, 'qty', -d))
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
             sum(case when k.kind = 'cancel' then -1 else 1 end * (e.v ->> 'qty')::integer) as q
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

revoke execute on function public.set_kot_status(uuid, public.kot_status) from public, anon;
grant  execute on function public.set_kot_status(uuid, public.kot_status) to authenticated;
revoke execute on function public.save_order(uuid, uuid, public.order_type, uuid, jsonb, text, jsonb, public.order_status, boolean) from public, anon;
grant  execute on function public.save_order(uuid, uuid, public.order_type, uuid, jsonb, text, jsonb, public.order_status, boolean) to authenticated;
revoke execute on function public.cancel_order(uuid) from public, anon;
grant  execute on function public.cancel_order(uuid) to authenticated;
