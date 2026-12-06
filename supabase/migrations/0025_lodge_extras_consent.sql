-- Lodge, part 2: room extras (extra bed, fan…), guest consent forms signed online, and a free-room search for walk-ins.

-- ---------- Extras ----------
create table if not exists public.room_extras (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  price numeric(12,2) not null default 0 check (price >= 0),
  per_night boolean not null default true,
  tax_rate numeric(5,2) check (tax_rate is null or tax_rate in (0, 5, 12, 18)),
  stock integer check (stock is null or stock between 0 and 999),
  active boolean not null default true,
  sort integer not null default 0,
  menu_item_id uuid references public.menu_items(id),
  created_at timestamptz not null default now(),
  unique (restaurant_id, name)
);

create table if not exists public.stay_extras (
  id uuid primary key default gen_random_uuid(),
  stay_id uuid not null references public.stays(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  extra_id uuid not null references public.room_extras(id),
  name text not null,
  price numeric(12,2) not null,
  per_night boolean not null,
  tax_rate numeric(5,2),
  qty integer not null check (qty between 1 and 20),
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (stay_id, extra_id)
);

-- ---------- Consent forms ----------
create table if not exists public.consent_forms (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 120),
  body text not null check (length(body) between 1 and 20000),
  needs_signature boolean not null default true,
  required boolean not null default true,
  active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.stay_consents (
  id uuid primary key default gen_random_uuid(),
  stay_id uuid not null references public.stays(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  form_id uuid not null references public.consent_forms(id),
  title text not null,
  body text not null,
  signed_name text not null,
  signature text,
  user_agent text,
  signed_at timestamptz not null default now(),
  unique (stay_id, form_id)
);

alter table public.stays add column if not exists consent_token text;
alter table public.stays add column if not exists consent_sent_at timestamptz;
create unique index if not exists stays_consent_token on public.stays (consent_token) where consent_token is not null;

alter table public.room_extras enable row level security;
alter table public.stay_extras enable row level security;
alter table public.consent_forms enable row level security;
alter table public.stay_consents enable row level security;
drop policy if exists "staff read room extras" on public.room_extras;
create policy "staff read room extras" on public.room_extras for select using (is_staff(restaurant_id));
drop policy if exists "staff read stay extras" on public.stay_extras;
create policy "staff read stay extras" on public.stay_extras for select using (is_staff(restaurant_id));
drop policy if exists "staff read consent forms" on public.consent_forms;
create policy "staff read consent forms" on public.consent_forms for select using (is_staff(restaurant_id));
drop policy if exists "staff read stay consents" on public.stay_consents;
create policy "staff read stay consents" on public.stay_consents for select using (is_staff(restaurant_id));

-- The provider turns consent forms on per business (allowed_modules.consent = true); the hotel can switch it off.
create or replace function public.consent_on(p_restaurant uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select coalesce((r.allowed_modules ->> 'consent')::boolean, false) and coalesce((s.modules ->> 'consent')::boolean, true)
    from restaurants r join restaurant_settings s on s.restaurant_id = r.id where r.id = p_restaurant;
$$;
revoke execute on function public.consent_on(uuid) from public, anon;
grant execute on function public.consent_on(uuid) to authenticated;

-- ---------- Extras: set up, add to a stay ----------
create or replace function public.save_room_extra(p_restaurant uuid, p_id uuid, p_info jsonb)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_id uuid := p_id; v_name text := trim(coalesce(p_info ->> 'name', ''));
begin
  if not can(p_restaurant, 'settings') then raise exception 'You do not have permission to change extras'; end if;
  if v_name = '' then raise exception 'Give the extra a name'; end if;
  if v_id is null then
    insert into room_extras (restaurant_id, name, price, per_night, tax_rate, stock, sort)
    values (p_restaurant, v_name, coalesce((p_info ->> 'price')::numeric, 0), coalesce((p_info ->> 'per_night')::boolean, true),
            nullif(p_info ->> 'tax_rate', '')::numeric, nullif(p_info ->> 'stock', '')::int,
            (select count(*) from room_extras where restaurant_id = p_restaurant))
    returning id into v_id;
  else
    update room_extras set name = v_name, price = coalesce((p_info ->> 'price')::numeric, price),
           per_night = coalesce((p_info ->> 'per_night')::boolean, per_night),
           tax_rate = case when p_info ? 'tax_rate' then nullif(p_info ->> 'tax_rate', '')::numeric else tax_rate end,
           stock = case when p_info ? 'stock' then nullif(p_info ->> 'stock', '')::int else stock end,
           active = coalesce((p_info ->> 'active')::boolean, active)
     where id = v_id and restaurant_id = p_restaurant;
    if not found then raise exception 'Extra not found'; end if;
  end if;
  update room_extras set menu_item_id = coalesce(menu_item_id, lodge_menu_item(p_restaurant, 'Extra · ' || v_name, price, 'standard', case when per_night then 'night' else 'nos' end))
   where id = v_id;
  return v_id;
end;
$$;

-- Nights of a stay this extra is out (its own stock across every overlapping stay).
create or replace function public.extra_in_use(p_extra uuid, p_from date, p_to date, p_exclude uuid)
returns integer language sql stable set search_path = public
as $$
  select coalesce(max(used), 0)::integer from (
    select (select coalesce(sum(se.qty), 0) from stay_extras se join stays s on s.id = se.stay_id
             where se.extra_id = p_extra and s.status in ('booked', 'in_house') and s.id <> p_exclude
               and s.check_in <= d::date and s.check_out > d::date) as used
      from generate_series(p_from, p_to - 1, interval '1 day') d) x;
$$;
revoke execute on function public.extra_in_use(uuid, date, date, uuid) from public, anon, authenticated;

create or replace function public.set_stay_extra(p_stay uuid, p_extra uuid, p_qty integer)
returns void language plpgsql security definer set search_path = public
as $$
declare s stays%rowtype; e room_extras%rowtype; v_used integer;
begin
  select * into s from stays where id = p_stay;
  if not found or not can(s.restaurant_id, 'billing') then raise exception 'Booking not found'; end if;
  perform lodge_lock(s.restaurant_id);
  select * into s from stays where id = p_stay;
  if s.status not in ('booked', 'in_house') then raise exception 'This booking is closed'; end if;
  if s.status = 'in_house' and (select status from orders where id = s.order_id) <> 'open' then raise exception 'The bill is already paid'; end if;
  select * into e from room_extras where id = p_extra and restaurant_id = s.restaurant_id;
  if not found then raise exception 'Extra not found'; end if;
  if coalesce(p_qty, 0) <= 0 then
    delete from stay_extras where stay_id = s.id and extra_id = e.id;
  else
    if p_qty > 20 then raise exception 'Up to 20'; end if;
    if not e.active and not exists (select 1 from stay_extras where stay_id = s.id and extra_id = e.id) then raise exception '% is no longer offered', e.name; end if;
    if e.stock is not null then
      v_used := extra_in_use(e.id, greatest(s.check_in, case when s.status = 'in_house' then (now() at time zone (select time_zone from restaurants where id = s.restaurant_id))::date else s.check_in end), s.check_out, s.id);
      if v_used + p_qty > e.stock then
        raise exception 'Only % % free for these nights', greatest(e.stock - v_used, 0), lower(e.name);
      end if;
    end if;
    insert into stay_extras (stay_id, restaurant_id, extra_id, name, price, per_night, tax_rate, qty, created_by)
    values (s.id, s.restaurant_id, e.id, e.name, e.price, e.per_night, e.tax_rate, p_qty, auth.uid())
    on conflict (stay_id, extra_id) do update set qty = excluded.qty;
  end if;
  if s.status = 'in_house' then perform folio_sync(s.id); end if;
end;
$$;

-- The room bill: one line per night, then extras (per night or once), then the tourism fee.
create or replace function public.folio_sync(p_stay uuid)
returns uuid language plpgsql security definer set search_path = public
as $$
declare s stays%rowtype; v_order uuid; v_bill integer; v_room text; v_type text; v_item uuid; v_fee numeric; v_fee_item uuid;
  n record; x record; v_nights integer; v_room_tax numeric;
begin
  select * into s from stays where id = p_stay;
  select number into v_room from rooms where id = s.room_id;
  select name, menu_item_id into v_type, v_item from room_types where id = s.room_type_id;
  v_order := s.order_id;
  if v_order is null then
    update restaurants set bill_seq = bill_seq + 1 where id = s.restaurant_id returning bill_seq into v_bill;
    insert into orders (restaurant_id, bill_no, token_no, order_type, status, stay_id, customer_id, customer_name, customer_phone, order_note, created_by)
    values (s.restaurant_id, v_bill, next_token(s.restaurant_id), 'takeaway', 'open', s.id, s.customer_id, s.guest_name, s.guest_phone,
            'Room ' || coalesce(v_room, '') || ' · ' || to_char(s.check_in, 'DD Mon') || ' – ' || to_char(s.check_out, 'DD Mon'), auth.uid())
    returning id into v_order;
    update stays set order_id = v_order where id = s.id;
  else
    if (select status from orders where id = v_order) <> 'open' then return v_order; end if;
    update orders set customer_id = s.customer_id, customer_name = s.guest_name, customer_phone = s.guest_phone,
           order_note = 'Room ' || coalesce(v_room, '') || ' · ' || to_char(s.check_in, 'DD Mon') || ' – ' || to_char(s.check_out, 'DD Mon')
     where id = v_order;
  end if;
  delete from order_items where order_id = v_order and note in ('auto:room', 'auto:fee', 'auto:extra');
  for n in select d::date as day,
                  coalesce((select (e ->> 'amount')::numeric from jsonb_array_elements(s.nightly) e where (e ->> 'date')::date = d::date limit 1),
                           night_rate(s.room_type_id, d::date)) as amount
             from generate_series(s.check_in, s.check_out - 1, interval '1 day') d loop
    insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note, unit, hsn, tax_rate)
    values (v_order, s.restaurant_id, v_item, 'Room ' || coalesce(v_room, '') || ' · ' || v_type || ' · ' || to_char(n.day, 'DD Mon'),
            n.amount, 1, 'auto:room', 'night', '996311', room_tax_rate(s.restaurant_id, n.amount));
    v_room_tax := coalesce(v_room_tax, room_tax_rate(s.restaurant_id, n.amount));
  end loop;
  v_nights := s.check_out - s.check_in;
  for x in select se.*, re.menu_item_id from stay_extras se join room_extras re on re.id = se.extra_id where se.stay_id = s.id order by se.created_at loop
    insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note, unit, hsn, tax_rate)
    values (v_order, s.restaurant_id, x.menu_item_id,
            x.name || case when x.qty > 1 then ' × ' || x.qty else '' end || case when x.per_night then ' (' || v_nights || ' night' || case when v_nights > 1 then 's' else '' end || ')' else '' end,
            x.price, x.qty * case when x.per_night then v_nights else 1 end, 'auto:extra', case when x.per_night then 'night' else 'nos' end, '996311',
            coalesce(x.tax_rate, v_room_tax, 0));
  end loop;
  v_fee := coalesce((select (lodge ->> 'tourism_fee')::numeric from restaurant_settings where restaurant_id = s.restaurant_id), 0);
  if v_fee > 0 then
    v_fee_item := lodge_menu_item(s.restaurant_id, 'Tourism fee', v_fee, 'out_of_scope', 'night');
    insert into order_items (order_id, restaurant_id, menu_item_id, name, unit_price, qty, note, unit, tax_rate)
    values (v_order, s.restaurant_id, v_fee_item, 'Tourism fee (per room, per night)', v_fee,
            least(v_nights, 30), 'auto:fee', 'night', 0);
  end if;
  perform recalc_order(v_order);
  return v_order;
end;
$$;
revoke execute on function public.folio_sync(uuid) from public, anon, authenticated;

create or replace function public.remove_stay_charge(p_line uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_order uuid; v_rid uuid;
begin
  select oi.order_id, oi.restaurant_id into v_order, v_rid from order_items oi join orders o on o.id = oi.order_id
   where oi.id = p_line and o.stay_id is not null and o.status = 'open' and coalesce(oi.note, '') not like 'auto:%';
  if v_order is null or not can(v_rid, 'cancel_bill') then raise exception 'You cannot remove this charge'; end if;
  delete from order_items where id = p_line;
  perform recalc_order(v_order);
end;
$$;

-- ---------- Consent forms: set up ----------
create or replace function public.save_consent_form(p_restaurant uuid, p_id uuid, p_info jsonb)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_id uuid := p_id;
begin
  if not can(p_restaurant, 'settings') then raise exception 'You do not have permission to change forms'; end if;
  if not coalesce((select (allowed_modules ->> 'consent')::boolean from restaurants where id = p_restaurant), false) then
    raise exception 'Consent forms are not part of your plan. Ask your software provider.';
  end if;
  if coalesce(trim(p_info ->> 'title'), '') = '' or coalesce(trim(p_info ->> 'body'), '') = '' then raise exception 'Give the form a title and text'; end if;
  if v_id is null then
    if (select count(*) from consent_forms where restaurant_id = p_restaurant and active) >= 10 then raise exception 'Up to 10 forms'; end if;
    insert into consent_forms (restaurant_id, title, body, needs_signature, required, sort)
    values (p_restaurant, trim(p_info ->> 'title'), trim(p_info ->> 'body'), coalesce((p_info ->> 'needs_signature')::boolean, true),
            coalesce((p_info ->> 'required')::boolean, true), (select count(*) from consent_forms where restaurant_id = p_restaurant))
    returning id into v_id;
  else
    update consent_forms set title = trim(p_info ->> 'title'), body = trim(p_info ->> 'body'),
           needs_signature = coalesce((p_info ->> 'needs_signature')::boolean, needs_signature),
           required = coalesce((p_info ->> 'required')::boolean, required),
           active = coalesce((p_info ->> 'active')::boolean, active), updated_at = now()
     where id = v_id and restaurant_id = p_restaurant;
    if not found then raise exception 'Form not found'; end if;
  end if;
  return v_id;
end;
$$;

-- A private link for this guest; the same link works until check-out.
create or replace function public.consent_link(p_stay uuid)
returns text language plpgsql security definer set search_path = public
as $$
declare s stays%rowtype; v_token text;
begin
  select * into s from stays where id = p_stay;
  if not found or not can(s.restaurant_id, 'billing') then raise exception 'Booking not found'; end if;
  if not consent_on(s.restaurant_id) then raise exception 'Consent forms are switched off'; end if;
  if s.status not in ('booked', 'in_house') then raise exception 'This booking is closed'; end if;
  v_token := coalesce(s.consent_token, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));
  update stays set consent_token = v_token, consent_sent_at = now() where id = s.id;
  return v_token;
end;
$$;

-- What the guest sees. Nothing comes back for a wrong or old link.
create or replace function public.consent_page(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare s stays%rowtype; r restaurants%rowtype;
begin
  if p_token is null or length(p_token) < 40 then return null; end if;
  select * into s from stays where consent_token = p_token;
  if not found or s.status not in ('booked', 'in_house') or not consent_on(s.restaurant_id) then return null; end if;
  select * into r from restaurants where id = s.restaurant_id;
  if (now() at time zone r.time_zone)::date > s.check_out then return null; end if;
  return jsonb_build_object(
    'hotel', r.name, 'logo_url', r.logo_url, 'brand_color', r.brand_color, 'sidebar_color', r.sidebar_color, 'phone', r.phone,
    'guest_name', s.guest_name, 'check_in', s.check_in, 'check_out', s.check_out,
    'room_type', (select name from room_types where id = s.room_type_id),
    'forms', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'title', coalesce(c.title, f.title), 'body', coalesce(c.body, f.body),
                                          'needs_signature', f.needs_signature, 'required', f.required,
                                          'signed_name', c.signed_name, 'signed_at', c.signed_at) order by f.sort, f.created_at)
        from consent_forms f left join stay_consents c on c.form_id = f.id and c.stay_id = s.id
       where f.restaurant_id = s.restaurant_id and (f.active or c.id is not null)), '[]'::jsonb));
end;
$$;
revoke execute on function public.consent_page(text) from public;
grant execute on function public.consent_page(text) to anon, authenticated;

create or replace function public.consent_sign(p_token text, p_form uuid, p_name text, p_signature text, p_agree boolean, p_user_agent text default null)
returns void language plpgsql security definer set search_path = public
as $$
declare s stays%rowtype; f consent_forms%rowtype;
begin
  if consent_page(p_token) is null then raise exception 'This link has expired. Ask the hotel for a new one.'; end if;
  select * into s from stays where consent_token = p_token;
  select * into f from consent_forms where id = p_form and restaurant_id = s.restaurant_id and active;
  if not found then raise exception 'Form not found'; end if;
  if not coalesce(p_agree, false) then raise exception 'Tick the box to agree'; end if;
  if length(trim(coalesce(p_name, ''))) not between 2 and 120 then raise exception 'Type your full name'; end if;
  if f.needs_signature and (p_signature is null or p_signature !~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' or length(p_signature) > 200000) then
    raise exception 'Sign in the box';
  end if;
  insert into stay_consents (stay_id, restaurant_id, form_id, title, body, signed_name, signature, user_agent)
  values (s.id, s.restaurant_id, f.id, f.title, f.body, trim(p_name), case when f.needs_signature then p_signature end, left(p_user_agent, 300))
  on conflict (stay_id, form_id) do nothing;
end;
$$;
revoke execute on function public.consent_sign(text, uuid, text, text, boolean, text) from public;
grant execute on function public.consent_sign(text, uuid, text, text, boolean, text) to anon, authenticated;

-- Check-in waits for the required forms (a manager may go ahead without them).
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.stay_action(uuid, text, jsonb)'::regprocedure);
  if position('has not signed' in d) = 0 then
    d := replace(d, E'      raise exception ''Enter the passport number for a foreign guest'';\n    end if;\n',
      E'      raise exception ''Enter the passport number for a foreign guest'';\n    end if;\n'
      || E'    if consent_on(s.restaurant_id) and not (coalesce((p_info ->> ''skip_consent'')::boolean, false) and can(s.restaurant_id, ''settings'')) then\n'
      || E'      if exists (select 1 from consent_forms f where f.restaurant_id = s.restaurant_id and f.active and f.required\n'
      || E'                   and not exists (select 1 from stay_consents c where c.stay_id = s.id and c.form_id = f.id)) then\n'
      || E'        raise exception ''The guest has not signed: %. Send the consent link or open it on this device.'',\n'
      || E'          (select string_agg(f.title, '', '' order by f.sort) from consent_forms f where f.restaurant_id = s.restaurant_id and f.active and f.required\n'
      || E'             and not exists (select 1 from stay_consents c where c.stay_id = s.id and c.form_id = f.id));\n'
      || E'      end if;\n'
      || E'    end if;\n');
    if position('has not signed' in d) = 0 then raise exception 'Could not patch stay_action'; end if;
    execute d;
  end if;
end
$do$;

-- ---------- Free rooms for a walk-in or a phone enquiry ----------
create or replace function public.lodge_search(p_restaurant uuid, p_from date, p_to date, p_adults integer default 1, p_children integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_staff(p_restaurant) then raise exception 'Not allowed'; end if;
  if p_to <= p_from or p_to - p_from > 60 then raise exception 'Choose 1 to 60 nights'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', rt.id, 'name', rt.name, 'max_adults', rt.max_adults, 'max_children', rt.max_children,
      'fits', rt.max_adults >= coalesce(p_adults, 1) and rt.max_children >= coalesce(p_children, 0),
      'free', greatest(lodge_free(p_restaurant, rt.id, p_from, p_to), 0),
      'nightly', (select jsonb_agg(jsonb_build_object('date', d::date, 'rate', night_rate(rt.id, d::date), 'tax', room_tax_rate(p_restaurant, night_rate(rt.id, d::date))) order by d)
                    from generate_series(p_from, p_to - 1, interval '1 day') d),
      'rooms', coalesce((select jsonb_agg(jsonb_build_object('id', rm.id, 'number', rm.number, 'floor', rm.floor, 'status', rm.status) order by rm.sort, rm.number)
                           from rooms rm where rm.room_type_id = rt.id and room_is_free(rm.id, p_from, p_to)), '[]'::jsonb)
    ) order by rt.sort, rt.base_rate)
    from room_types rt where rt.restaurant_id = p_restaurant), '[]'::jsonb);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['save_room_extra(uuid, uuid, jsonb)', 'set_stay_extra(uuid, uuid, integer)', 'save_consent_form(uuid, uuid, jsonb)',
                           'consent_link(uuid)', 'lodge_search(uuid, date, date, integer, integer)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end
$$;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'stay_consents') then
    alter publication supabase_realtime add table public.stay_consents;
  end if;
end $$;
