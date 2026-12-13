-- QR table ordering: a guest scans the code on the table, sees the menu, orders from the phone.
-- Phase 1: "order now, pay at the counter" (the waiter accepts, or orders go straight to the kitchen),
-- "Call waiter", and the guest's order status with a "food is ready" moment.
-- Pay-first online (each restaurant's own Razorpay) comes in the next migration; the setting already allows for it.

-- ---------- What Control Center can allow ----------
insert into public.feature_catalog (key, label, hint, grp, sort) values
  ('qr_order', 'QR table ordering', 'Guests order from their table by scanning a code', 'Selling', 6),
  ('qr_pay', 'Online payment at the table', 'Guests pay first by UPI or card, into the restaurant''s own Razorpay', 'Selling', 7)
on conflict (key) do nothing;
insert into public.type_features (business_type, key, state)
select t, k, case when t = 'restaurant' then 'opt' else 'no' end
  from unnest(array['restaurant', 'retail', 'salon', 'lodge', 'clinic']) t, unnest(array['qr_order', 'qr_pay']) k
on conflict do nothing;

-- ---------- Owner's choice ----------
-- mode: off | counter | first | choice. confirm: waiter accepts pay-at-counter orders before the kitchen sees them.
alter table public.restaurant_settings
  add column if not exists qr jsonb not null default '{"mode":"off","confirm":true,"call_waiter":true}'::jsonb;

-- ---------- Guest orders waiting for staff, and calls ----------
create table if not exists public.qr_orders (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id      uuid not null references public.dining_tables(id) on delete cascade,
  guest_key     text not null unique,
  status        text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  items         jsonb not null,
  note          text not null default '',
  guest_name    text not null default '',
  total         numeric(12,2) not null default 0,
  pay           text not null default 'counter' check (pay in ('counter', 'online')),
  order_id      uuid references public.orders(id) on delete set null,
  kot_id        uuid references public.kot_tickets(id) on delete set null,
  reject_reason text not null default '',
  created_at    timestamptz not null default now(),
  decided_at    timestamptz,
  decided_by    uuid
);
create index if not exists qr_orders_rid_idx on public.qr_orders (restaurant_id, status, created_at desc);
create index if not exists qr_orders_table_idx on public.qr_orders (table_id, created_at desc);
alter table public.qr_orders enable row level security;
drop policy if exists "staff read qr orders" on public.qr_orders;
create policy "staff read qr orders" on public.qr_orders for select to authenticated using (is_staff(restaurant_id));

create table if not exists public.qr_calls (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id      uuid not null references public.dining_tables(id) on delete cascade,
  created_at    timestamptz not null default now(),
  done_at       timestamptz,
  done_by       uuid
);
create index if not exists qr_calls_rid_idx on public.qr_calls (restaurant_id, done_at, created_at desc);
alter table public.qr_calls enable row level security;
drop policy if exists "staff read qr calls" on public.qr_calls;
create policy "staff read qr calls" on public.qr_calls for select to authenticated using (is_staff(restaurant_id));

do $$ begin alter publication supabase_realtime add table public.qr_orders; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.qr_calls; exception when others then null; end $$;

-- ---------- The table behind a code, if ordering is open ----------
create or replace function public.qr_table(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('table_id', t.id, 'code', t.code, 'restaurant_id', r.id,
                            'mode', coalesce(s.qr ->> 'mode', 'off'),
                            'confirm', coalesce((s.qr ->> 'confirm')::boolean, true),
                            'call_waiter', coalesce((s.qr ->> 'call_waiter')::boolean, true))
    from dining_tables t
    join restaurants r on r.id = t.restaurant_id
    left join restaurant_settings s on s.restaurant_id = r.id
   where t.qr_token = p_token
     and length(coalesce(p_token, '')) >= 16
     and r.status <> 'suspended' and (r.valid_until is null or r.valid_until > now())
     and coalesce((r.allowed_modules ->> 'qr_order')::boolean, false)
     and coalesce(s.qr ->> 'mode', 'off') <> 'off';
$$;
revoke execute on function public.qr_table(text) from public, anon, authenticated;

-- ---------- Guest: the menu ----------
create or replace function public.qr_menu(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t jsonb; v_rid uuid; r restaurants; s restaurant_settings; v_mode text;
begin
  t := qr_table(p_token);
  if t is null then return jsonb_build_object('error', 'Ordering from the table is not open right now. Please ask a waiter.'); end if;
  v_rid := (t ->> 'restaurant_id')::uuid;
  select * into r from restaurants where id = v_rid;
  select * into s from restaurant_settings where restaurant_id = v_rid;
  -- Pay-first needs the online payment add-on; until it is set up, guests pay at the counter.
  v_mode := case when t ->> 'mode' in ('first', 'choice') then 'counter' else t ->> 'mode' end;
  return jsonb_build_object(
    'restaurant', jsonb_build_object('name', r.name, 'logo_url', r.logo_url, 'brand_color', r.brand_color, 'country', r.country),
    'table', t ->> 'code',
    'mode', v_mode,
    'call_waiter', (t ->> 'call_waiter')::boolean,
    'show_images', coalesce(s.show_images_qr, true),
    'prices_include_tax', coalesce(s.prices_include_tax, true),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.sort nulls last, c.name)
                              from categories c where c.restaurant_id = v_rid
                               and exists (select 1 from menu_items m where m.category_id = c.id and m.is_available)), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'description', m.description, 'price', m.price,
                              'is_veg', m.is_veg, 'image_url', m.image_url, 'category_id', m.category_id) order by m.sort, m.name)
                         from menu_items m
                        where m.restaurant_id = v_rid and m.is_available and m.duration_min is null
                          and (not coalesce(m.track_stock, false) or coalesce(m.stock_qty, 0) > 0)), '[]'::jsonb));
end;
$$;

-- Adds a guest order to the table's open bill and sends a KOT. Used by staff "Accept" and by auto-accept.
create or replace function public.qr_do_accept(p_id uuid, p_by uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q qr_orders; v_order orders; v_bill integer; v_item jsonb; m menu_items; v_rate numeric; v_lines jsonb := '[]'::jsonb;
        v_kot uuid; v_label text;
begin
  select * into q from qr_orders where id = p_id for update;
  if not found then raise exception 'Order not found'; end if;
  if q.status <> 'pending' then return jsonb_build_object('order_id', q.order_id, 'kot_id', q.kot_id); end if;

  select * into v_order from orders
   where restaurant_id = q.restaurant_id and table_id = q.table_id and order_type = 'dine_in' and status in ('open', 'held')
   order by created_at limit 1 for update;
  if not found then
    update restaurants set bill_seq = bill_seq + 1 where id = q.restaurant_id returning bill_seq into v_bill;
    insert into orders (restaurant_id, bill_no, token_no, order_type, status, source, table_id, customer_name, created_by)
    values (q.restaurant_id, v_bill, next_token(q.restaurant_id), 'dine_in', 'open', 'qr', q.table_id, nullif(q.guest_name, ''), p_by)
    returning * into v_order;
  end if;

  select gst_rate into v_rate from restaurant_settings where restaurant_id = q.restaurant_id;
  for v_item in select value from jsonb_array_elements(q.items) loop
    select * into m from menu_items where id = (v_item ->> 'menu_item_id')::uuid and restaurant_id = q.restaurant_id;
    continue when not found;
    insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note, unit, hsn, tax_rate)
    values (v_order.id, q.restaurant_id, m.id, m.name, price_at_level(m, 'retail'), (v_item ->> 'qty')::numeric,
            coalesce(v_item ->> 'note', ''), m.unit, m.hsn, coalesce(m.tax_rate, v_rate, 0));
    v_lines := v_lines || jsonb_build_object('menu_item_id', m.id, 'name', m.name, 'note', coalesce(v_item ->> 'note', ''),
                                             'qty', (v_item ->> 'qty')::numeric, 'unit', m.unit);
  end loop;
  if jsonb_array_length(v_lines) = 0 then raise exception 'None of these items is on the menu any more'; end if;

  update orders set order_note = nullif(trim(concat_ws(' · ', nullif(order_note, ''), nullif(q.note, ''))), ''),
                    bill_printed_at = null, updated_at = now()
   where id = v_order.id;
  perform recalc_order(v_order.id);

  select 'Table ' || code into v_label from dining_tables where id = q.table_id;
  insert into kot_tickets (restaurant_id, order_id, label, items, kind)
  values (q.restaurant_id, v_order.id, coalesce(v_label, 'QR order') || case when q.note <> '' then ' · ' || left(q.note, 60) else '' end, v_lines, 'add')
  returning id into v_kot;

  update qr_orders set status = 'accepted', order_id = v_order.id, kot_id = v_kot, decided_at = now(), decided_by = p_by where id = p_id;
  return jsonb_build_object('order_id', v_order.id, 'kot_id', v_kot, 'bill_no', v_order.bill_no);
end;
$$;
revoke execute on function public.qr_do_accept(uuid, uuid) from public, anon, authenticated;

-- ---------- Guest: place an order ----------
create or replace function public.qr_place(p_token text, p_items jsonb, p_note text, p_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t jsonb; v_rid uuid; v_tid uuid; v_item jsonb; m menu_items; v_qty int; v_lines jsonb := '[]'::jsonb; v_total numeric := 0;
        v_key text; v_id uuid;
begin
  t := qr_table(p_token);
  if t is null then raise exception 'Ordering from the table is not open right now. Please ask a waiter.'; end if;
  v_rid := (t ->> 'restaurant_id')::uuid; v_tid := (t ->> 'table_id')::uuid;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add something to your order'; end if;
  if jsonb_array_length(p_items) > 40 then raise exception 'That is a lot! Please order in two parts.'; end if;
  if (select count(*) from qr_orders where table_id = v_tid and status = 'pending') >= 3
     or (select count(*) from qr_orders where table_id = v_tid and created_at > now() - interval '10 minutes') >= 6 then
    raise exception 'Your earlier order is still with the waiter. Please wait a moment.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := least(greatest(coalesce((v_item ->> 'qty')::int, 0), 0), 50);
    continue when v_qty = 0;
    select * into m from menu_items
     where id = (v_item ->> 'menu_item_id')::uuid and restaurant_id = v_rid and is_available and duration_min is null
       and (not coalesce(track_stock, false) or coalesce(stock_qty, 0) > 0);
    if not found then raise exception 'Something in your order just sold out. Please check your order.'; end if;
    v_lines := v_lines || jsonb_build_object('menu_item_id', m.id, 'name', m.name, 'qty', v_qty, 'price', m.price,
                                             'note', left(trim(coalesce(v_item ->> 'note', '')), 120));
    v_total := v_total + v_qty * m.price;
  end loop;
  if jsonb_array_length(v_lines) = 0 then raise exception 'Add something to your order'; end if;

  v_key := encode(extensions.gen_random_bytes(18), 'hex');
  insert into qr_orders (restaurant_id, table_id, guest_key, items, note, guest_name, total)
  values (v_rid, v_tid, v_key, v_lines, left(trim(coalesce(p_note, '')), 200), left(trim(coalesce(p_name, '')), 60), v_total)
  returning id into v_id;

  if not (t ->> 'confirm')::boolean then perform qr_do_accept(v_id, null); end if;
  return jsonb_build_object('key', v_key);
end;
$$;

-- ---------- Guest: where is my order ----------
create or replace function public.qr_status(p_key text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q qr_orders; k kot_tickets; v_stage text; v_table text; v_name text; v_token int;
begin
  if length(coalesce(p_key, '')) < 20 then return null; end if;
  select * into q from qr_orders where guest_key = p_key;
  if not found then return null; end if;
  select * into k from kot_tickets where id = q.kot_id;
  v_stage := case
    when q.status = 'rejected' then 'rejected'
    when q.status = 'pending' then 'sent'
    when k.status = 'served' then 'served'
    when k.status = 'ready' then 'ready'
    when k.status = 'preparing' then 'cooking'
    when k.status = 'cancelled' then 'rejected'
    else 'confirmed' end;
  select code into v_table from dining_tables where id = q.table_id;
  select name into v_name from restaurants where id = q.restaurant_id;
  select token_no into v_token from orders where id = q.order_id;
  return jsonb_build_object('stage', v_stage, 'items', q.items, 'total', q.total, 'note', q.note, 'table', v_table,
                            'restaurant', v_name, 'token', v_token, 'reason', q.reject_reason,
                            'created_at', q.created_at, 'decided_at', q.decided_at, 'ready_at', k.ready_at, 'served_at', k.served_at);
end;
$$;

-- ---------- Guest: call the waiter (once every 2 minutes a table) ----------
create or replace function public.qr_call(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t jsonb;
begin
  t := qr_table(p_token);
  if t is null or not (t ->> 'call_waiter')::boolean then raise exception 'Please wave to a waiter.'; end if;
  if exists (select 1 from qr_calls where table_id = (t ->> 'table_id')::uuid and (done_at is null or created_at > now() - interval '2 minutes')
             and created_at > now() - interval '30 minutes') then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  insert into qr_calls (restaurant_id, table_id) values ((t ->> 'restaurant_id')::uuid, (t ->> 'table_id')::uuid);
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- Staff ----------
create or replace function public.qr_accept(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_rid uuid;
begin
  select restaurant_id into v_rid from qr_orders where id = p_id;
  if v_rid is null or not is_staff(v_rid) then raise exception 'Not allowed'; end if;
  if not business_ok(v_rid) then raise exception 'Billing is locked. Renew the plan to take orders.'; end if;
  return qr_do_accept(p_id, auth.uid());
end;
$$;

create or replace function public.qr_reject(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_rid uuid;
begin
  select restaurant_id into v_rid from qr_orders where id = p_id;
  if v_rid is null or not is_staff(v_rid) then raise exception 'Not allowed'; end if;
  update qr_orders set status = 'rejected', reject_reason = left(trim(coalesce(p_reason, '')), 120), decided_at = now(), decided_by = auth.uid()
   where id = p_id and status = 'pending';
end;
$$;

create or replace function public.qr_call_done(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_rid uuid;
begin
  select restaurant_id into v_rid from qr_calls where id = p_id;
  if v_rid is null or not is_staff(v_rid) then raise exception 'Not allowed'; end if;
  update qr_calls set done_at = now(), done_by = auth.uid() where id = p_id and done_at is null;
end;
$$;

-- A new code for one table (a lost or copied card stops working).
create or replace function public.qr_new_code(p_table uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_rid uuid; v text;
begin
  select restaurant_id into v_rid from dining_tables where id = p_table;
  if v_rid is null or not can(v_rid, 'settings') then raise exception 'Not allowed'; end if;
  v := encode(extensions.gen_random_bytes(12), 'hex');
  update dining_tables set qr_token = v where id = p_table;
  return v;
end;
$$;

revoke execute on function public.qr_menu(text) from public;
revoke execute on function public.qr_place(text, jsonb, text, text) from public;
revoke execute on function public.qr_status(text) from public;
revoke execute on function public.qr_call(text) from public;
grant execute on function public.qr_menu(text) to anon, authenticated;
grant execute on function public.qr_place(text, jsonb, text, text) to anon, authenticated;
grant execute on function public.qr_status(text) to anon, authenticated;
grant execute on function public.qr_call(text) to anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['qr_accept(uuid)', 'qr_reject(uuid, text)', 'qr_call_done(uuid)', 'qr_new_code(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- The guest page lives at /q/<code>: keep "q" off businesses' own login links.
create or replace function public.reserved_slug(p text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select p = any (array[
    'admin','api','book','consent','login','print','reset-password','visit','home','more','pos','tables','calendar',
    'held','kitchen','quotes','challans','returns','customers','khata','offers','reminders','stock','purchases',
    'menu','shift','reports','vat','commission','rooms','staff','settings','clinic','icons','favicon.ico',
    'manifest.webmanifest','_next','www','app','terms','privacy','refund','help','plan','leads','q','qr-orders'
  ]);
$$;
