-- =====================================================================
-- Day-end report and cashier shifts
--  * shifts: opening cash → sales → counted cash at close, with difference
--  * cash_movements: petty cash paid out / cash added during a shift
--  * day_report(): everything the owner needs at the end of the day
-- =====================================================================

create table public.shifts (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  status         text not null default 'open' check (status in ('open', 'closed')),
  opened_by      uuid references auth.users(id) on delete set null,
  opened_at      timestamptz not null default now(),
  opening_cash   numeric(10,2) not null default 0 check (opening_cash >= 0),
  closed_by      uuid references auth.users(id) on delete set null,
  closed_at      timestamptz,
  expected_cash  numeric(10,2),
  counted_cash   numeric(10,2),
  difference     numeric(10,2),
  summary        jsonb,
  note           text
);
-- Only one open shift per restaurant at a time.
create unique index shifts_one_open on public.shifts (restaurant_id) where status = 'open';
create index on public.shifts (restaurant_id, opened_at desc);

create table public.cash_movements (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  shift_id       uuid not null references public.shifts(id) on delete cascade,
  kind           text not null check (kind in ('in', 'out')),
  amount         numeric(10,2) not null check (amount > 0),
  reason         text not null,
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index on public.cash_movements (shift_id);

alter table public.shifts         enable row level security;
alter table public.cash_movements enable row level security;
create policy "staff read shifts"         on public.shifts         for select using (is_staff(restaurant_id));
create policy "staff read cash movements" on public.cash_movements for select using (is_staff(restaurant_id));

create index if not exists payments_restaurant_time on public.payments (restaurant_id, created_at);
create index if not exists orders_restaurant_settled on public.orders (restaurant_id, settled_at);

-- ---------- Shift functions ----------
create or replace function public.open_shift(p_restaurant uuid, p_opening_cash numeric)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid;
begin
  if not is_staff(p_restaurant) then raise exception 'Not allowed'; end if;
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
  if s.status <> 'open' then raise exception 'This shift is closed'; end if;
  if p_kind not in ('in', 'out') then raise exception 'Choose cash in or cash out'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Enter an amount'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Enter a reason'; end if;
  insert into cash_movements (restaurant_id, shift_id, kind, amount, reason, created_by)
  values (s.restaurant_id, p_shift, p_kind, round(p_amount, 2), trim(p_reason), auth.uid());
end;
$$;

-- Totals for a shift: payments taken between its open and close (or now).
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
    'expected_cash', round(s.opening_cash + v_cash + v_in - v_out, 2),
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

-- ---------- Day-end report ----------
-- p_day is the restaurant's local date (Asia/Kolkata by default).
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
  if not is_staff(p_restaurant, array['owner','manager']::staff_role[]) then
    raise exception 'Only an owner or manager can see reports';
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

-- Settled bills of one day, for the CSV download.
create or replace function public.day_bills(p_restaurant uuid, p_day date)
returns table (
  bill_no integer, settled_at timestamptz, order_type text, table_code text,
  subtotal numeric, discount numeric, tax numeric, delivery_fee numeric, total numeric, paid_by text
)
language plpgsql stable security definer set search_path = public
as $$
declare v_tz text; v_from timestamptz; v_to timestamptz;
begin
  if not is_staff(p_restaurant, array['owner','manager']::staff_role[]) then
    raise exception 'Only an owner or manager can see reports';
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

revoke execute on function public.open_shift(uuid, numeric)                     from public, anon;
revoke execute on function public.add_cash_movement(uuid, text, numeric, text)  from public, anon;
revoke execute on function public.shift_summary(uuid)                           from public, anon;
revoke execute on function public.close_shift(uuid, numeric, text)              from public, anon;
revoke execute on function public.day_report(uuid, date)                        from public, anon;
revoke execute on function public.day_bills(uuid, date)                         from public, anon;
grant  execute on function public.open_shift(uuid, numeric)                     to authenticated;
grant  execute on function public.add_cash_movement(uuid, text, numeric, text)  to authenticated;
grant  execute on function public.shift_summary(uuid)                           to authenticated;
grant  execute on function public.close_shift(uuid, numeric, text)              to authenticated;
grant  execute on function public.day_report(uuid, date)                        to authenticated;
grant  execute on function public.day_bills(uuid, date)                         to authenticated;
