-- =====================================================================
-- Stylist commission
--  * each bill line can carry the stylist who did it
--  * stylists have a base % on services and a % on products;
--    a category (e.g. Colour) can have its own % per stylist
--  * commission_report: per stylist, for a date range, on what was paid
--    (after bill discounts, before GST, less returns)
-- =====================================================================

alter table public.order_items
  add column if not exists stylist_id uuid references public.stylists(id) on delete set null;
create index if not exists order_items_stylist_idx on public.order_items (stylist_id) where stylist_id is not null;
alter table public.stylists
  add column if not exists service_pct numeric(5,2) not null default 0 check (service_pct between 0 and 100),
  add column if not exists product_pct numeric(5,2) not null default 0 check (product_pct between 0 and 100);

create table if not exists public.commission_rates (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  stylist_id    uuid not null references public.stylists(id) on delete cascade,
  category_id   uuid not null references public.categories(id) on delete cascade,
  pct           numeric(5,2) not null check (pct between 0 and 100),
  unique (stylist_id, category_id)
);
alter table public.commission_rates enable row level security;
drop policy if exists "staff read commission rates" on public.commission_rates;
create policy "staff read commission rates" on public.commission_rates for select using (is_staff(restaurant_id));
drop policy if exists "managers write commission rates" on public.commission_rates;
create policy "managers write commission rates" on public.commission_rates for all
  using (can(restaurant_id, 'settings')) with check (can(restaurant_id, 'settings'));

-- ---------- Bills keep the stylist of each line ----------
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.save_order(uuid, uuid, public.order_type, uuid, jsonb, text, jsonb, public.order_status, boolean)'::regprocedure);
  if position('stylist_id' in d) = 0 then
    d := replace(d,
      E'    insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note, unit, hsn, tax_rate)\n',
      E'    insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note, unit, hsn, tax_rate, stylist_id)\n');
    d := replace(d,
      E'            coalesce(trim(v_item ->> ''note''), ''''), v_menu.unit, v_menu.hsn, coalesce(v_menu.tax_rate, v_rate, 0));\n',
      E'            coalesce(trim(v_item ->> ''note''), ''''), v_menu.unit, v_menu.hsn, coalesce(v_menu.tax_rate, v_rate, 0),\n'
      || E'            (select st.id from stylists st where st.restaurant_id = p_restaurant\n'
      || E'                and st.id::text = nullif(v_item ->> ''stylist_id'', '''')));\n');
    if position('tax_rate, stylist_id)' in d) = 0 or position('v_item ->> ''stylist_id''' in d) = 0 then
      raise exception 'Could not patch save_order';
    end if;
    execute d;
  end if;
end
$do$;

-- ---------- Report ----------
-- Lines of settled bills in the range, with what was really charged before GST.
create or replace function public.commission_report(p_restaurant uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_tz text; v_out jsonb;
begin
  if not can(p_restaurant, 'reports') then raise exception 'You do not have permission to see reports'; end if;
  select time_zone into v_tz from restaurants where id = p_restaurant;
  with lines as (
    select x.id, x.stylist_id, x.menu_item_id, x.name, x.qty, m.category_id, c.name as category,
           (m.duration_min is not null) as is_service,
           x.line_total * case when o.subtotal > 0 then greatest(o.subtotal - o.discount, 0) / o.subtotal else 1 end as net
      from orders o
      join order_items x on x.order_id = o.id
      left join menu_items m on m.id = x.menu_item_id
      left join categories c on c.id = m.category_id
     where o.restaurant_id = p_restaurant and o.status = 'settled'
       and (o.settled_at at time zone v_tz)::date between p_from and p_to
       and x.stylist_id is not null
       and not exists (select 1 from offers f where f.sell_item_id = x.menu_item_id)
  ), back as (
    select ri.order_item_id, sum(ri.amount) as amt, sum(ri.qty) as qty
      from return_items ri where ri.order_item_id in (select id from lines) group by ri.order_item_id
  ), rated as (
    select l.*, greatest(l.net - coalesce(b.amt, 0), 0) as earned_on, greatest(l.qty - coalesce(b.qty, 0), 0) as qty_kept,
           coalesce(cr.pct, case when l.is_service then s.service_pct else s.product_pct end) as pct
      from lines l
      join stylists s on s.id = l.stylist_id
      left join back b on b.order_item_id = l.id
      left join commission_rates cr on cr.stylist_id = l.stylist_id and cr.category_id = l.category_id
  ), per_cat as (
    select stylist_id, coalesce(category, 'Other') as category, pct, is_service,
           sum(qty_kept) as qty, round(sum(earned_on), 2) as sales, round(sum(earned_on * pct / 100), 2) as commission
      from rated group by stylist_id, coalesce(category, 'Other'), pct, is_service
  )
  select coalesce(jsonb_agg(row_to_json(t) order by t.sales desc), '[]') into v_out
    from (
      select s.id, s.name, s.service_pct, s.product_pct, s.active,
             coalesce(sum(p.qty) filter (where p.is_service), 0) as services,
             coalesce(sum(p.sales) filter (where p.is_service), 0) as service_sales,
             coalesce(sum(p.sales) filter (where not p.is_service), 0) as product_sales,
             coalesce(sum(p.sales), 0) as sales,
             coalesce(sum(p.commission), 0) as commission,
             coalesce(jsonb_agg(jsonb_build_object('category', p.category, 'pct', p.pct, 'qty', p.qty, 'sales', p.sales,
                                                   'commission', p.commission, 'service', p.is_service)
                                order by p.sales desc) filter (where p.stylist_id is not null), '[]') as lines
        from stylists s left join per_cat p on p.stylist_id = s.id
       where s.restaurant_id = p_restaurant
       group by s.id
      having s.active or coalesce(sum(p.sales), 0) > 0
    ) t;
  return jsonb_build_object(
    'stylists', v_out,
    'unassigned', (select coalesce(round(sum(x.line_total), 2), 0) from orders o join order_items x on x.order_id = o.id
                    join menu_items m on m.id = x.menu_item_id
                   where o.restaurant_id = p_restaurant and o.status = 'settled' and x.stylist_id is null and m.duration_min is not null
                     and (o.settled_at at time zone v_tz)::date between p_from and p_to));
end;
$$;
revoke execute on function public.commission_report(uuid, date, date) from public, anon;
grant  execute on function public.commission_report(uuid, date, date) to authenticated;
