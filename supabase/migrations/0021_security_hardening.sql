-- =====================================================================
-- Security and correctness review (Dec 2026)
--  * Direct table writes cannot change protected numbers: invoice numbers,
--    loyalty points, stock quantity, staff roles. These only change
--    through the app's own functions, which keep a history.
--  * Staff limit cannot be bypassed by making staff "owners".
--  * Invites join only confirmed email addresses.
--  * Payments cannot be more than the bill.
--  * Wholesale/contractor prices need discount permission (or the client's saved level).
--  * Phone numbers are stored in one format per country; GSTIN / TRN checked.
--  * UAE: every standard item is 5% VAT, whatever rate it had before.
--  * Client PIN: 6 digits for new PINs, longer lock-outs, no hints about which numbers exist.
--  * Photo uploads: images only, 2 MB.
-- =====================================================================

alter function public.price_at_level(public.menu_items, text) set search_path = public;

-- Triggers that check who is writing run as the caller (security invoker), so
-- current_user is 'authenticated' for a direct write from the app and the owner
-- role when the write comes from one of our own functions.

-- ---------- Tax number format by country ----------
create or replace function public.tax_id_ok(p_country text, p_id text)
returns boolean
language sql immutable set search_path = public
as $$
  select p_id is null or p_id = '' or case when p_country = 'AE' then p_id ~ '^[0-9]{15}$'
                                          else p_id ~ '^[0-9]{2}[A-Z0-9]{13}$' end;
$$;

-- ---------- Business: invoice counters only move through billing ----------
create or replace function public.protect_plan_fields()
returns trigger
language plpgsql security invoker set search_path = public
as $$
begin
  -- Counters: only the app's own functions (which run as the owner role) move them.
  if current_user in ('authenticated', 'anon')
     and (new.bill_seq is distinct from old.bill_seq or new.quote_seq is distinct from old.quote_seq
          or new.challan_seq is distinct from old.challan_seq or new.return_seq is distinct from old.return_seq
          or new.created_at is distinct from old.created_at or new.id is distinct from old.id) then
    raise exception 'Bill and document numbers cannot be changed';
  end if;
  if new.gstin is distinct from old.gstin and not tax_id_ok(new.country, nullif(upper(trim(new.gstin)), '')) then
    raise exception '%', case when new.country = 'AE' then 'TRN should be 15 digits' else 'GSTIN should be 15 characters, like 32ABCDE1234F1Z5' end;
  end if;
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

-- ---------- Settings: UAE VAT is 5% ----------
create or replace function public.settings_rules()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if (select country from restaurants where id = new.restaurant_id) = 'AE' then
    new.gst_rate := 5;
  end if;
  return new;
end;
$$;
drop trigger if exists b_settings_rules on public.restaurant_settings;
create trigger b_settings_rules before insert or update on public.restaurant_settings
  for each row execute function public.settings_rules();
revoke execute on function public.settings_rules() from public, anon, authenticated;

-- ---------- Items: UAE rate, stock only through stock functions ----------
create or replace function public.item_rules()
returns trigger
language plpgsql security invoker set search_path = public
as $$
declare v_country text;
begin
  select country into v_country from restaurants where id = new.restaurant_id;
  if v_country = 'AE' then
    new.tax_rate := case when coalesce(new.tax_category, 'standard') = 'standard' then 5 else 0 end;
  end if;
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.stock_qty := 0;
    elsif new.stock_qty is distinct from old.stock_qty then
      raise exception 'Change stock from the Stock page (opening stock, adjust or purchase)';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists b_item_rules on public.menu_items;
create trigger b_item_rules before insert or update on public.menu_items
  for each row execute function public.item_rules();
revoke execute on function public.item_rules() from public, anon, authenticated;

-- Each bill / quotation line: category and the right rate for the country.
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
  elsif v_country = 'AE' then
    new.tax_rate := 5;
  end if;
  return new;
end;
$$;

-- ---------- Customers: one phone format, valid tax number, protected numbers ----------
create or replace function public.customer_rules()
returns trigger
language plpgsql security invoker set search_path = public
as $$
declare v_country text;
begin
  select country into v_country from restaurants where id = new.restaurant_id;
  if tg_op = 'INSERT' or new.phone is distinct from old.phone then
    new.phone := coalesce(norm_phone(v_country, new.phone), nullif(regexp_replace(coalesce(new.phone, ''), '[^0-9+]', '', 'g'), ''));
  end if;
  new.gstin := nullif(upper(regexp_replace(coalesce(new.gstin, ''), '\s', '', 'g')), '');
  if (tg_op = 'INSERT' or new.gstin is distinct from old.gstin) and not tax_id_ok(v_country, new.gstin) then
    raise exception '%', case when v_country = 'AE' then 'TRN should be 15 digits' else 'GSTIN should be 15 characters, like 32ABCDE1234F1Z5' end;
  end if;
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.points := 0;
      if not can(new.restaurant_id, 'customers') then
        new.opening_balance := 0; new.credit_limit := null; new.price_level := 'retail';
      end if;
    else
      if new.points is distinct from old.points then
        raise exception 'Change points with "Add or take away points" so they are recorded';
      end if;
      if new.restaurant_id is distinct from old.restaurant_id then raise exception 'Not allowed'; end if;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists b_customer_rules on public.customers;
create trigger b_customer_rules before insert or update on public.customers
  for each row execute function public.customer_rules();
revoke execute on function public.customer_rules() from public, anon, authenticated;

-- Store existing phone numbers in the country format (no duplicates were found).
update public.customers c set phone = norm_phone(r.country, c.phone)
  from public.restaurants r
 where r.id = c.restaurant_id and norm_phone(r.country, c.phone) is not null and norm_phone(r.country, c.phone) <> c.phone
   and not exists (select 1 from public.customers d where d.restaurant_id = c.restaurant_id and d.phone = norm_phone(r.country, c.phone));

-- ---------- Staff: join by invite only; roles and limits cannot be bypassed ----------
create or replace function public.staff_rules()
returns trigger
language plpgsql security invoker set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') or is_platform_admin() then return new; end if;
  if tg_table_name = 'staff_members' then
    if tg_op = 'INSERT' then raise exception 'Add staff by inviting their email'; end if;
    if new.role is distinct from old.role or new.user_id is distinct from old.user_id
       or new.restaurant_id is distinct from old.restaurant_id or new.email is distinct from old.email then
      raise exception 'Only your software provider can change an owner or move a login';
    end if;
  else -- staff_invites
    if new.role = 'owner' then raise exception 'Only your software provider can add an owner'; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists a_staff_rules on public.staff_members;
create trigger a_staff_rules before insert or update on public.staff_members
  for each row execute function public.staff_rules();
drop trigger if exists a_staff_rules on public.staff_invites;
create trigger a_staff_rules before insert or update on public.staff_invites
  for each row execute function public.staff_rules();
revoke execute on function public.staff_rules() from public, anon, authenticated;

-- Every login counts towards the plan except the main owner.
create or replace function public.check_staff_limit()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_max integer; v_used integer; v_main uuid;
begin
  if auth.uid() is null or is_platform_admin() then return new; end if;
  if tg_table_name = 'staff_members' then
    if tg_op = 'INSERT' then return new; end if; -- joins come from invites, already counted
    if not (new.active and not old.active) then return new; end if;
  end if;
  select max_staff into v_max from restaurants where id = new.restaurant_id;
  select user_id into v_main from staff_members
   where restaurant_id = new.restaurant_id and role = 'owner' order by created_at, user_id limit 1;
  select (select count(*) from staff_members where restaurant_id = new.restaurant_id and active
             and user_id is distinct from v_main
             and user_id::text is distinct from (to_jsonb(new) ->> 'user_id'))
       + (select count(*) from staff_invites where restaurant_id = new.restaurant_id
            and (tg_table_name <> 'staff_invites' or email is distinct from (to_jsonb(new) ->> 'email')))
    into v_used;
  if v_used >= v_max then
    raise exception 'Your plan allows % staff logins. Contact your software provider for more.', v_max;
  end if;
  return new;
end;
$$;

-- Only a confirmed email address can take up an invite.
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
  select lower(email) into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then return 0; end if;
  for i in select * from staff_invites where email = v_email loop
    insert into staff_members (restaurant_id, user_id, role, email, display_name, title, perms)
    values (i.restaurant_id, auth.uid(), i.role, v_email, i.display_name,
            coalesce(i.title, case when i.role = 'owner' then 'Owner' end), i.perms)
    on conflict (restaurant_id, user_id) do nothing;
    delete from staff_invites where id = i.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- ---------- Billing ----------
do $do$
declare d text;
begin
  -- Payments cannot be more than the bill (cash change goes in "tendered").
  d := pg_get_functiondef('public.settle_order(uuid, jsonb, numeric, jsonb)'::regprocedure);
  if position('is more than the bill total' in d) = 0 then
    d := replace(d,
      E'    raise exception ''Payment (%) is less than the bill total (%)'', v_paid, v_order.total;\n  end if;\n',
      E'    raise exception ''Payment (%) is less than the bill total (%)'', v_paid, v_order.total;\n  end if;\n'
      || E'  if v_paid > v_order.total + 0.009 then\n'
      || E'    raise exception ''Payment (%) is more than the bill total (%)'', v_paid, v_order.total;\n  end if;\n');
    if position('is more than the bill total' in d) = 0 then raise exception 'Could not patch settle_order'; end if;
    execute d;
  end if;

  -- Wholesale / contractor prices need discount permission or the client's saved price level.
  -- GSTIN / TRN on the bill must be valid for the country.
  d := pg_get_functiondef('public.save_order(uuid, uuid, order_type, uuid, jsonb, text, jsonb, order_status, boolean)'::regprocedure);
  if position('tax_id_ok' in d) = 0 then
    d := replace(d,
      E'  if v_level not in (''retail'', ''wholesale'', ''contractor'') then v_level := ''retail''; end if;\n',
      E'  if v_level not in (''retail'', ''wholesale'', ''contractor'') then v_level := ''retail''; end if;\n'
      || E'  if v_level <> ''retail'' and not can(p_restaurant, ''discount'') and not exists (\n'
      || E'       select 1 from customers cu where cu.restaurant_id = p_restaurant and cu.price_level = v_level\n'
      || E'          and cu.phone = coalesce(norm_phone((select country from restaurants where id = p_restaurant), p_customer ->> ''phone''),\n'
      || E'                                  regexp_replace(coalesce(p_customer ->> ''phone'', ''''), ''[^0-9+]'', '''', ''g''))) then\n'
      || E'    raise exception ''You do not have permission to give % prices'', v_level;\n'
      || E'  end if;\n'
      || E'  if not tax_id_ok((select country from restaurants where id = p_restaurant), nullif(upper(trim(p_customer ->> ''gstin'')), '''')) then\n'
      || E'    raise exception ''Check the customer''''s GSTIN / TRN'';\n'
      || E'  end if;\n');
    if position('tax_id_ok' in d) = 0 then raise exception 'Could not patch save_order'; end if;
    execute d;
  end if;

  -- Client PINs: 6 digits from now on (old 4-digit PINs keep working).
  d := pg_get_functiondef('public.set_client_pin(uuid)'::regprocedure);
  if position('1000000' in d) = 0 then
    d := replace(d, E'::bigint) % 10000)::text, 4, ''0'');', E'::bigint) % 1000000)::text, 6, ''0'');');
    if position('1000000' in d) = 0 then raise exception 'Could not patch set_client_pin'; end if;
    execute d;
  end if;
end
$do$;

-- Client sign-in: one message for every failure, and longer lock-outs.
create or replace function public.client_login(p_slug text, p_phone text, p_pin text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_rid uuid; v_phone text; c customers%rowtype; p client_pins%rowtype; v_token text; v_fails integer;
  v_bad constant text := 'Wrong mobile number or PIN. No PIN yet? Ask us to send one.';
begin
  select r.id into v_rid from restaurants r
   where r.booking_slug = lower(p_slug) and r.status <> 'suspended' and (r.valid_until is null or r.valid_until > now());
  if v_rid is null then return jsonb_build_object('error', 'This page is not available.'); end if;
  v_phone := norm_phone((select country from restaurants where id = v_rid), p_phone);
  if v_phone is null then return jsonb_build_object('error', 'Enter a valid mobile number.'); end if;
  select cu.* into c from customers cu join client_pins cp on cp.customer_id = cu.id
   where cu.restaurant_id = v_rid and norm_phone((select country from restaurants where id = v_rid), cu.phone) = v_phone
   order by cp.set_at desc limit 1;
  if c.id is null then return jsonb_build_object('error', v_bad); end if;
  select * into p from client_pins where customer_id = c.id for update;
  if p.locked_until > now() then
    return jsonb_build_object('error', case when p.fails >= 15 then 'This login is locked. Ask us to send you a new PIN.'
                                            else 'Too many wrong tries. Please try again later.' end);
  end if;
  if p.pin_hash <> pin_digest(p.salt, coalesce(p_pin, '')) then
    v_fails := p.fails + 1;
    update client_pins set fails = v_fails,
           locked_until = case when v_fails >= 15 then now() + interval '100 years'
                               when v_fails >= 10 then now() + interval '24 hours'
                               when v_fails >= 5  then now() + interval '15 minutes' end
     where customer_id = c.id;
    return jsonb_build_object('error', case when v_fails >= 5 then 'Too many wrong tries. Please try again later.' else v_bad end);
  end if;
  update client_pins set fails = 0, locked_until = null, last_login = now() where customer_id = c.id;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into client_sessions (token_hash, customer_id, expires_at)
  values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), c.id, now() + interval '90 days');
  delete from client_sessions where customer_id = c.id and expires_at < now();
  return jsonb_build_object('token', v_token);
end;
$$;

-- ---------- UAE switch: items move to 5% too ----------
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
  -- item rates: the item trigger sets 5% / 0% for the UAE
  update menu_items set tax_rate = tax_rate where restaurant_id = p_id;
end;
$$;

-- Any UAE business made before this: items to 5%.
update public.menu_items m set tax_rate = tax_rate from public.restaurants r where r.id = m.restaurant_id and r.country = 'AE';
update public.restaurant_settings s set gst_rate = gst_rate from public.restaurants r where r.id = s.restaurant_id and r.country = 'AE';

-- ---------- VAT return: 12-month sales watch takes off returns ----------
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.vat_return(uuid, date, date)'::regprocedure);
  if position('rolling returns' in d) = 0 then
    d := replace(d,
      E'                       and o.settled_at > now() - interval ''12 months'')\n',
      E'                       and o.settled_at > now() - interval ''12 months'')\n'
      || E'                 - (select coalesce(sum(ri.amount), 0) /* rolling returns */ from sales_returns sr join return_items ri on ri.return_id = sr.id\n'
      || E'                     where sr.restaurant_id = p_restaurant and ri.tax_category in (''standard'', ''zero'')\n'
      || E'                       and sr.created_at > now() - interval ''12 months'')\n');
    if position('rolling returns' in d) = 0 then raise exception 'Could not patch vat_return'; end if;
    execute d;
  end if;
end
$do$;

-- ---------- Photo uploads: images only, up to 2 MB ----------
update storage.buckets set file_size_limit = 2097152,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
 where id = 'menu-images';
