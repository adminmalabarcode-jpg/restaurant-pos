-- =====================================================================
-- Country support: India (GST, ₹) and UAE (VAT 5%, AED), set per business
-- by the software provider in the Control Center.
--
-- UAE rules followed (Federal Decree-Law 8 of 2017 and Executive Regulation):
--  * 5% standard rate; items can be zero-rated, exempt or out of scope
--  * prices shown to consumers must include VAT (prices_include_tax)
--  * Tax Invoice with supplier TRN; full invoice when the buyer has a TRN
--  * Tax Credit Note for returns
--  * VAT return (Form 201): standard-rated sales by emirate, zero-rated,
--    exempt, purchases (input VAT), net payable
--  * optional service charge / municipality fee, VAT charged on top of them
-- India behaviour is unchanged.
-- =====================================================================

-- ---------- Business ----------
alter table public.restaurants
  add column if not exists country text not null default 'IN' check (country in ('IN', 'AE')),
  add column if not exists emirate text check (emirate is null or emirate in
    ('abu_dhabi', 'dubai', 'sharjah', 'ajman', 'umm_al_quwain', 'ras_al_khaimah', 'fujairah')),
  add column if not exists name_ar text,
  add column if not exists address_ar text,
  add column if not exists vat_registered boolean not null default true;

alter table public.restaurant_settings
  add column if not exists prices_include_tax boolean not null default false,
  add column if not exists service_charge_pct numeric(5,2) not null default 0 check (service_charge_pct between 0 and 30),
  add column if not exists municipality_fee_pct numeric(5,2) not null default 0 check (municipality_fee_pct between 0 and 30),
  add column if not exists vat_period text not null default 'quarterly' check (vat_period in ('monthly', 'quarterly')),
  add column if not exists vat_first_month smallint not null default 1 check (vat_first_month between 1 and 12),
  add column if not exists invoice_lang text not null default 'en' check (invoice_lang in ('en', 'en_ar'));

-- ---------- Items, lines, bills ----------
alter table public.menu_items
  add column if not exists tax_category text not null default 'standard'
    check (tax_category in ('standard', 'zero', 'exempt', 'out_of_scope'));
alter table public.order_items
  add column if not exists tax_category text not null default 'standard',
  add column if not exists net_amount numeric(12,2),   -- taxable value of the line before fees
  add column if not exists fee_amount numeric(12,2),   -- service charge + municipality fee on the line
  add column if not exists tax_amount numeric(12,2);   -- VAT/GST of the line
alter table public.quote_items
  add column if not exists tax_category text not null default 'standard';
alter table public.orders
  add column if not exists service_charge numeric(12,2) not null default 0,
  add column if not exists municipality_fee numeric(12,2) not null default 0,
  add column if not exists delivery_tax numeric(12,2) not null default 0,
  add column if not exists tax_inclusive boolean not null default false;

-- Only the software provider changes the country (with the plan fields).
create or replace function public.protect_plan_fields()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or is_platform_admin() then return new; end if;
  if new.business_type   is distinct from old.business_type
  or new.status          is distinct from old.status
  or new.valid_until     is distinct from old.valid_until
  or new.allowed_modules is distinct from old.allowed_modules
  or new.max_staff       is distinct from old.max_staff
  or new.country         is distinct from old.country
  or new.time_zone       is distinct from old.time_zone then
    raise exception 'Only your software provider can change the plan, type, country or limits';
  end if;
  return new;
end;
$$;

-- Control Center: switch a business between India and UAE (sets money, time and tax defaults).
create or replace function public.admin_set_country(p_id uuid, p_country text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'Not allowed'; end if;
  if p_country not in ('IN', 'AE') then raise exception 'Unknown country'; end if;
  update restaurants set country = p_country,
         time_zone = case p_country when 'AE' then 'Asia/Dubai' else 'Asia/Kolkata' end,
         upi_id = case when p_country = 'AE' then null else upi_id end
   where id = p_id;
  if not found then raise exception 'Business not found'; end if;
  update restaurant_settings set
    gst_rate = 5,
    prices_include_tax = (p_country = 'AE'),
    invoice_lang = case when p_country = 'AE' then 'en_ar' else 'en' end,
    service_charge_pct = case when p_country = 'AE' then service_charge_pct else 0 end,
    municipality_fee_pct = case when p_country = 'AE' then municipality_fee_pct else 0 end
  where restaurant_id = p_id;
end;
$$;
revoke execute on function public.admin_set_country(uuid, text) from public, anon;
grant  execute on function public.admin_set_country(uuid, text) to authenticated;

-- ---------- Each new line takes the item's tax category ----------
create or replace function public.line_tax_category()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_cat text; v_country text; v_reg boolean;
begin
  select coalesce(m.tax_category, 'standard') into v_cat from menu_items m where m.id = new.menu_item_id;
  select country, vat_registered into v_country, v_reg from restaurants where id = new.restaurant_id;
  new.tax_category := coalesce(v_cat, 'standard');
  if new.tax_category <> 'standard' or (v_country = 'AE' and not v_reg) then
    new.tax_rate := 0;
  end if;
  return new;
end;
$$;
drop trigger if exists a_line_tax_category on public.order_items;
create trigger a_line_tax_category before insert on public.order_items
  for each row execute function public.line_tax_category();
drop trigger if exists a_line_tax_category on public.quote_items;
create trigger a_line_tax_category before insert on public.quote_items
  for each row execute function public.line_tax_category();
revoke execute on function public.line_tax_category() from public, anon, authenticated;

-- ---------- Bill maths (one place for both saving and the payment screen) ----------
-- Returns the bill totals for a discount. With p_apply it also stores each line's
-- net, fee and tax, and the lines add up exactly to the bill.
--  * India / no fees / prices without tax: the same sums as before.
--  * Prices with tax (UAE): each line's price already holds fees and VAT; they are taken out.
--  * Fees: service charge and municipality fee on the net, VAT on net + fees.
create or replace function public.bill_math(p_order uuid, p_discount numeric, p_apply boolean)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  o orders%rowtype; s restaurant_settings%rowtype; r restaurants%rowtype;
  v_sub numeric; v_base numeric; f numeric; v_sc numeric := 0; v_mf numeric := 0; v_tax numeric := 0;
  v_incl boolean; v_sp numeric; v_mp numeric; v_gross numeric; v_left numeric;
  l record; v_net numeric; v_lsc numeric; v_lmf numeric; v_ltax numeric; v_amt numeric;
  v_dtax numeric := 0; v_total numeric; v_net_sum numeric := 0; v_big uuid; v_legacy boolean;
  v_taxsum numeric;
begin
  select * into o from orders where id = p_order;
  select * into s from restaurant_settings where restaurant_id = o.restaurant_id;
  select * into r from restaurants where id = o.restaurant_id;
  v_incl := coalesce(s.prices_include_tax, false);
  v_sp := coalesce(s.service_charge_pct, 0) / 100;
  v_mp := coalesce(s.municipality_fee_pct, 0) / 100;
  select coalesce(sum(line_total), 0) into v_sub from order_items where order_id = p_order;
  v_base := greatest(v_sub - coalesce(p_discount, 0), 0);
  f := case when v_sub > 0 then v_base / v_sub else 0 end;
  v_legacy := not v_incl and v_sp = 0 and v_mp = 0;

  if v_legacy then
    -- Same as before: tax on the discounted lines, rounded once for the bill.
    select coalesce(sum(line_total * tax_rate), 0) into v_taxsum from order_items where order_id = p_order;
    v_tax := case when v_sub > 0 then round(v_taxsum / 100 * f, 2) else 0 end;
    if p_apply then
      update order_items set net_amount = round(line_total * f, 2), fee_amount = 0,
             tax_amount = round(round(line_total * f, 2) * tax_rate / 100, 2)
       where order_id = p_order;
      -- any rounding fils go on the biggest taxed line, so lines add up to the bill
      v_left := v_tax - (select coalesce(sum(tax_amount), 0) from order_items where order_id = p_order);
      if v_left <> 0 then
        update order_items set tax_amount = tax_amount + v_left
         where id = (select id from order_items where order_id = p_order and tax_rate > 0 order by line_total * tax_rate desc, id limit 1);
      end if;
    end if;
  else
    v_left := round(v_base, 2);
    select id into v_big from order_items where order_id = p_order order by line_total desc, id limit 1;
    for l in select id, line_total, tax_rate from order_items where order_id = p_order order by line_total desc, id loop
      v_amt := round(l.line_total * f, 2);
      if l.id = v_big then
        -- the biggest line takes the rounding so lines add up to the discounted subtotal
        v_amt := round(v_base, 2) - (select coalesce(sum(round(x.line_total * f, 2)), 0) from order_items x where x.order_id = p_order and x.id <> v_big);
      end if;
      if v_incl then
        v_net := round(v_amt / ((1 + v_sp + v_mp) * (1 + l.tax_rate / 100)), 2);
        v_lsc := round(v_net * v_sp, 2);
        v_lmf := round(v_net * v_mp, 2);
        v_ltax := v_amt - v_net - v_lsc - v_lmf;
        if l.tax_rate = 0 then
          -- no VAT on this line: rounding fils stay in its value
          v_net := v_net + v_ltax;
          v_ltax := 0;
        end if;
      else
        v_net := v_amt;
        v_lsc := round(v_net * v_sp, 2);
        v_lmf := round(v_net * v_mp, 2);
        v_ltax := round((v_net + v_lsc + v_lmf) * l.tax_rate / 100, 2);
      end if;
      v_sc := v_sc + v_lsc; v_mf := v_mf + v_lmf; v_tax := v_tax + v_ltax; v_net_sum := v_net_sum + v_net;
      if p_apply then
        update order_items set net_amount = v_net, fee_amount = v_lsc + v_lmf, tax_amount = v_ltax where id = l.id;
      end if;
    end loop;
  end if;

  -- UAE: delivery is a standard-rated charge too.
  if r.country = 'AE' and r.vat_registered and o.delivery_fee > 0 then
    v_dtax := case when v_incl then round(o.delivery_fee * s.gst_rate / (100 + s.gst_rate), 2)
                   else round(o.delivery_fee * s.gst_rate / 100, 2) end;
  end if;

  if v_incl then
    v_total := round(v_base, 2) + o.delivery_fee;
  else
    v_total := round(v_base, 2) + v_sc + v_mf + v_tax + o.delivery_fee + v_dtax;
  end if;

  return jsonb_build_object('subtotal', round(v_sub, 2), 'discount', round(coalesce(p_discount, 0), 2),
    'service_charge', v_sc, 'municipality_fee', v_mf, 'tax', v_tax + v_dtax, 'delivery_tax', v_dtax,
    'delivery_fee', o.delivery_fee, 'total', round(v_total, 2), 'inclusive', v_incl);
end;
$$;
revoke execute on function public.bill_math(uuid, numeric, boolean) from public, anon, authenticated;

create or replace function public.recalc_order(p_order_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare o orders%rowtype; b jsonb;
begin
  select * into o from orders where id = p_order_id;
  b := bill_math(p_order_id, o.discount, true);
  update orders set
    subtotal = (b ->> 'subtotal')::numeric,
    service_charge = (b ->> 'service_charge')::numeric,
    municipality_fee = (b ->> 'municipality_fee')::numeric,
    delivery_tax = (b ->> 'delivery_tax')::numeric,
    tax = (b ->> 'tax')::numeric,
    total = (b ->> 'total')::numeric,
    tax_inclusive = (b ->> 'inclusive')::boolean
  where id = p_order_id;
end;
$$;

-- Payment screen: what the bill comes to with this discount (nothing is saved).
create or replace function public.bill_preview(p_order uuid, p_discount numeric)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_rid uuid;
begin
  select restaurant_id into v_rid from orders where id = p_order;
  if v_rid is null or not is_staff(v_rid) then raise exception 'Order not found'; end if;
  return bill_math(p_order, p_discount, false);
end;
$$;
revoke execute on function public.bill_preview(uuid, numeric) from public, anon;
grant  execute on function public.bill_preview(uuid, numeric) to authenticated;

-- Fill line amounts for bills made before this change (India sums, unchanged totals).
do $$
declare x record;
begin
  for x in select id from orders where id in (select distinct order_id from order_items where net_amount is null) loop
    perform bill_math(x.id, (select discount from orders where id = x.id), true);
  end loop;
end
$$;

-- ---------- Returns use the line's real taxable value and tax ----------
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.create_return(uuid, jsonb, text, text)'::regprocedure);
  if position('net_amount' in d) = 0 then
    d := replace(d, E'    v_amt := round(oi.unit_price * v_qty * v_scale, 2);\n',
      E'    v_amt := round((coalesce(oi.net_amount, oi.unit_price * oi.qty * v_scale) + coalesce(oi.fee_amount, 0)) * v_qty / oi.qty, 2);\n');
    d := replace(d, E'    v_tax := round(v_amt * oi.tax_rate / 100, 2);\n',
      E'    v_tax := round(coalesce(oi.tax_amount, oi.unit_price * oi.qty * v_scale * oi.tax_rate / 100) * v_qty / oi.qty, 2);\n');
    if position('oi.net_amount' in d) = 0 or position('oi.tax_amount' in d) = 0 then
      raise exception 'Could not patch create_return';
    end if;
    execute d;
  end if;
end
$do$;
alter table public.return_items add column if not exists tax_category text not null default 'standard';
create or replace function public.return_line_category()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  select tax_category into new.tax_category from order_items where id = new.order_item_id;
  new.tax_category := coalesce(new.tax_category, 'standard');
  return new;
end;
$$;
drop trigger if exists a_return_line_category on public.return_items;
create trigger a_return_line_category before insert on public.return_items
  for each row execute function public.return_line_category();
revoke execute on function public.return_line_category() from public, anon, authenticated;

-- ---------- Phone numbers by country ----------
-- India: 10 digits. UAE mobiles: 05XXXXXXXX (stored with the leading 0).
create or replace function public.norm_phone(p_country text, p_phone text)
returns text
language plpgsql immutable set search_path = public
as $$
declare d text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  if p_country = 'AE' then
    if d like '00971%' then d := substr(d, 6); elsif d like '971%' then d := substr(d, 4); end if;
    if d like '0%' then d := substr(d, 2); end if;
    if length(d) = 9 and d like '5%' then return '0' || d; end if;
    return null;
  end if;
  if length(d) = 12 and d like '91%' then d := substr(d, 3); end if;
  if length(d) = 11 and d like '0%' then d := substr(d, 2); end if;
  if length(d) = 10 then return d; end if;
  return null;
end;
$$;

do $do$
declare d text;
begin
  d := pg_get_functiondef('public.book_online(text, text, text, date, text, uuid, jsonb)'::regprocedure);
  if position('norm_phone' in d) = 0 then
    d := replace(d,
      E'  v_phone := regexp_replace(coalesce(p_phone, ''''), ''[^0-9]'', '''', ''g'');\n'
      || E'  if length(v_phone) = 12 and v_phone like ''91%'' then v_phone := substr(v_phone, 3); end if;\n'
      || E'  if length(v_phone) <> 10 then raise exception ''Please enter a 10-digit mobile number''; end if;\n',
      E'  v_phone := norm_phone((select country from restaurants where id = v_id), p_phone);\n'
      || E'  if v_phone is null then raise exception ''Please enter a valid mobile number''; end if;\n');
    if position('norm_phone' in d) = 0 then raise exception 'Could not patch book_online'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.client_login(text, text, text)'::regprocedure);
  if position('norm_phone' in d) = 0 then
    d := replace(d,
      E'  v_phone := regexp_replace(coalesce(p_phone, ''''), ''[^0-9]'', '''', ''g'');\n'
      || E'  if length(v_phone) = 12 and v_phone like ''91%'' then v_phone := substr(v_phone, 3); end if;\n'
      || E'  if length(v_phone) <> 10 then return jsonb_build_object(''error'', ''Enter your 10-digit mobile number.''); end if;\n',
      E'  v_phone := norm_phone((select country from restaurants where id = v_rid), p_phone);\n'
      || E'  if v_phone is null then return jsonb_build_object(''error'', ''Enter a valid mobile number.''); end if;\n');
    d := replace(d,
      E'right(regexp_replace(cu.phone, ''[^0-9]'', '''', ''g''), 10) = v_phone',
      E'norm_phone((select country from restaurants where id = v_rid), cu.phone) = v_phone');
    if position('norm_phone((select country from restaurants where id = v_rid), cu.phone)' in d) = 0 then
      raise exception 'Could not patch client_login';
    end if;
    execute d;
  end if;
end
$do$;

-- ---------- VAT return (Form 201) helper ----------
create or replace function public.vat_return(p_restaurant uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_tz text; r restaurants%rowtype; v jsonb;
begin
  if not can(p_restaurant, 'reports') then raise exception 'You do not have permission to see reports'; end if;
  select * into r from restaurants where id = p_restaurant;
  v_tz := r.time_zone;
  with sold as (
    select x.tax_category as cat, coalesce(x.net_amount, x.line_total) + coalesce(x.fee_amount, 0) as amt, coalesce(x.tax_amount, 0) as tax
      from orders o join order_items x on x.order_id = o.id
     where o.restaurant_id = p_restaurant and o.status = 'settled'
       and (o.settled_at at time zone v_tz)::date between p_from and p_to
    union all
    select 'standard', o.delivery_fee - case when o.tax_inclusive then o.delivery_tax else 0 end, o.delivery_tax
      from orders o
     where o.restaurant_id = p_restaurant and o.status = 'settled' and o.delivery_fee > 0
       and (o.settled_at at time zone v_tz)::date between p_from and p_to
  ), back as (
    select ri.tax_category as cat, -ri.amount as amt, -ri.tax as tax
      from sales_returns sr join return_items ri on ri.return_id = sr.id
     where sr.restaurant_id = p_restaurant and (sr.created_at at time zone v_tz)::date between p_from and p_to
  ), outs as (
    select cat, sum(amt) as amt, sum(tax) as tax from (select * from sold union all select * from back) z group by cat
  ), ins as (
    select coalesce(sum(case when pi.tax_rate > 0 then pi.line_total end), 0) as std_amt,
           coalesce(sum(case when pi.tax_rate > 0 then round(pi.line_total * pi.tax_rate / 100, 2) end), 0) as std_tax,
           coalesce(sum(case when pi.tax_rate = 0 then pi.line_total end), 0) as other_amt
      from purchases p join purchase_items pi on pi.purchase_id = p.id
     where p.restaurant_id = p_restaurant and p.bill_date between p_from and p_to
  )
  select jsonb_build_object(
    'country', r.country, 'emirate', r.emirate, 'trn', r.gstin, 'vat_registered', r.vat_registered,
    'from', p_from, 'to', p_to,
    'standard', jsonb_build_object('amount', coalesce((select round(amt, 2) from outs where cat = 'standard'), 0),
                                   'vat', coalesce((select round(tax, 2) from outs where cat = 'standard'), 0)),
    'zero', coalesce((select round(amt, 2) from outs where cat = 'zero'), 0),
    'exempt', coalesce((select round(amt, 2) from outs where cat = 'exempt'), 0),
    'out_of_scope', coalesce((select round(amt, 2) from outs where cat = 'out_of_scope'), 0),
    'returns', jsonb_build_object('amount', coalesce((select round(-sum(amt), 2) from back), 0), 'vat', coalesce((select round(-sum(tax), 2) from back), 0),
                                  'count', (select count(*) from sales_returns sr where sr.restaurant_id = p_restaurant and (sr.created_at at time zone v_tz)::date between p_from and p_to)),
    'purchases', (select jsonb_build_object('amount', round(std_amt, 2), 'vat', round(std_tax, 2), 'other', round(other_amt, 2)) from ins),
    'bills', (select count(*) from orders o where o.restaurant_id = p_restaurant and o.status = 'settled' and (o.settled_at at time zone v_tz)::date between p_from and p_to),
    'service_charge', (select coalesce(sum(service_charge), 0) from orders o where o.restaurant_id = p_restaurant and o.status = 'settled' and (o.settled_at at time zone v_tz)::date between p_from and p_to),
    'municipality_fee', (select coalesce(sum(municipality_fee), 0) from orders o where o.restaurant_id = p_restaurant and o.status = 'settled' and (o.settled_at at time zone v_tz)::date between p_from and p_to),
    -- taxable sales of the last 12 months, to watch the registration thresholds
    'rolling_12m', (select coalesce(sum(coalesce(x.net_amount, x.line_total) + coalesce(x.fee_amount, 0)), 0)
                      from orders o join order_items x on x.order_id = o.id
                     where o.restaurant_id = p_restaurant and o.status = 'settled' and x.tax_category in ('standard', 'zero')
                       and o.settled_at > now() - interval '12 months')
  ) into v;
  return v;
end;
$$;
revoke execute on function public.vat_return(uuid, date, date) from public, anon;
grant  execute on function public.vat_return(uuid, date, date) to authenticated;

-- ---------- Control Center: country in the list, sales per currency ----------
drop function if exists public.admin_list_businesses();
create function public.admin_list_businesses()
returns table(id uuid, name text, business_type text, status text, valid_until timestamptz, allowed_modules jsonb, max_staff integer,
              created_at timestamptz, owner_email text, owner_pending boolean, staff_count bigint, bills_today bigint, sales_today numeric,
              last_bill_at timestamptz, brand_color text, logo_url text, phone text, address text, item_count bigint, bills_total bigint,
              sales_30d numeric, country text)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'Not allowed'; end if;
  return query
    select r.id, r.name, r.business_type, r.status, r.valid_until, r.allowed_modules, r.max_staff, r.created_at,
           coalesce(
             (select s.email from staff_members s where s.restaurant_id = r.id and s.role = 'owner' order by s.created_at limit 1),
             (select i.email from staff_invites i where i.restaurant_id = r.id and i.role = 'owner' limit 1)),
           not exists (select 1 from staff_members s where s.restaurant_id = r.id and s.role = 'owner'),
           (select count(*) from staff_members s where s.restaurant_id = r.id and s.role <> 'owner' and s.active),
           (select count(*) from orders o where o.restaurant_id = r.id and o.status = 'settled'
               and o.settled_at >= (date_trunc('day', now() at time zone r.time_zone) at time zone r.time_zone)),
           (select coalesce(sum(o.total), 0) from orders o where o.restaurant_id = r.id and o.status = 'settled'
               and o.settled_at >= (date_trunc('day', now() at time zone r.time_zone) at time zone r.time_zone)),
           (select max(o.created_at) from orders o where o.restaurant_id = r.id),
           r.brand_color, r.logo_url, r.phone, r.address,
           (select count(*) from menu_items m where m.restaurant_id = r.id),
           (select count(*) from orders o where o.restaurant_id = r.id and o.status = 'settled'),
           (select coalesce(sum(o.total), 0) from orders o where o.restaurant_id = r.id and o.status = 'settled'
               and o.settled_at >= now() - interval '30 days'),
           r.country
      from restaurants r
     order by r.created_at desc;
end;
$$;
revoke execute on function public.admin_list_businesses() from public, anon;
grant  execute on function public.admin_list_businesses() to authenticated;

drop function if exists public.admin_daily_sales(integer);
drop function if exists public.admin_daily_sales(integer, text);
create function public.admin_daily_sales(p_days integer default 14, p_country text default 'IN')
returns table(day date, bills bigint, sales numeric)
language plpgsql stable security definer set search_path = public
as $$
declare v_tz text := case when p_country = 'AE' then 'Asia/Dubai' else 'Asia/Kolkata' end;
begin
  if not is_platform_admin() then raise exception 'Not allowed'; end if;
  return query
    select d::date, count(o.id), coalesce(sum(o.total), 0)
      from generate_series((now() at time zone v_tz)::date - (greatest(p_days, 1) - 1), (now() at time zone v_tz)::date, interval '1 day') d
      left join (select o2.* from orders o2 join restaurants r on r.id = o2.restaurant_id where r.country = p_country) o
        on o.status = 'settled' and (o.settled_at at time zone v_tz)::date = d::date
     group by d
     order by d;
end;
$$;
revoke execute on function public.admin_daily_sales(integer, text) from public, anon;
grant  execute on function public.admin_daily_sales(integer, text) to authenticated;

-- ---------- Public pages know the business's country and time ----------
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.booking_info(text)'::regprocedure);
  if position('''country''' in d) = 0 then
    d := replace(d, E'''time_zone'', r.time_zone,', E'''time_zone'', r.time_zone, ''country'', r.country,');
    if position('''country''' in d) = 0 then raise exception 'Could not patch booking_info'; end if;
    execute d;
  end if;
  d := pg_get_functiondef('public.client_portal(text)'::regprocedure);
  if position('''country''' in d) = 0 then
    d := replace(d, E'''sidebar_color'', r.sidebar_color),', E'''sidebar_color'', r.sidebar_color, ''country'', r.country, ''time_zone'', r.time_zone),');
    if position('''country''' in d) = 0 then raise exception 'Could not patch client_portal'; end if;
    execute d;
  end if;
end
$do$;

-- ---------- Quotations: no VAT on zero-rated / exempt items ----------
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.save_quote(uuid, uuid, jsonb, jsonb, text, integer, text)'::regprocedure);
  if position('tax_category' in d) = 0 then
    d := replace(d, E'    v_tr := coalesce(v_menu.tax_rate, v_rate, 0);\n',
      E'    v_tr := case when coalesce(v_menu.tax_category, ''standard'') <> ''standard''\n'
      || E'                   or exists (select 1 from restaurants where id = p_restaurant and country = ''AE'' and not vat_registered)\n'
      || E'                 then 0 else coalesce(v_menu.tax_rate, v_rate, 0) end;\n');
    if position('tax_category' in d) = 0 then raise exception 'Could not patch save_quote'; end if;
    execute d;
  end if;
end
$do$;
