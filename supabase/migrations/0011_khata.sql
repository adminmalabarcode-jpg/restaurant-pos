-- =====================================================================
-- Khata (credit ledger)
--  * customers get a credit limit, credit days and an old balance
--  * a bill can be settled fully or partly "on credit" (payment method credit)
--  * money received later is a customer payment; cash ones count in the shift
--  * balance = old balance + credit given − payments received
-- Run 0010 first: it adds the 'credit' payment method.
-- =====================================================================

alter table public.customers
  add column if not exists credit_limit numeric(12,2) check (credit_limit is null or credit_limit >= 0),
  add column if not exists credit_days integer not null default 30 check (credit_days between 0 and 365),
  add column if not exists opening_balance numeric(12,2) not null default 0;

alter table public.restaurants add column if not exists upi_id text;

create table if not exists public.customer_payments (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  customer_id   uuid not null references public.customers(id) on delete cascade,
  amount        numeric(12,2) not null check (amount > 0),
  method        text not null default 'cash' check (method in ('cash', 'upi', 'card', 'bank', 'cheque', 'return')),
  note          text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists customer_payments_customer_idx on public.customer_payments (customer_id, created_at);
alter table public.customer_payments enable row level security;
drop policy if exists "staff read customer payments" on public.customer_payments;
create policy "staff read customer payments" on public.customer_payments for select using (is_staff(restaurant_id));

-- Khata is on for shops by default.
update public.restaurant_settings s
   set modules = s.modules || jsonb_build_object('khata', r.business_type = 'retail')
  from public.restaurants r
 where r.id = s.restaurant_id and not (s.modules ? 'khata');
update public.restaurants set allowed_modules = allowed_modules || '{"khata": true}'::jsonb
 where not (allowed_modules ? 'khata');
alter table public.restaurants alter column allowed_modules
  set default '{"dine_in": true, "tables": true, "kot": true, "kitchen": true, "delivery": true, "customers": true, "reports": true, "stock": true, "khata": true}'::jsonb;

create or replace function public.customer_balance(p_customer uuid)
returns numeric
language sql stable security definer set search_path = public
as $$
  select c.opening_balance
       + coalesce((select sum(p.amount) from payments p join orders o on o.id = p.order_id
                    where o.customer_id = c.id and p.method = 'credit' and o.status = 'settled'), 0)
       - coalesce((select sum(amount) from customer_payments cp where cp.customer_id = c.id), 0)
    from customers c where c.id = p_customer;
$$;
revoke execute on function public.customer_balance(uuid) from public, anon, authenticated;

-- One row per credit bill and payment, oldest first, with the running balance.
create or replace function public.customer_ledger(p_customer uuid)
returns table (at timestamptz, kind text, ref text, ref_id uuid, debit numeric, credit numeric, balance numeric, note text)
language plpgsql stable security definer set search_path = public
as $$
declare v_c customers%rowtype;
begin
  select * into v_c from customers where id = p_customer;
  if not found or not is_staff(v_c.restaurant_id) then raise exception 'Customer not found'; end if;
  return query
    with rows as (
      select v_c.created_at as at, 'opening'::text as kind, 'Old balance'::text as ref, null::uuid as ref_id,
             greatest(v_c.opening_balance, 0) as debit, greatest(-v_c.opening_balance, 0) as credit, null::text as note
       where v_c.opening_balance <> 0
      union all
      select o.settled_at, 'bill', 'Bill #' || o.bill_no, o.id, sum(p.amount), 0::numeric, null
        from payments p join orders o on o.id = p.order_id
       where o.customer_id = v_c.id and p.method = 'credit' and o.status = 'settled'
       group by o.id
      union all
      select cp.created_at, case when cp.method = 'return' then 'return' else 'payment' end,
             case when cp.method = 'return' then 'Return' else 'Payment · ' || upper(cp.method) end,
             cp.id, 0::numeric, cp.amount, cp.note
        from customer_payments cp where cp.customer_id = v_c.id
    )
    select r.at, r.kind, r.ref, r.ref_id, r.debit, r.credit,
           sum(r.debit - r.credit) over (order by r.at, r.kind rows unbounded preceding), r.note
      from rows r
     order by r.at, r.kind;
end;
$$;

-- Every customer with money due: balance, limit, how many days overdue (oldest unpaid credit first).
create or replace function public.khata_list(p_restaurant uuid)
returns table (id uuid, name text, phone text, gstin text, credit_limit numeric, credit_days integer,
               balance numeric, due_since timestamptz, overdue_days integer, last_payment timestamptz)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_staff(p_restaurant) then raise exception 'Not allowed'; end if;
  return query
    with debts as (
      select c.id as cid, c.created_at as at, c.opening_balance as amt from customers c
       where c.restaurant_id = p_restaurant and c.opening_balance > 0
      union all
      select o.customer_id, o.settled_at, sum(p.amount)
        from payments p join orders o on o.id = p.order_id
       where o.restaurant_id = p_restaurant and p.method = 'credit' and o.status = 'settled' and o.customer_id is not null
       group by o.customer_id, o.id, o.settled_at
    ), cum as (
      select cid, at, sum(amt) over (partition by cid order by at rows unbounded preceding) as running from debts
    ), paid as (
      select customer_id as cid, sum(amount) as amt, max(created_at) as last_at
        from customer_payments where restaurant_id = p_restaurant group by customer_id
    ), bal as (
      select c.id, customer_balance(c.id) as balance from customers c where c.restaurant_id = p_restaurant
    )
    select c.id, c.name, c.phone, c.gstin, c.credit_limit, c.credit_days, b.balance,
           (select min(cu.at) from cum cu where cu.cid = c.id and cu.running > coalesce(pd.amt, 0) + 0.009 - least(c.opening_balance, 0)),
           greatest(0, (current_date - ((select min(cu.at) from cum cu where cu.cid = c.id and cu.running > coalesce(pd.amt, 0) + 0.009 - least(c.opening_balance, 0)) at time zone 'Asia/Kolkata')::date) - c.credit_days)::integer,
           pd.last_at
      from customers c
      join bal b on b.id = c.id
      left join paid pd on pd.cid = c.id
     where c.restaurant_id = p_restaurant and b.balance > 0.009
     order by 9 desc, b.balance desc;
end;
$$;

create or replace function public.receive_payment(p_customer uuid, p_amount numeric, p_method text, p_note text)
returns numeric
language plpgsql security definer set search_path = public
as $$
declare v_c customers%rowtype;
begin
  select * into v_c from customers where id = p_customer;
  if not found or not can(v_c.restaurant_id, 'settle') then raise exception 'You do not have permission to take payment'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Enter an amount'; end if;
  if p_method not in ('cash', 'upi', 'card', 'bank', 'cheque') then raise exception 'Choose how they paid'; end if;
  insert into customer_payments (restaurant_id, customer_id, amount, method, note)
  values (v_c.restaurant_id, p_customer, round(p_amount, 2), p_method, nullif(trim(coalesce(p_note, '')), ''));
  return customer_balance(p_customer);
end;
$$;

-- Balance and limit for one customer (used when settling a bill on credit).
create or replace function public.customer_khata(p_customer uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_c customers%rowtype;
begin
  select * into v_c from customers where id = p_customer;
  if not found or not is_staff(v_c.restaurant_id) then raise exception 'Customer not found'; end if;
  return jsonb_build_object('id', v_c.id, 'name', v_c.name, 'phone', v_c.phone,
    'balance', customer_balance(v_c.id), 'credit_limit', v_c.credit_limit, 'credit_days', v_c.credit_days);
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
  v_credit numeric;
  v_cust  customers%rowtype;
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

  -- Anything on credit goes to the customer's khata, within their limit.
  select coalesce(sum(amount), 0) into v_credit from payments where order_id = p_order_id and method = 'credit';
  if v_credit > 0 then
    if v_order.customer_id is null then
      raise exception 'Add the customer''s phone number to the bill before giving credit';
    end if;
    select * into v_cust from customers where id = v_order.customer_id;
    -- This bill is not settled yet, so add its credit to the balance so far.
    if v_cust.credit_limit is not null
       and customer_balance(v_cust.id) + v_credit > v_cust.credit_limit + 0.009 then
      raise exception 'Credit limit of % crossed for %. Balance would be %.',
        v_cust.credit_limit, coalesce(v_cust.name, v_cust.phone), customer_balance(v_cust.id) + v_credit;
    end if;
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

create or replace function public.shift_summary(p_shift uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  s        shifts%rowtype;
  v_end    timestamptz;
  v_pay    jsonb;
  v_cash   numeric;
  v_in     numeric;
  v_out    numeric;
  v_bills  integer;
  v_sales  numeric;
  v_disc   numeric;
  v_open   integer;
  v_moves  jsonb;
  v_khata  numeric;
begin
  select * into s from shifts where id = p_shift;
  if not found or not is_staff(s.restaurant_id) then raise exception 'Shift not found'; end if;
  v_end := coalesce(s.closed_at, now());

  select coalesce(jsonb_object_agg(method, amt), '{}'::jsonb), coalesce(sum(amt) filter (where method = 'cash'), 0)
    into v_pay, v_cash
    from (select method::text as method, sum(amount) as amt
            from payments
           where restaurant_id = s.restaurant_id and created_at >= s.opened_at and created_at < v_end
           group by 1) p;

  -- Cash collected against khata (credit) during the shift also goes in the drawer.
  select coalesce(sum(amount), 0) into v_khata
    from customer_payments
   where restaurant_id = s.restaurant_id and method = 'cash' and created_at >= s.opened_at and created_at < v_end;

  select count(*), coalesce(sum(total), 0), coalesce(sum(discount), 0)
    into v_bills, v_sales, v_disc
    from orders
   where restaurant_id = s.restaurant_id and status = 'settled'
     and settled_at >= s.opened_at and settled_at < v_end;

  select coalesce(sum(amount) filter (where kind = 'in'), 0), coalesce(sum(amount) filter (where kind = 'out'), 0),
         coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'amount', amount, 'reason', reason, 'at', created_at)
                            order by created_at), '[]'::jsonb)
    into v_in, v_out, v_moves
    from cash_movements where shift_id = p_shift;

  select count(*) into v_open from orders where restaurant_id = s.restaurant_id and status in ('open', 'held');

  return jsonb_build_object(
    'shift_id', s.id,
    'status', s.status,
    'opened_at', s.opened_at,
    'closed_at', s.closed_at,
    'opening_cash', s.opening_cash,
    'payments', v_pay,
    'cash_sales', v_cash,
    'cash_in', v_in,
    'cash_out', v_out,
    'khata_cash', v_khata,
    'expected_cash', round(s.opening_cash + v_cash + v_khata + v_in - v_out, 2),
    'bills', v_bills,
    'sales', v_sales,
    'discounts', v_disc,
    'open_bills', v_open,
    'movements', v_moves,
    'counted_cash', s.counted_cash,
    'difference', s.difference,
    'note', s.note
  );
end;
$$;

revoke execute on function public.customer_ledger(uuid) from public, anon;
grant  execute on function public.customer_ledger(uuid) to authenticated;
revoke execute on function public.khata_list(uuid) from public, anon;
grant  execute on function public.khata_list(uuid) to authenticated;
revoke execute on function public.receive_payment(uuid, numeric, text, text) from public, anon;
grant  execute on function public.receive_payment(uuid, numeric, text, text) to authenticated;
revoke execute on function public.customer_khata(uuid) from public, anon;
grant  execute on function public.customer_khata(uuid) to authenticated;
