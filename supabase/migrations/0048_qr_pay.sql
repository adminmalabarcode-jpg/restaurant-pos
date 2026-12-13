-- QR table ordering, phase 2: guests pay first online, into the restaurant's own Razorpay account.
-- Each paid guest order becomes its own settled bill (paid "online", reference = Razorpay payment id) and goes
-- straight to the kitchen. The restaurant's key secret is stored encrypted by the server (AES-GCM with a key
-- only Vercel has), so neither staff nor anyone reading the database sees it.

alter table public.qr_orders drop constraint if exists qr_orders_status_check;
alter table public.qr_orders add constraint qr_orders_status_check check (status in ('unpaid', 'pending', 'accepted', 'rejected'));
alter table public.qr_orders add column if not exists rzp_order_id text;
alter table public.qr_orders add column if not exists rzp_payment_id text;
alter table public.qr_orders add column if not exists paid_amount numeric(12,2);
create unique index if not exists qr_orders_rzp_order_idx on public.qr_orders (rzp_order_id) where rzp_order_id is not null;

create table if not exists public.qr_pay_accounts (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  key_id        text not null,
  secret_enc    text not null,
  updated_at    timestamptz not null default now(),
  updated_by    uuid
);
alter table public.qr_pay_accounts enable row level security; -- no policies: only the functions below read it

-- ---------- Owner: save or remove the restaurant's Razorpay keys (the server checks them with Razorpay first) ----------
create or replace function public.qr_pay_keys_save(p_rid uuid, p_key_id text, p_secret_enc text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_staff(p_rid, array['owner']::staff_role[]) then raise exception 'Only the owner can change payment keys'; end if;
  if coalesce((select (allowed_modules ->> 'qr_pay')::boolean from restaurants where id = p_rid), false) is not true then
    raise exception 'Online payment at the table is not switched on for this business';
  end if;
  if p_key_id is null or p_key_id = '' then
    delete from qr_pay_accounts where restaurant_id = p_rid;
    update restaurant_settings set qr = qr || '{"mode":"counter"}'::jsonb where restaurant_id = p_rid and qr ->> 'mode' in ('first', 'choice');
    return;
  end if;
  if p_key_id !~ '^rzp_(test|live)_[A-Za-z0-9]{8,32}$' or length(coalesce(p_secret_enc, '')) < 40 then raise exception 'Check the key'; end if;
  insert into qr_pay_accounts (restaurant_id, key_id, secret_enc, updated_by) values (p_rid, p_key_id, p_secret_enc, auth.uid())
  on conflict (restaurant_id) do update set key_id = excluded.key_id, secret_enc = excluded.secret_enc, updated_at = now(), updated_by = auth.uid();
end;
$$;

create or replace function public.qr_pay_keys_info(p_rid uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when is_staff(p_rid, array['owner', 'manager']::staff_role[]) then
    (select jsonb_build_object('key_id', key_id, 'test', key_id like 'rzp_test_%', 'updated_at', updated_at) from qr_pay_accounts where restaurant_id = p_rid)
  end;
$$;

-- Online modes work only with the add-on and saved keys; otherwise the guest pays at the counter.
create or replace function public.qr_pay_mode(p_rid uuid, p_mode text)
returns text language sql stable security definer set search_path = public as $$
  select case when p_mode in ('first', 'choice')
               and coalesce((select (allowed_modules ->> 'qr_pay')::boolean from restaurants where id = p_rid), false)
               and exists (select 1 from qr_pay_accounts where restaurant_id = p_rid)
              then p_mode
              when p_mode in ('first', 'choice') then 'counter'
              else p_mode end;
$$;
revoke execute on function public.qr_pay_mode(uuid, text) from public, anon, authenticated;

-- Checks the guest's cart against the menu. Returns {lines, total} at menu prices.
create or replace function public.qr_lines(p_rid uuid, p_items jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_item jsonb; m menu_items; v_qty int; v_lines jsonb := '[]'::jsonb; v_total numeric := 0;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add something to your order'; end if;
  if jsonb_array_length(p_items) > 40 then raise exception 'That is a lot! Please order in two parts.'; end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := least(greatest(coalesce((v_item ->> 'qty')::int, 0), 0), 50);
    continue when v_qty = 0;
    select * into m from menu_items
     where id = (v_item ->> 'menu_item_id')::uuid and restaurant_id = p_rid and is_available and duration_min is null
       and (not coalesce(track_stock, false) or coalesce(stock_qty, 0) > 0);
    if not found then raise exception 'Something in your order just sold out. Please check your order.'; end if;
    v_lines := v_lines || jsonb_build_object('menu_item_id', m.id, 'name', m.name, 'qty', v_qty, 'price', m.price,
                                             'note', left(trim(coalesce(v_item ->> 'note', '')), 120));
    v_total := v_total + v_qty * m.price;
  end loop;
  if jsonb_array_length(v_lines) = 0 then raise exception 'Add something to your order'; end if;
  return jsonb_build_object('lines', v_lines, 'total', v_total);
end;
$$;
revoke execute on function public.qr_lines(uuid, jsonb) from public, anon, authenticated;

-- Builds a dine-in bill for these lines (open, or settled when p_paid is given), sends its KOT. Returns {order_id, kot_id, total}.
create or replace function public.qr_make_order(p_rid uuid, p_tid uuid, p_lines jsonb, p_note text, p_name text, p_by uuid, p_paid numeric, p_ref text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_order orders; v_bill integer; v_item jsonb; m menu_items; v_rate numeric; v_kot jsonb := '[]'::jsonb; v_kid uuid; v_label text; v_diff numeric;
begin
  update restaurants set bill_seq = bill_seq + 1 where id = p_rid returning bill_seq into v_bill;
  insert into orders (restaurant_id, bill_no, token_no, order_type, status, source, table_id, customer_name, order_note, created_by)
  values (p_rid, v_bill, next_token(p_rid), 'dine_in', 'open', 'qr', p_tid, nullif(p_name, ''), nullif(p_note, ''), p_by)
  returning * into v_order;
  select gst_rate into v_rate from restaurant_settings where restaurant_id = p_rid;
  for v_item in select value from jsonb_array_elements(p_lines) loop
    select * into m from menu_items where id = (v_item ->> 'menu_item_id')::uuid and restaurant_id = p_rid;
    continue when not found;
    insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note, unit, hsn, tax_rate)
    values (v_order.id, p_rid, m.id, m.name, price_at_level(m, 'retail'), (v_item ->> 'qty')::numeric,
            coalesce(v_item ->> 'note', ''), m.unit, m.hsn, coalesce(m.tax_rate, v_rate, 0));
    v_kot := v_kot || jsonb_build_object('menu_item_id', m.id, 'name', m.name, 'note', coalesce(v_item ->> 'note', ''),
                                         'qty', (v_item ->> 'qty')::numeric, 'unit', m.unit);
  end loop;
  if jsonb_array_length(v_kot) = 0 then raise exception 'None of these items is on the menu any more'; end if;
  perform recalc_order(v_order.id);
  select * into v_order from orders where id = v_order.id;

  if p_paid is not null then
    -- A price changed between paying and now: the guest's payment stands; the gap is shown as a discount.
    v_diff := round(v_order.total - p_paid, 2);
    if v_diff > 0 then
      update orders set discount = least(v_diff, subtotal), benefits = jsonb_build_object('manual', least(v_diff, subtotal), 'note', 'Price changed while the guest was paying') where id = v_order.id;
      perform recalc_order(v_order.id);
    end if;
    insert into payments (restaurant_id, order_id, method, amount, reference, created_by)
    values (p_rid, v_order.id, 'online', p_paid, left(p_ref, 80), p_by);
    update orders set status = 'settled', settled_at = now(), updated_at = now() where id = v_order.id;
    insert into stock_moves (restaurant_id, item_id, qty_change, kind, ref_id, created_by)
    select p_rid, x.menu_item_id, -sum(x.qty), 'sale', v_order.id, p_by
      from order_items x join menu_items mi on mi.id = x.menu_item_id
     where x.order_id = v_order.id and mi.track_stock group by x.menu_item_id;
    update menu_items mi set stock_qty = mi.stock_qty - s.q
      from (select menu_item_id, sum(qty) as q from order_items where order_id = v_order.id group by menu_item_id) s
     where mi.id = s.menu_item_id and mi.track_stock;
  end if;

  select 'Table ' || code into v_label from dining_tables where id = p_tid;
  insert into kot_tickets (restaurant_id, order_id, label, items, kind)
  values (p_rid, v_order.id, coalesce(v_label, 'QR order') || case when p_paid is not null then ' · PAID' else '' end
                              || case when coalesce(p_note, '') <> '' then ' · ' || left(p_note, 60) else '' end, v_kot, 'add')
  returning id into v_kid;
  return jsonb_build_object('order_id', v_order.id, 'kot_id', v_kid, 'total', v_order.total);
end;
$$;
revoke execute on function public.qr_make_order(uuid, uuid, jsonb, text, text, uuid, numeric, text) from public, anon, authenticated;

-- The bill total these lines would make (tax, service charge, rounding: same as the POS). Works it out in a
-- sub-transaction and undoes it, so nothing is saved and no bill number is used.
create or replace function public.qr_quote(p_rid uuid, p_tid uuid, p_lines jsonb)
returns numeric language plpgsql security definer set search_path = public as $$
declare v_total numeric;
begin
  begin
    v_total := (qr_make_order(p_rid, p_tid, p_lines, '', '', null, null, null) ->> 'total')::numeric;
    raise exception using errcode = 'QRQ01', message = 'quote';
  exception when sqlstate 'QRQ01' then null;
  end;
  return v_total;
end;
$$;
revoke execute on function public.qr_quote(uuid, uuid, jsonb) from public, anon, authenticated;

-- ---------- Server (with the billing token): start, attach, read, finish a guest payment ----------
create or replace function public.qr_pay_start(p_btoken text, p_token text, p_items jsonb, p_note text, p_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t jsonb; v_rid uuid; v_tid uuid; v_mode text; l jsonb; v_total numeric; v_key text; a qr_pay_accounts; r restaurants;
begin
  if not billing_token_ok(p_btoken) then raise exception 'Not allowed'; end if;
  t := qr_table(p_token);
  if t is null then raise exception 'Ordering from the table is not open right now. Please ask a waiter.'; end if;
  v_rid := (t ->> 'restaurant_id')::uuid; v_tid := (t ->> 'table_id')::uuid;
  v_mode := qr_pay_mode(v_rid, t ->> 'mode');
  if v_mode not in ('first', 'choice') then raise exception 'Online payment is not open here. Please pay at the counter.'; end if;
  if (select count(*) from qr_orders where table_id = v_tid and created_at > now() - interval '10 minutes') >= 8 then
    raise exception 'Too many tries. Please ask a waiter.';
  end if;
  l := qr_lines(v_rid, p_items);
  v_total := qr_quote(v_rid, v_tid, l -> 'lines');
  if v_total is null or v_total < 1 then raise exception 'The amount is too small to pay online. Please pay at the counter.'; end if;
  v_key := encode(extensions.gen_random_bytes(18), 'hex');
  insert into qr_orders (restaurant_id, table_id, guest_key, status, pay, items, note, guest_name, total)
  values (v_rid, v_tid, v_key, 'unpaid', 'online', l -> 'lines', left(trim(coalesce(p_note, '')), 200), left(trim(coalesce(p_name, '')), 60), v_total);
  select * into a from qr_pay_accounts where restaurant_id = v_rid;
  select * into r from restaurants where id = v_rid;
  return jsonb_build_object('key', v_key, 'amount', v_total, 'subunits', round(v_total * 100)::bigint,
                            'currency', case when r.country = 'AE' then 'AED' else 'INR' end,
                            'name', r.name, 'table', t ->> 'code', 'key_id', a.key_id, 'secret_enc', a.secret_enc);
end;
$$;

-- For a payment already started (retry, verify, check): the order and the restaurant's keys.
create or replace function public.qr_pay_get(p_btoken text, p_key text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q qr_orders; a qr_pay_accounts; r restaurants; v_code text;
begin
  if not billing_token_ok(p_btoken) then raise exception 'Not allowed'; end if;
  select * into q from qr_orders where guest_key = p_key and pay = 'online';
  if not found then return null; end if;
  select * into a from qr_pay_accounts where restaurant_id = q.restaurant_id;
  select * into r from restaurants where id = q.restaurant_id;
  select code into v_code from dining_tables where id = q.table_id;
  return jsonb_build_object('key', p_key, 'status', q.status, 'rzp_order_id', q.rzp_order_id, 'amount', q.total,
                            'subunits', round(q.total * 100)::bigint, 'currency', case when r.country = 'AE' then 'AED' else 'INR' end,
                            'name', r.name, 'table', v_code, 'key_id', a.key_id, 'secret_enc', a.secret_enc,
                            'fresh', q.created_at > now() - interval '30 minutes');
end;
$$;

create or replace function public.qr_pay_attach(p_btoken text, p_key text, p_rzp_order text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not billing_token_ok(p_btoken) then raise exception 'Not allowed'; end if;
  update qr_orders set rzp_order_id = p_rzp_order where guest_key = p_key and status = 'unpaid' and rzp_order_id is null;
end;
$$;

-- Payment confirmed by the server (signature or Razorpay's own record): make the paid bill and send the KOT.
create or replace function public.qr_pay_done(p_btoken text, p_key text, p_payment text, p_amount numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q qr_orders; res jsonb;
begin
  if not billing_token_ok(p_btoken) then raise exception 'Not allowed'; end if;
  select * into q from qr_orders where guest_key = p_key and pay = 'online' for update;
  if not found then raise exception 'Order not found'; end if;
  if q.status <> 'unpaid' then return jsonb_build_object('status', q.status, 'already', true); end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Payment amount missing'; end if;
  res := qr_make_order(q.restaurant_id, q.table_id, q.items, q.note, q.guest_name, null, round(p_amount, 2), 'Razorpay ' || p_payment);
  update qr_orders set status = 'accepted', order_id = (res ->> 'order_id')::uuid, kot_id = (res ->> 'kot_id')::uuid,
                       rzp_payment_id = p_payment, paid_amount = round(p_amount, 2), decided_at = now()
   where id = q.id;
  return jsonb_build_object('status', 'accepted');
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['qr_pay_start(text, text, jsonb, text, text)', 'qr_pay_get(text, text)', 'qr_pay_attach(text, text, text)', 'qr_pay_done(text, text, text, numeric)'] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon', f);
  end loop;
  foreach f in array array['qr_pay_keys_save(uuid, text, text)', 'qr_pay_keys_info(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------- Guest functions now know the online modes ----------
create or replace function public.qr_menu(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t jsonb; v_rid uuid; r restaurants; s restaurant_settings;
begin
  t := qr_table(p_token);
  if t is null then return jsonb_build_object('error', 'Ordering from the table is not open right now. Please ask a waiter.'); end if;
  v_rid := (t ->> 'restaurant_id')::uuid;
  select * into r from restaurants where id = v_rid;
  select * into s from restaurant_settings where restaurant_id = v_rid;
  return jsonb_build_object(
    'restaurant', jsonb_build_object('name', r.name, 'logo_url', r.logo_url, 'brand_color', r.brand_color, 'country', r.country),
    'table', t ->> 'code',
    'mode', qr_pay_mode(v_rid, t ->> 'mode'),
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

-- Pay at the counter is refused when the owner chose "Pay first online".
create or replace function public.qr_place(p_token text, p_items jsonb, p_note text, p_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t jsonb; v_rid uuid; v_tid uuid; l jsonb; v_key text; v_id uuid;
begin
  t := qr_table(p_token);
  if t is null then raise exception 'Ordering from the table is not open right now. Please ask a waiter.'; end if;
  v_rid := (t ->> 'restaurant_id')::uuid; v_tid := (t ->> 'table_id')::uuid;
  if qr_pay_mode(v_rid, t ->> 'mode') = 'first' then raise exception 'Please pay online to place your order.'; end if;
  if (select count(*) from qr_orders where table_id = v_tid and status = 'pending') >= 3
     or (select count(*) from qr_orders where table_id = v_tid and created_at > now() - interval '10 minutes') >= 6 then
    raise exception 'Your earlier order is still with the waiter. Please wait a moment.';
  end if;
  l := qr_lines(v_rid, p_items);
  v_key := encode(extensions.gen_random_bytes(18), 'hex');
  insert into qr_orders (restaurant_id, table_id, guest_key, items, note, guest_name, total)
  values (v_rid, v_tid, v_key, l -> 'lines', left(trim(coalesce(p_note, '')), 200), left(trim(coalesce(p_name, '')), 60), (l ->> 'total')::numeric)
  returning id into v_id;
  if not (t ->> 'confirm')::boolean then perform qr_do_accept(v_id, null); end if;
  return jsonb_build_object('key', v_key);
end;
$$;

create or replace function public.qr_status(p_key text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q qr_orders; k kot_tickets; v_stage text; v_table text; v_name text; v_token int;
begin
  if length(coalesce(p_key, '')) < 20 then return null; end if;
  select * into q from qr_orders where guest_key = p_key;
  if not found then return null; end if;
  select * into k from kot_tickets where id = q.kot_id;
  v_stage := case
    when q.status = 'unpaid' then 'unpaid'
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
                            'restaurant', v_name, 'token', v_token, 'reason', q.reject_reason, 'pay', q.pay,
                            'paid', q.paid_amount, 'created_at', q.created_at, 'decided_at', q.decided_at,
                            'ready_at', k.ready_at, 'served_at', k.served_at);
end;
$$;
