-- Combos and custom offers ("promos").
-- Combo: 2–3 services together for one price. Custom: % off, amount off or a free service, on chosen
-- services, days, hours and dates, for chosen clients, a set number of times per client.
-- Owner and managers create them; every staff member sees them and applies them on a bill (if allowed).
-- The amount is always worked out on the server, again at settle time, so it matches what is on the bill.

create table if not exists public.promos (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  kind           text not null check (kind in ('combo', 'custom')),
  name           text not null check (length(trim(name)) between 1 and 60),
  active         boolean not null default true,
  -- combo
  items          uuid[] not null default '{}',
  combo_price    numeric(12,2) check (combo_price is null or combo_price >= 0),
  -- custom
  reward         text check (reward in ('pct', 'amt', 'free')),
  value          numeric(12,2) check (value is null or value >= 0),
  free_item_id   uuid references public.menu_items(id) on delete set null,
  scope          text not null default 'all' check (scope in ('all', 'category', 'items')),
  category_id    uuid references public.categories(id) on delete set null,
  scope_items    uuid[] not null default '{}',
  min_bill       numeric(12,2) not null default 0,
  -- when and who
  days           int[] not null default '{0,1,2,3,4,5,6}',
  time_from      time,
  time_to        time,
  starts_on      date,
  ends_on        date,
  audience       text not null default 'all' check (audience in ('all', 'new', 'members', 'birthday')),
  per_client     text not null default 'unlimited' check (per_client in ('once', 'monthly', 'unlimited')),
  staff_can_apply boolean not null default true,
  show_online    boolean not null default true,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  check (kind <> 'combo' or (combo_price is not null and cardinality(items) between 2 and 4)),
  check (kind <> 'custom' or reward is not null)
);
create index if not exists promos_rid_idx on public.promos (restaurant_id, active);
alter table public.promos enable row level security;
drop policy if exists "staff read promos" on public.promos;
create policy "staff read promos" on public.promos for select to authenticated using (is_staff(restaurant_id));
drop policy if exists "owner manager write promos" on public.promos;
create policy "owner manager write promos" on public.promos for all to authenticated
  using (is_staff(restaurant_id, array['owner', 'manager']::staff_role[]))
  with check (is_staff(restaurant_id, array['owner', 'manager']::staff_role[]));

alter table public.orders add column if not exists promo_id uuid references public.promos(id) on delete set null;
alter table public.orders add column if not exists promo_name text;
alter table public.orders add column if not exists promo_amount numeric(12,2) not null default 0;

-- How much this promo takes off this bill right now (0 when it does not fit), and why not.
create or replace function public.promo_check(p_order uuid, p_promo uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o orders; p promos; v_amt numeric := 0; v_base numeric; v_missing text[]; v_now timestamptz := now(); v_tz text; v_local timestamp; v_bday date;
begin
  select * into o from orders where id = p_order;
  select * into p from promos where id = p_promo and restaurant_id = o.restaurant_id;
  if o.id is null or p.id is null then return jsonb_build_object('amount', 0, 'why', 'Not found'); end if;
  if not p.active then return jsonb_build_object('amount', 0, 'why', 'This offer is switched off'); end if;
  select coalesce(time_zone, 'Asia/Kolkata') into v_tz from restaurants where id = o.restaurant_id;
  v_local := v_now at time zone v_tz;
  if p.starts_on is not null and v_local::date < p.starts_on then return jsonb_build_object('amount', 0, 'why', 'Starts on ' || to_char(p.starts_on, 'DD Mon')); end if;
  if p.ends_on is not null and v_local::date > p.ends_on then return jsonb_build_object('amount', 0, 'why', 'Ended on ' || to_char(p.ends_on, 'DD Mon')); end if;
  if not (extract(dow from v_local)::int = any (p.days)) then return jsonb_build_object('amount', 0, 'why', 'Not on today'); end if;
  if p.time_from is not null and p.time_to is not null and not (v_local::time between p.time_from and p.time_to) then
    return jsonb_build_object('amount', 0, 'why', 'Only ' || to_char(p.time_from, 'HH12:MI am') || ' – ' || to_char(p.time_to, 'HH12:MI am'));
  end if;
  if p.audience <> 'all' then
    if o.customer_id is null then return jsonb_build_object('amount', 0, 'why', 'Add the client to the bill first'); end if;
    if p.audience = 'new' and exists (select 1 from orders x where x.customer_id = o.customer_id and x.status = 'settled' and x.id <> o.id) then
      return jsonb_build_object('amount', 0, 'why', 'For new clients only');
    end if;
    if p.audience = 'members' and not exists (select 1 from client_offers c where c.customer_id = o.customer_id and c.kind = 'membership' and c.status = 'active' and (c.expires_on is null or c.expires_on >= v_local::date)) then
      return jsonb_build_object('amount', 0, 'why', 'For members only');
    end if;
    if p.audience = 'birthday' then
      select birthday into v_bday from customers where id = o.customer_id;
      if v_bday is null or extract(month from v_bday) <> extract(month from v_local) then return jsonb_build_object('amount', 0, 'why', 'Only in the client’s birthday month'); end if;
    end if;
  end if;
  if p.per_client <> 'unlimited' and o.customer_id is not null and exists (
       select 1 from orders x where x.customer_id = o.customer_id and x.promo_id = p.id and x.status = 'settled' and x.id <> o.id
         and (p.per_client = 'once' or date_trunc('month', x.settled_at at time zone v_tz) = date_trunc('month', v_local))) then
    return jsonb_build_object('amount', 0, 'why', case when p.per_client = 'once' then 'Already used by this client' else 'Already used this month' end);
  end if;

  if p.kind = 'combo' then
    select array_agg(m.name order by m.name) into v_missing
      from unnest(p.items) i join menu_items m on m.id = i
     where not exists (select 1 from order_items x where x.order_id = o.id and x.menu_item_id = i);
    if v_missing is not null then return jsonb_build_object('amount', 0, 'why', 'Add ' || array_to_string(v_missing, ' + '), 'missing', to_jsonb(v_missing)); end if;
    select coalesce(sum(u.unit_price), 0) into v_base
      from (select distinct on (x.menu_item_id) x.unit_price from order_items x where x.order_id = o.id and x.menu_item_id = any (p.items) order by x.menu_item_id, x.unit_price desc) u;
    v_amt := greatest(v_base - p.combo_price, 0);
  else
    select coalesce(sum(x.line_total), 0) into v_base
      from order_items x left join menu_items m on m.id = x.menu_item_id
     where x.order_id = o.id
       and (p.scope = 'all' or (p.scope = 'category' and m.category_id = p.category_id) or (p.scope = 'items' and x.menu_item_id = any (p.scope_items)));
    if o.subtotal < p.min_bill then return jsonb_build_object('amount', 0, 'why', 'Bill must be at least ' || p.min_bill); end if;
    if p.reward = 'pct' then v_amt := round(v_base * least(p.value, 100) / 100, 2);
    elsif p.reward = 'amt' then v_amt := least(p.value, v_base);
    else
      select coalesce(max(x.unit_price), 0) into v_amt from order_items x where x.order_id = o.id and x.menu_item_id = p.free_item_id;
      if v_amt = 0 then
        return jsonb_build_object('amount', 0, 'why', 'Add ' || coalesce((select name from menu_items where id = p.free_item_id), 'the free service'), 'missing', jsonb_build_array((select name from menu_items where id = p.free_item_id)));
      end if;
    end if;
    if v_base = 0 and p.reward <> 'free' then return jsonb_build_object('amount', 0, 'why', 'No matching services on this bill'); end if;
  end if;
  v_amt := least(v_amt, o.subtotal);
  return jsonb_build_object('amount', v_amt, 'why', case when v_amt > 0 then null else 'Nothing to take off' end);
end;
$$;
revoke execute on function public.promo_check(uuid, uuid) from public, anon;
grant execute on function public.promo_check(uuid, uuid) to authenticated;

-- Offers for the bill being made: what each takes off, or what to add to unlock it.
create or replace function public.promos_for_order(p_order uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_rid uuid;
begin
  select restaurant_id into v_rid from orders where id = p_order;
  if v_rid is null or not is_staff(v_rid) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'kind', p.kind, 'staff', p.staff_can_apply) || promo_check(p_order, p.id) order by p.created_at)
                     from promos p where p.restaurant_id = v_rid and p.active), '[]'::jsonb);
end;
$$;
revoke execute on function public.promos_for_order(uuid) from public, anon;
grant execute on function public.promos_for_order(uuid) to authenticated;

create or replace function public.apply_promo(p_order uuid, p_promo uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o orders; p promos; r jsonb;
begin
  select * into o from orders where id = p_order for update;
  if not found or not is_staff(o.restaurant_id) then raise exception 'Bill not found'; end if;
  if o.status not in ('open', 'held') then raise exception 'This bill is already closed'; end if;
  if p_promo is null then
    update orders set promo_id = null, promo_name = null, promo_amount = 0 where id = p_order;
    return jsonb_build_object('amount', 0);
  end if;
  select * into p from promos where id = p_promo and restaurant_id = o.restaurant_id;
  if not found then raise exception 'Offer not found'; end if;
  if not p.staff_can_apply and not can(o.restaurant_id, 'discount') then raise exception 'Ask the owner or a manager to apply this offer'; end if;
  r := promo_check(p_order, p_promo);
  if (r ->> 'amount')::numeric <= 0 then raise exception '%', coalesce(r ->> 'why', 'This offer does not fit this bill'); end if;
  update orders set promo_id = p.id, promo_name = p.name, promo_amount = (r ->> 'amount')::numeric where id = p_order;
  return r || jsonb_build_object('name', p.name);
end;
$$;
revoke execute on function public.apply_promo(uuid, uuid) from public, anon;
grant execute on function public.apply_promo(uuid, uuid) to authenticated;

-- Settling counts the offer: worked out again on the final bill, added to the discount, kept in benefits.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.settle_order(uuid,jsonb,numeric,jsonb)'::regprocedure);
  if position('v_promo' in d) > 0 then return; end if;
  d := replace(d, E'  v_sold  integer := 0;\n', E'  v_sold  integer := 0;\n  v_promo numeric := 0;\n');
  d := replace(d, E'  select loyalty into v_loy from restaurant_settings where restaurant_id = v_order.restaurant_id;\n',
               E'  select loyalty into v_loy from restaurant_settings where restaurant_id = v_order.restaurant_id;\n  if v_order.promo_id is not null then\n    v_promo := coalesce((promo_check(p_order_id, v_order.promo_id) ->> ''amount'')::numeric, 0);\n    update orders set promo_amount = v_promo, promo_id = case when v_promo > 0 then promo_id end, promo_name = case when v_promo > 0 then promo_name end where id = p_order_id;\n  end if;\n');
  d := replace(d, 'if coalesce(p_discount, 0) + v_pack + v_mem + v_ptval > v_order.subtotal + 0.009 then',
                  'if coalesce(p_discount, 0) + v_pack + v_mem + v_ptval + v_promo > v_order.subtotal + 0.009 then');
  d := replace(d, 'update orders set discount = coalesce(p_discount, 0) + v_pack + v_mem + v_ptval,',
                  'update orders set discount = coalesce(p_discount, 0) + v_pack + v_mem + v_ptval + v_promo,');
  d := replace(d, E'benefits = case when v_pack + v_mem + v_ptval > 0 then jsonb_build_object(',
                  E'benefits = case when v_pack + v_mem + v_ptval + v_promo > 0 then jsonb_build_object(''offer'', v_promo, ''offer_name'', v_order.promo_name, ');
  if position('v_promo := coalesce' in d) = 0 or position('+ v_ptval + v_promo,' in d) = 0 or position('''offer'', v_promo' in d) = 0 then
    raise exception 'settle_order did not match the expected text; not changed';
  end if;
  execute d;
end $$;
