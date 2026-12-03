-- =====================================================================
-- Client login (phone + 4-digit PIN) to see their own points, packages,
-- membership, bookings and visits on the booking site: /book/<slug>/me
--  * the business makes a PIN and sends it on WhatsApp
--  * PINs and sessions live in tables no one can read through the API
--  * 5 wrong PINs lock the number for 15 minutes
-- =====================================================================

create table if not exists public.client_pins (
  customer_id  uuid primary key references public.customers(id) on delete cascade,
  salt         text not null,
  pin_hash     text not null,
  fails        integer not null default 0,
  locked_until timestamptz,
  set_at       timestamptz not null default now(),
  last_login   timestamptz
);
create table if not exists public.client_sessions (
  token_hash  text primary key,
  customer_id uuid not null references public.customers(id) on delete cascade,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);
create index if not exists client_sessions_customer_idx on public.client_sessions (customer_id);
alter table public.client_pins enable row level security;     -- no policies: only the functions below
alter table public.client_sessions enable row level security;

create or replace function public.pin_digest(p_salt text, p_pin text)
returns text
language sql immutable set search_path = public
as $$ select encode(sha256(convert_to(p_salt || ':' || p_pin, 'UTF8')), 'hex') $$;
revoke execute on function public.pin_digest(text, text) from public, anon, authenticated;

-- Staff: make a new PIN for a client (returns it once, to send on WhatsApp).
create or replace function public.set_client_pin(p_customer uuid)
returns text
language plpgsql security definer set search_path = public
as $$
declare c customers%rowtype; v_pin text; v_salt text;
begin
  select * into c from customers where id = p_customer;
  if not found or not (can(c.restaurant_id, 'customers') or can(c.restaurant_id, 'billing')) then raise exception 'Client not found'; end if;
  if c.phone is null then raise exception 'This client has no phone number'; end if;
  -- digits from a strong random source (gen_random_uuid), not random()
  v_pin := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % 10000)::text, 4, '0');
  v_salt := replace(gen_random_uuid()::text, '-', '');
  insert into client_pins (customer_id, salt, pin_hash) values (p_customer, v_salt, pin_digest(v_salt, v_pin))
  on conflict (customer_id) do update set salt = excluded.salt, pin_hash = excluded.pin_hash, fails = 0, locked_until = null, set_at = now();
  delete from client_sessions where customer_id = p_customer;  -- old logins end
  return v_pin;
end;
$$;

create or replace function public.client_pin_status(p_customer uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare c customers%rowtype; p client_pins%rowtype;
begin
  select * into c from customers where id = p_customer;
  if not found or not is_staff(c.restaurant_id) then raise exception 'Client not found'; end if;
  select * into p from client_pins where customer_id = p_customer;
  if not found then return null; end if;
  return jsonb_build_object('set_at', p.set_at, 'last_login', p.last_login, 'locked', p.locked_until > now());
end;
$$;

-- Client: sign in. Wrong PINs return an error (not raise) so the count is kept.
create or replace function public.client_login(p_slug text, p_phone text, p_pin text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_rid uuid; v_phone text; c customers%rowtype; p client_pins%rowtype; v_token text;
begin
  select r.id into v_rid from restaurants r
   where r.booking_slug = lower(p_slug) and r.status <> 'suspended' and (r.valid_until is null or r.valid_until > now());
  if v_rid is null then return jsonb_build_object('error', 'This page is not available.'); end if;
  v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  if length(v_phone) = 12 and v_phone like '91%' then v_phone := substr(v_phone, 3); end if;
  if length(v_phone) <> 10 then return jsonb_build_object('error', 'Enter your 10-digit mobile number.'); end if;
  select cu.* into c from customers cu join client_pins cp on cp.customer_id = cu.id
   where cu.restaurant_id = v_rid and right(regexp_replace(cu.phone, '[^0-9]', '', 'g'), 10) = v_phone
   order by cp.set_at desc limit 1;
  if c.id is null then
    return jsonb_build_object('error', 'No login for this number yet. Ask us to send you a PIN.');
  end if;
  select * into p from client_pins where customer_id = c.id for update;
  if p.locked_until > now() then return jsonb_build_object('error', 'Too many wrong PINs. Try again in 15 minutes.'); end if;
  if p.pin_hash <> pin_digest(p.salt, coalesce(p_pin, '')) then
    update client_pins set fails = fails + 1,
           locked_until = case when fails + 1 >= 5 then now() + interval '15 minutes' end
     where customer_id = c.id;
    return jsonb_build_object('error', case when p.fails + 1 >= 5 then 'Too many wrong PINs. Try again in 15 minutes.'
                                            else 'Wrong PIN. ' || (4 - p.fails) || ' tries left.' end);
  end if;
  update client_pins set fails = 0, locked_until = null, last_login = now() where customer_id = c.id;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into client_sessions (token_hash, customer_id, expires_at)
  values (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), c.id, now() + interval '90 days');
  delete from client_sessions where customer_id = c.id and expires_at < now();
  return jsonb_build_object('token', v_token);
end;
$$;

create or replace function public.client_by_token(p_token text)
returns uuid
language sql stable security definer set search_path = public
as $$
  select customer_id from client_sessions
   where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') and expires_at > now();
$$;
revoke execute on function public.client_by_token(text) from public, anon, authenticated;

-- Client: everything about themselves.
create or replace function public.client_portal(p_token text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_cid uuid; c customers%rowtype; r restaurants%rowtype; s restaurant_settings%rowtype;
begin
  v_cid := client_by_token(p_token);
  if v_cid is null then return null; end if;
  select * into c from customers where id = v_cid;
  select * into r from restaurants where id = c.restaurant_id;
  select * into s from restaurant_settings where restaurant_id = c.restaurant_id;
  return jsonb_build_object(
    'name', c.name, 'phone', c.phone, 'points', c.points, 'birthday', c.birthday,
    'business', jsonb_build_object('name', r.name, 'phone', r.phone, 'address', r.address, 'logo_url', r.logo_url,
                                   'brand_color', r.brand_color, 'sidebar_color', r.sidebar_color),
    'loyalty', case when coalesce((s.loyalty ->> 'on')::boolean, false) then s.loyalty end,
    'offers', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'name', o.name, 'sessions_total', o.sessions_total,
                       'sessions_left', o.sessions_left, 'discount_pct', o.discount_pct, 'expires_on', o.expires_on, 'status', o.status)
                     order by o.status, o.expires_on), '[]')
                 from client_offers o where o.customer_id = v_cid and o.status in ('active', 'used')
                  and (o.status = 'active' or o.created_at > now() - interval '180 days')),
    'upcoming', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'starts_at', a.starts_at, 'ends_at', a.ends_at,
                         'status', a.status, 'services', (select jsonb_agg(x ->> 'name') from jsonb_array_elements(a.services) x),
                         'stylist', (select name from stylists where id = a.stylist_id), 'total', a.total)
                       order by a.starts_at), '[]')
                   from appointments a where a.customer_id = v_cid and a.starts_at > now() - interval '2 hours'
                    and a.status in ('booked', 'arrived', 'in_chair')),
    'visits', (select coalesce(jsonb_agg(v order by v.at desc), '[]') from (
                 select o.settled_at as at, o.bill_no, o.total,
                        (select string_agg(x.name, ', ' order by x.name) from order_items x where x.order_id = o.id) as items
                   from orders o where o.customer_id = v_cid and o.status = 'settled'
                  order by o.settled_at desc limit 15) v),
    'points_history', (select coalesce(jsonb_agg(m order by m.created_at desc), '[]') from (
                 select created_at, points, kind, note from loyalty_moves where customer_id = v_cid
                  order by created_at desc limit 20) m)
  );
end;
$$;

-- Client: cancel their own booking (not later than 2 hours before).
create or replace function public.client_cancel_booking(p_token text, p_appointment uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_cid uuid; a appointments%rowtype;
begin
  v_cid := client_by_token(p_token);
  if v_cid is null then raise exception 'Please sign in again'; end if;
  select * into a from appointments where id = p_appointment and customer_id = v_cid for update;
  if not found or a.status <> 'booked' then raise exception 'This booking cannot be cancelled here'; end if;
  if a.starts_at < now() + interval '2 hours' then raise exception 'It is too close to the time. Please call us to cancel.'; end if;
  update appointments set status = 'cancelled', note = trim(coalesce(note, '') || ' (cancelled by client)'), updated_at = now()
   where id = p_appointment;
end;
$$;

create or replace function public.client_logout(p_token text)
returns void
language sql security definer set search_path = public
as $$ delete from client_sessions where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') $$;

revoke execute on function public.set_client_pin(uuid) from public, anon;
grant  execute on function public.set_client_pin(uuid) to authenticated;
revoke execute on function public.client_pin_status(uuid) from public, anon;
grant  execute on function public.client_pin_status(uuid) to authenticated;
grant  execute on function public.client_login(text, text, text) to anon, authenticated;
grant  execute on function public.client_portal(text) to anon, authenticated;
grant  execute on function public.client_cancel_booking(text, uuid) to anon, authenticated;
grant  execute on function public.client_logout(text) to anon, authenticated;
