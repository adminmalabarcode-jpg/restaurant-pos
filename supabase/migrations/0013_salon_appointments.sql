-- =====================================================================
-- Salon: appointments calendar + online booking page
--  * services have a duration; stylists (people who take appointments)
--  * appointments per stylist, no double booking (desk can book anyway)
--  * a public booking page /book/<slug>: free slots, book without login
--  * new businesses get feature defaults by type
-- =====================================================================

alter table public.menu_items
  add column if not exists duration_min integer check (duration_min is null or duration_min between 5 and 600);
alter table public.restaurants
  add column if not exists booking_slug text unique check (booking_slug ~ '^[a-z0-9][a-z0-9-]{2,39}$');
alter table public.restaurant_settings
  add column if not exists booking jsonb not null
  default '{"online": false, "open": "10:00", "close": "20:00", "slot": 15, "days_off": [], "lead_min": 60, "max_days": 30, "note": null}'::jsonb;

create table if not exists public.stylists (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name          text not null check (length(trim(name)) between 1 and 40),
  phone         text,
  active        boolean not null default true,
  online        boolean not null default true,  -- clients can pick them on the booking page
  sort          integer not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists stylists_restaurant_idx on public.stylists (restaurant_id, sort);

create table if not exists public.appointments (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  customer_id    uuid references public.customers(id) on delete set null,
  customer_name  text,
  customer_phone text,
  stylist_id     uuid references public.stylists(id) on delete set null,
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  status         text not null default 'booked' check (status in ('booked', 'arrived', 'in_chair', 'done', 'cancelled', 'no_show')),
  source         text not null default 'desk' check (source in ('desk', 'online', 'walkin')),
  services       jsonb not null default '[]',  -- [{"menu_item_id","name","minutes","price"}]
  total          numeric(12,2) not null default 0,
  note           text,
  order_id       uuid references public.orders(id) on delete set null,
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists appointments_day_idx on public.appointments (restaurant_id, starts_at);
create index if not exists appointments_stylist_idx on public.appointments (stylist_id, starts_at);

alter table public.stylists enable row level security;
alter table public.appointments enable row level security;
drop policy if exists "staff read stylists" on public.stylists;
create policy "staff read stylists" on public.stylists for select using (is_staff(restaurant_id));
drop policy if exists "managers write stylists" on public.stylists;
create policy "managers write stylists" on public.stylists for all
  using (can(restaurant_id, 'settings')) with check (can(restaurant_id, 'settings'));
drop policy if exists "staff read appointments" on public.appointments;
create policy "staff read appointments" on public.appointments for select using (is_staff(restaurant_id));

-- ---------- Feature defaults by business type ----------
update public.restaurant_settings s
   set modules = s.modules || jsonb_build_object('appointments', r.business_type = 'salon')
  from public.restaurants r
 where r.id = s.restaurant_id and not (s.modules ? 'appointments');
update public.restaurants set allowed_modules = allowed_modules || '{"appointments": true}'::jsonb
 where not (allowed_modules ? 'appointments');
alter table public.restaurants alter column allowed_modules
  set default '{"dine_in": true, "tables": true, "kot": true, "kitchen": true, "delivery": true, "customers": true, "reports": true, "stock": true, "khata": true, "quotes": true, "returns": true, "appointments": true}'::jsonb;

-- New businesses: fill in any switch not given, by type (runs before clamp_modules).
create or replace function public.module_defaults()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_type text;
begin
  select business_type into v_type from restaurants where id = new.restaurant_id;
  new.modules := jsonb_build_object(
      'stock',        v_type in ('retail', 'salon'),
      'khata',        v_type = 'retail',
      'quotes',       v_type = 'retail',
      'returns',      v_type = 'retail',
      'appointments', v_type = 'salon')
    || coalesce(new.modules, '{}'::jsonb);
  if v_type = 'salon' and not exists (select 1 from stylists where restaurant_id = new.restaurant_id) then
    insert into stylists (restaurant_id, name) values (new.restaurant_id, 'Stylist 1');
  end if;
  return new;
end;
$$;
drop trigger if exists a_module_defaults on public.restaurant_settings;
create trigger a_module_defaults before insert on public.restaurant_settings
  for each row execute function public.module_defaults();
revoke execute on function public.module_defaults() from public, anon, authenticated;

-- Default stylist so a new salon's calendar is not empty.
insert into public.stylists (restaurant_id, name)
select r.id, 'Stylist 1' from public.restaurants r
 where r.business_type = 'salon' and not exists (select 1 from public.stylists s where s.restaurant_id = r.id);

-- ---------- Helpers ----------
-- Is this stylist free for [p_from, p_to)? p_skip = the appointment being moved.
create or replace function public.stylist_free(p_stylist uuid, p_from timestamptz, p_to timestamptz, p_skip uuid default null)
returns boolean
language sql stable security definer set search_path = public
as $$
  select not exists (
    select 1 from appointments
     where stylist_id = p_stylist and status not in ('cancelled', 'no_show', 'done')
       and starts_at < p_to and ends_at > p_from
       and (p_skip is null or id <> p_skip)
  );
$$;
revoke execute on function public.stylist_free(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;

-- Services for a booking: [{menu_item_id,name,minutes,price}] and total minutes/price.
create or replace function public.appointment_services(p_restaurant uuid, p_items jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v jsonb := '[]'; m menu_items%rowtype; v_id text; v_min integer := 0; v_total numeric := 0;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Choose at least one service'; end if;
  if jsonb_array_length(p_items) > 10 then raise exception 'Too many services in one booking'; end if;
  for v_id in select jsonb_array_elements_text(p_items) loop
    select * into m from menu_items where id = v_id::uuid and restaurant_id = p_restaurant and is_available;
    if not found then raise exception 'A service is not available. Refresh and try again.'; end if;
    v := v || jsonb_build_object('menu_item_id', m.id, 'name', m.name, 'minutes', coalesce(m.duration_min, 30), 'price', m.price);
    v_min := v_min + coalesce(m.duration_min, 30);
    v_total := v_total + m.price;
  end loop;
  return jsonb_build_object('items', v, 'minutes', v_min, 'total', v_total);
end;
$$;
revoke execute on function public.appointment_services(uuid, jsonb) from public, anon, authenticated;

-- ---------- Desk: book, edit, move ----------
-- p_info: {"name","phone","stylist_id","starts_at" (ISO), "services": [menu_item_id…], "note", "source": desk|walkin, "force": bool}
create or replace function public.save_appointment(p_restaurant uuid, p_id uuid, p_info jsonb)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid := p_id; v_svc jsonb; v_start timestamptz; v_end timestamptz; v_stylist uuid; v_phone text; v_cust uuid;
  v_source text; v_busy text;
begin
  if not can(p_restaurant, 'billing') then raise exception 'You do not have permission to book appointments'; end if;
  v_svc := appointment_services(p_restaurant, p_info -> 'services');
  v_start := (p_info ->> 'starts_at')::timestamptz;
  if v_start is null then raise exception 'Choose a time'; end if;
  v_end := v_start + make_interval(mins => (v_svc ->> 'minutes')::integer);
  v_stylist := nullif(p_info ->> 'stylist_id', '')::uuid;
  if v_stylist is not null and not exists (select 1 from stylists where id = v_stylist and restaurant_id = p_restaurant and active) then
    raise exception 'Stylist not found';
  end if;
  v_source := coalesce(nullif(p_info ->> 'source', ''), 'desk');
  if v_source not in ('desk', 'walkin') then v_source := 'desk'; end if;

  if v_stylist is not null then
    perform 1 from stylists where id = v_stylist for update;  -- one booking at a time per stylist
    if not coalesce((p_info ->> 'force')::boolean, false) and not stylist_free(v_stylist, v_start, v_end, p_id) then
      select name into v_busy from stylists where id = v_stylist;
      raise exception '% already has a booking at that time', v_busy using hint = 'busy';
    end if;
  end if;

  v_phone := nullif(regexp_replace(coalesce(p_info ->> 'phone', ''), '[^0-9+]', '', 'g'), '');
  if v_phone is not null then
    insert into customers (restaurant_id, phone, name)
    values (p_restaurant, v_phone, nullif(trim(p_info ->> 'name'), ''))
    on conflict (restaurant_id, phone) do update set name = coalesce(excluded.name, customers.name)
    returning id into v_cust;
  end if;

  if v_id is null then
    insert into appointments (restaurant_id, starts_at, ends_at, source, status)
    values (p_restaurant, v_start, v_end, v_source, case when v_source = 'walkin' then 'arrived' else 'booked' end)
    returning id into v_id;
  elsif not exists (select 1 from appointments where id = v_id and restaurant_id = p_restaurant and status not in ('done', 'cancelled')) then
    raise exception 'This appointment is closed';
  end if;

  update appointments set
    customer_id = v_cust,
    customer_name = coalesce(nullif(trim(p_info ->> 'name'), ''), case when v_source = 'walkin' then 'Walk-in' end),
    customer_phone = v_phone,
    stylist_id = v_stylist,
    starts_at = v_start, ends_at = v_end,
    services = v_svc -> 'items', total = (v_svc ->> 'total')::numeric,
    note = nullif(trim(coalesce(p_info ->> 'note', '')), ''),
    updated_at = now()
  where id = v_id;
  return v_id;
end;
$$;

create or replace function public.set_appointment_status(p_id uuid, p_status text, p_order uuid default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare a appointments%rowtype;
begin
  select * into a from appointments where id = p_id for update;
  if not found or not can(a.restaurant_id, 'billing') then raise exception 'Appointment not found'; end if;
  if p_status not in ('booked', 'arrived', 'in_chair', 'done', 'cancelled', 'no_show') then raise exception 'Unknown status'; end if;
  if a.status = 'done' and p_status <> 'done' then raise exception 'This appointment is already billed'; end if;
  if p_order is not null and not exists (select 1 from orders where id = p_order and restaurant_id = a.restaurant_id) then
    raise exception 'Bill not found';
  end if;
  update appointments set status = p_status, order_id = coalesce(p_order, order_id), updated_at = now() where id = p_id;
end;
$$;

-- ---------- Public booking page (no login) ----------
create or replace function public.booking_restaurant(p_slug text)
returns uuid
language sql stable security definer set search_path = public
as $$
  select r.id from restaurants r join restaurant_settings s on s.restaurant_id = r.id
   where r.booking_slug = lower(p_slug)
     and coalesce((s.booking ->> 'online')::boolean, false)
     and coalesce((s.modules ->> 'appointments')::boolean, false)
     and coalesce((r.allowed_modules ->> 'appointments')::boolean, true)
     and r.status <> 'suspended' and (r.valid_until is null or r.valid_until > now());
$$;
revoke execute on function public.booking_restaurant(text) from public, anon, authenticated;

create or replace function public.booking_info(p_slug text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_id uuid; r restaurants%rowtype; s restaurant_settings%rowtype;
begin
  v_id := booking_restaurant(p_slug);
  if v_id is null then return null; end if;
  select * into r from restaurants where id = v_id;
  select * into s from restaurant_settings where restaurant_id = v_id;
  return jsonb_build_object(
    'name', r.name, 'address', r.address, 'phone', r.phone, 'logo_url', r.logo_url,
    'brand_color', r.brand_color, 'sidebar_color', r.sidebar_color, 'time_zone', r.time_zone,
    'today', (now() at time zone r.time_zone)::date,
    'booking', s.booking - 'online',
    'services', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'price', m.price,
                        'minutes', coalesce(m.duration_min, 30), 'category', c.name, 'description', m.description)
                      order by c.sort nulls last, c.name, m.sort, m.name), '[]')
                   from menu_items m left join categories c on c.id = m.category_id
                  where m.restaurant_id = v_id and m.is_available and m.duration_min is not null),
    'stylists', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort, name), '[]')
                   from stylists where restaurant_id = v_id and active and online)
  );
end;
$$;

-- Free start times ('HH:MM') on a day for p_minutes. p_stylist null = anyone.
create or replace function public.booking_slots(p_slug text, p_day date, p_stylist uuid, p_minutes integer)
returns text[]
language plpgsql stable security definer set search_path = public
as $$
declare
  v_id uuid; v_tz text; b jsonb; v_m integer; v_close integer; v_step integer; v_start timestamptz; v_end timestamptz;
  v_out text[] := '{}'; v_today date; v_hhmm text;
begin
  v_id := booking_restaurant(p_slug);
  if v_id is null then return v_out; end if;
  select time_zone into v_tz from restaurants where id = v_id;
  select booking into b from restaurant_settings where restaurant_id = v_id;
  v_today := (now() at time zone v_tz)::date;
  if p_day < v_today or p_day > v_today + coalesce((b ->> 'max_days')::integer, 30) then return v_out; end if;
  if coalesce(b -> 'days_off', '[]') @> to_jsonb(extract(dow from p_day)::integer) then return v_out; end if;
  -- minutes from midnight
  v_m := extract(epoch from coalesce((b ->> 'open')::time, '10:00'))::integer / 60;
  v_close := extract(epoch from coalesce((b ->> 'close')::time, '20:00'))::integer / 60;
  if v_close = 0 then v_close := 1440; end if;
  v_step := greatest(coalesce((b ->> 'slot')::integer, 15), 5);
  p_minutes := least(greatest(coalesce(p_minutes, 30), 5), 600);
  while v_m + p_minutes <= v_close loop
    v_hhmm := lpad((v_m / 60)::text, 2, '0') || ':' || lpad((v_m % 60)::text, 2, '0');
    v_start := (p_day + make_interval(mins => v_m)) at time zone v_tz;
    v_end := v_start + make_interval(mins => p_minutes);
    if v_start >= now() + make_interval(mins => coalesce((b ->> 'lead_min')::integer, 60))
       and exists (select 1 from stylists st where st.restaurant_id = v_id and st.active and st.online
                     and (p_stylist is null or st.id = p_stylist) and stylist_free(st.id, v_start, v_end)) then
      v_out := v_out || v_hhmm;
    end if;
    v_m := v_m + v_step;
  end loop;
  return v_out;
end;
$$;

-- Book from the public page.
create or replace function public.book_online(p_slug text, p_name text, p_phone text, p_day date, p_time text, p_stylist uuid, p_services jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid; v_tz text; v_svc jsonb; v_start timestamptz; v_end timestamptz; v_stylist uuid; v_phone text; v_cust uuid;
  v_appt uuid; v_name text;
begin
  v_id := booking_restaurant(p_slug);
  if v_id is null then raise exception 'Online booking is not open right now'; end if;
  v_name := nullif(trim(coalesce(p_name, '')), '');
  if v_name is null or length(v_name) > 60 then raise exception 'Please enter your name'; end if;
  v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  if length(v_phone) = 12 and v_phone like '91%' then v_phone := substr(v_phone, 3); end if;
  if length(v_phone) <> 10 then raise exception 'Please enter a 10-digit mobile number'; end if;
  if p_time !~ '^\d{2}:\d{2}$' or not (p_time = any(booking_slots(p_slug, p_day, p_stylist,
        (appointment_services(v_id, p_services) ->> 'minutes')::integer))) then
    raise exception 'That time was just taken. Please pick another time.';
  end if;
  if (select count(*) from appointments where restaurant_id = v_id and customer_phone = v_phone
        and source = 'online' and status = 'booked' and starts_at > now()) >= 2 then
    raise exception 'You already have bookings coming up. Please call us to book more.';
  end if;
  if (select count(*) from appointments where restaurant_id = v_id and source = 'online' and created_at > now() - interval '1 hour') >= 40 then
    raise exception 'Too many bookings right now. Please call us.';
  end if;

  select time_zone into v_tz from restaurants where id = v_id;
  v_svc := appointment_services(v_id, p_services);
  v_start := (p_day + p_time::time) at time zone v_tz;
  v_end := v_start + make_interval(mins => (v_svc ->> 'minutes')::integer);

  -- Lock the stylists, then pick: the one asked for, or the free one with the fewest bookings that day.
  perform 1 from stylists where restaurant_id = v_id and active and online order by id for update;
  select st.id into v_stylist
    from stylists st
   where st.restaurant_id = v_id and st.active and st.online
     and (p_stylist is null or st.id = p_stylist)
     and stylist_free(st.id, v_start, v_end)
   order by (select count(*) from appointments a where a.stylist_id = st.id and a.status <> 'cancelled'
               and (a.starts_at at time zone v_tz)::date = p_day), st.sort, st.name
   limit 1;
  if v_stylist is null then raise exception 'That time was just taken. Please pick another time.'; end if;

  insert into customers (restaurant_id, phone, name) values (v_id, v_phone, v_name)
  on conflict (restaurant_id, phone) do update set name = coalesce(customers.name, excluded.name)
  returning id into v_cust;

  insert into appointments (restaurant_id, customer_id, customer_name, customer_phone, stylist_id, starts_at, ends_at,
                            source, services, total, created_by)
  values (v_id, v_cust, v_name, v_phone, v_stylist, v_start, v_end, 'online', v_svc -> 'items', (v_svc ->> 'total')::numeric, null)
  returning id into v_appt;
  return jsonb_build_object('id', v_appt, 'stylist', (select name from stylists where id = v_stylist),
                            'starts_at', v_start, 'minutes', (v_svc ->> 'minutes')::integer, 'total', (v_svc ->> 'total')::numeric);
end;
$$;

revoke execute on function public.save_appointment(uuid, uuid, jsonb) from public, anon;
grant  execute on function public.save_appointment(uuid, uuid, jsonb) to authenticated;
revoke execute on function public.set_appointment_status(uuid, text, uuid) from public, anon;
grant  execute on function public.set_appointment_status(uuid, text, uuid) to authenticated;
grant  execute on function public.booking_info(text) to anon, authenticated;
grant  execute on function public.booking_slots(text, date, uuid, integer) to anon, authenticated;
grant  execute on function public.book_online(text, text, text, date, text, uuid, jsonb) to anon, authenticated;

-- Live calendar updates (online bookings appear at the desk).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'appointments') then
    alter publication supabase_realtime add table public.appointments;
  end if;
end
$$;
