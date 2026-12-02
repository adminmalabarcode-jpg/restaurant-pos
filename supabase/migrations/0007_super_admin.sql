-- =====================================================================
-- Super admin (software provider) controls every business
--  * platform_admins: people who run the software (hishamv4@gmail.com)
--  * each business has a status (trial / active / suspended), an expiry date,
--    the features it is allowed, and how many staff logins it may have
--  * self sign-up = 14-day free trial; after expiry billing is locked, data stays readable
--  * each business picks its own colours
-- =====================================================================

create table if not exists public.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
create policy "admins see themselves" on public.platform_admins for select using (user_id = auth.uid());

insert into public.platform_admins (user_id)
select id from auth.users where lower(email) = 'hishamv4@gmail.com'
on conflict do nothing;

create or replace function public.is_platform_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from platform_admins where user_id = auth.uid());
$$;
revoke execute on function public.is_platform_admin() from public, anon;
grant  execute on function public.is_platform_admin() to authenticated;

-- Contact details shown to businesses (trial ending, expired, suspended).
create table if not exists public.platform_settings (
  id            integer primary key default 1 check (id = 1),
  support_name  text not null default 'Support',
  support_phone text,
  support_email text,
  updated_at    timestamptz not null default now()
);
insert into public.platform_settings (id) values (1) on conflict do nothing;
alter table public.platform_settings enable row level security;
create policy "everyone signed in reads support details" on public.platform_settings for select to authenticated using (true);
create policy "admins edit support details" on public.platform_settings for update using (is_platform_admin());

-- ---------- Plan fields and brand on each business ----------
alter table public.restaurants
  add column if not exists status text not null default 'active' check (status in ('trial', 'active', 'suspended')),
  add column if not exists valid_until timestamptz,
  add column if not exists allowed_modules jsonb not null default '{"dine_in": true, "tables": true, "kot": true, "kitchen": true, "delivery": true, "customers": true, "reports": true}'::jsonb,
  add column if not exists max_staff integer not null default 20 check (max_staff >= 0 and max_staff <= 500),
  add column if not exists brand_color text not null default '#c2410c' check (brand_color ~ '^#[0-9a-fA-F]{6}$'),
  add column if not exists sidebar_color text not null default '#1c1b19' check (sidebar_color ~ '^#[0-9a-fA-F]{6}$'),
  add column if not exists logo_url text;

alter table public.staff_invites
  add column if not exists role public.staff_role not null default 'cashier';

-- Is the business allowed to work right now (not suspended, not expired)?
create or replace function public.business_ok(p_restaurant uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from restaurants
     where id = p_restaurant
       and status <> 'suspended'
       and (valid_until is null or valid_until > now())
  );
$$;
revoke execute on function public.business_ok(uuid) from public, anon;
grant  execute on function public.business_ok(uuid) to authenticated;

-- Permissions now also need an active subscription. Reports stay open so data can be read.
create or replace function public.can(p_restaurant uuid, p_perm text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from staff_members s
      join restaurants r on r.id = s.restaurant_id
    where s.restaurant_id = p_restaurant
      and s.user_id = auth.uid()
      and s.active
      and (s.role = 'owner' or p_perm = any (s.perms))
      and (p_perm = 'reports' or (r.status <> 'suspended' and (r.valid_until is null or r.valid_until > now())))
      and (p_perm not in ('reports', 'customers') or coalesce((r.allowed_modules ->> p_perm)::boolean, true))
  );
$$;

-- Owners cannot change their own plan, type or limits.
create or replace function public.protect_plan_fields()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if is_platform_admin() then return new; end if;
  if new.business_type   is distinct from old.business_type
  or new.status          is distinct from old.status
  or new.valid_until     is distinct from old.valid_until
  or new.allowed_modules is distinct from old.allowed_modules
  or new.max_staff       is distinct from old.max_staff then
    raise exception 'Only your software provider can change the plan, type or limits';
  end if;
  return new;
end;
$$;
drop trigger if exists protect_plan_fields on public.restaurants;
create trigger protect_plan_fields before update on public.restaurants
  for each row execute function public.protect_plan_fields();
revoke execute on function public.protect_plan_fields() from public, anon, authenticated;

-- A feature the business is not allowed stays off, whatever the owner switches.
create or replace function public.clamp_modules()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_allowed jsonb;
begin
  select allowed_modules into v_allowed from restaurants where id = new.restaurant_id;
  select coalesce(jsonb_object_agg(key,
           case when coalesce((v_allowed ->> key)::boolean, true) then value else 'false'::jsonb end), '{}'::jsonb)
    into new.modules
    from jsonb_each(new.modules);
  return new;
end;
$$;
drop trigger if exists clamp_modules on public.restaurant_settings;
create trigger clamp_modules before insert or update of modules on public.restaurant_settings
  for each row execute function public.clamp_modules();
revoke execute on function public.clamp_modules() from public, anon, authenticated;

-- Staff logins cannot go above the business's limit (the owner is not counted).
create or replace function public.check_staff_limit()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_max integer; v_used integer;
begin
  if new.role = 'owner' then return new; end if;
  if tg_table_name = 'staff_members' then
    if tg_op = 'INSERT' then return new; end if; -- joins come from invites, already counted
    if not (new.active and not old.active) then return new; end if;
  end if;
  select max_staff into v_max from restaurants where id = new.restaurant_id;
  select (select count(*) from staff_members where restaurant_id = new.restaurant_id and role <> 'owner' and active)
       + (select count(*) from staff_invites where restaurant_id = new.restaurant_id and role <> 'owner'
            and (tg_table_name <> 'staff_invites' or email <> new.email))
    into v_used;
  if v_used >= v_max then
    raise exception 'Your plan allows % staff logins. Contact your software provider for more.', v_max;
  end if;
  return new;
end;
$$;
drop trigger if exists check_staff_limit on public.staff_invites;
create trigger check_staff_limit before insert on public.staff_invites
  for each row execute function public.check_staff_limit();
drop trigger if exists check_staff_limit on public.staff_members;
create trigger check_staff_limit before update of active on public.staff_members
  for each row execute function public.check_staff_limit();
revoke execute on function public.check_staff_limit() from public, anon, authenticated;

-- ---------- Admin functions ----------
create or replace function public.admin_list_businesses()
returns table (
  id uuid, name text, business_type text, status text, valid_until timestamptz,
  allowed_modules jsonb, max_staff integer, created_at timestamptz,
  owner_email text, owner_pending boolean, staff_count bigint,
  bills_today bigint, sales_today numeric, last_bill_at timestamptz
)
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
           (select max(o.created_at) from orders o where o.restaurant_id = r.id)
      from restaurants r
     order by r.created_at desc;
end;
$$;

create or replace function public.admin_create_business(
  p_name text, p_business_type text, p_owner_email text,
  p_status text default 'active', p_valid_until timestamptz default null,
  p_allowed jsonb default null, p_max_staff integer default 5, p_with_sample boolean default true
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
  v_email text := lower(trim(p_owner_email));
  v_user uuid;
  v_allowed jsonb;
  v_modules jsonb;
begin
  if not is_platform_admin() then raise exception 'Not allowed'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Business name is required'; end if;
  if p_business_type not in ('restaurant', 'retail', 'salon') then raise exception 'Unknown business type'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid owner email'; end if;

  v_allowed := coalesce(p_allowed, case p_business_type
    when 'restaurant' then '{"dine_in": true, "tables": true, "kot": true, "kitchen": true, "delivery": true, "customers": true, "reports": true}'
    when 'retail'     then '{"dine_in": false, "tables": false, "kot": false, "kitchen": false, "delivery": true, "customers": true, "reports": true}'
    else                   '{"dine_in": false, "tables": false, "kot": false, "kitchen": false, "delivery": false, "customers": true, "reports": true}'
  end::jsonb);
  v_modules := jsonb_build_object(
    'dine_in',  coalesce((v_allowed ->> 'dine_in')::boolean, false),
    'tables',   coalesce((v_allowed ->> 'tables')::boolean, false),
    'kot',      coalesce((v_allowed ->> 'kot')::boolean, false),
    'kitchen',  coalesce((v_allowed ->> 'kitchen')::boolean, false),
    'delivery', coalesce((v_allowed ->> 'delivery')::boolean, false));

  insert into restaurants (name, business_type, status, valid_until, allowed_modules, max_staff)
  values (trim(p_name), p_business_type, p_status, p_valid_until, v_allowed, greatest(coalesce(p_max_staff, 5), 0))
  returning id into v_id;
  insert into restaurant_settings (restaurant_id, modules, gst_rate, delivery_fee)
  values (v_id, v_modules,
          case when p_business_type = 'restaurant' then 5 else 18 end,
          case when p_business_type = 'restaurant' then 40 else 0 end);

  select id into v_user from auth.users where lower(email) = v_email;
  if v_user is not null then
    insert into staff_members (restaurant_id, user_id, role, email, title)
    values (v_id, v_user, 'owner', v_email, 'Owner');
  else
    insert into staff_invites (restaurant_id, email, role, title, perms)
    values (v_id, v_email, 'owner', 'Owner', '{}');
  end if;

  if p_with_sample then
    if p_business_type = 'restaurant' then perform seed_sample_menu(v_id);
    elsif p_business_type = 'retail' then perform seed_sample_retail(v_id);
    else perform seed_sample_salon(v_id);
    end if;
  end if;
  return v_id;
end;
$$;

-- Change any of: name, business_type, status, valid_until, allowed_modules, max_staff.
create or replace function public.admin_update_business(p_id uuid, p_patch jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_old jsonb;
  v_new jsonb;
begin
  if not is_platform_admin() then raise exception 'Not allowed'; end if;
  select allowed_modules into v_old from restaurants where id = p_id;
  if not found then raise exception 'Business not found'; end if;

  update restaurants set
    name          = coalesce(nullif(trim(p_patch ->> 'name'), ''), name),
    business_type = coalesce(p_patch ->> 'business_type', business_type),
    status        = coalesce(p_patch ->> 'status', status),
    valid_until   = case when p_patch ? 'valid_until' then nullif(p_patch ->> 'valid_until', '')::timestamptz else valid_until end,
    allowed_modules = coalesce(p_patch -> 'allowed_modules', allowed_modules),
    max_staff     = coalesce((p_patch ->> 'max_staff')::integer, max_staff)
  where id = p_id
  returning allowed_modules into v_new;

  -- A feature that was just allowed is switched on; one that was taken away is switched off.
  update restaurant_settings s
     set modules = (
       select jsonb_object_agg(k.key,
         case
           when not coalesce((v_new ->> k.key)::boolean, true) then false
           when coalesce((v_new ->> k.key)::boolean, true) and not coalesce((v_old ->> k.key)::boolean, true) then true
           else coalesce((s.modules ->> k.key)::boolean, false)
         end)
       from jsonb_object_keys(s.modules || '{"dine_in":0,"tables":0,"kot":0,"kitchen":0,"delivery":0}'::jsonb) as k(key))
   where s.restaurant_id = p_id;
end;
$$;

revoke execute on function public.admin_list_businesses() from public, anon;
grant  execute on function public.admin_list_businesses() to authenticated;
revoke execute on function public.admin_create_business(text, text, text, text, timestamptz, jsonb, integer, boolean) from public, anon;
grant  execute on function public.admin_create_business(text, text, text, text, timestamptz, jsonb, integer, boolean) to authenticated;
revoke execute on function public.admin_update_business(uuid, jsonb) from public, anon;
grant  execute on function public.admin_update_business(uuid, jsonb) to authenticated;

-- ---------- Invites now carry a role (the owner invite from the admin) ----------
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
  select lower(email) into v_email from auth.users where id = auth.uid();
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

create or replace function public.seed_sample_menu(p_restaurant uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  c_start uuid; c_main uuid; c_bir uuid; c_bread uuid; c_bev uuid;
  a_ac uuid; a_out uuid;
begin
  if not (is_staff(p_restaurant, array['owner','manager']::staff_role[]) or is_platform_admin()) then
    raise exception 'Not allowed';
  end if;

  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Starters', 1)  returning id into c_start;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Mains', 2)     returning id into c_main;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Biryani', 3)   returning id into c_bir;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Breads', 4)    returning id into c_bread;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Beverages', 5) returning id into c_bev;

  insert into menu_items (restaurant_id, category_id, name, description, price, is_veg, sort) values
    (p_restaurant, c_start, 'Chicken 65',          'Spicy deep-fried chicken',     220, false, 1),
    (p_restaurant, c_start, 'Gobi Manchurian',     'Indo-Chinese cauliflower',     160, true,  2),
    (p_restaurant, c_start, 'Beef Fry',            'Kerala style',                 240, false, 3),
    (p_restaurant, c_main,  'Fish Curry Meals',    'Rice, fish curry, thoran',     180, false, 1),
    (p_restaurant, c_main,  'Paneer Butter Masala','Rich tomato gravy',            210, true,  2),
    (p_restaurant, c_bir,   'Chicken Biryani',     'Malabar style, with raita',    260, false, 1),
    (p_restaurant, c_bir,   'Veg Biryani',         'Vegetables, kaima rice',       190, true,  2),
    (p_restaurant, c_bir,   'Mutton Biryani',      'Malabar style',                340, false, 3),
    (p_restaurant, c_bread, 'Kerala Porotta',      'Layered flatbread',             20, true,  1),
    (p_restaurant, c_bread, 'Appam',               'Soft rice pancake',             15, true,  2),
    (p_restaurant, c_bev,   'Fresh Lime Soda',     'Sweet or salted',               60, true,  1),
    (p_restaurant, c_bev,   'Sulaimani',           'Spiced black tea',              25, true,  2);

  insert into dining_areas (restaurant_id, name, sort) values (p_restaurant, 'AC Hall', 1) returning id into a_ac;
  insert into dining_areas (restaurant_id, name, sort) values (p_restaurant, 'Terrace', 2) returning id into a_out;

  insert into dining_tables (restaurant_id, area_id, code, seats, sort)
  select p_restaurant, a_ac, 'T' || g, case when g % 3 = 0 then 6 else 4 end, g
  from generate_series(1, 8) g;
  insert into dining_tables (restaurant_id, area_id, code, seats, sort)
  select p_restaurant, a_out, 'R' || g, 4, 100 + g
  from generate_series(1, 4) g;
end;
$$;

create or replace function public.seed_sample_retail(p_restaurant uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare c1 uuid; c2 uuid; c3 uuid; c4 uuid; c5 uuid;
begin
  if not (is_staff(p_restaurant, array['owner','manager']::staff_role[]) or is_platform_admin()) then raise exception 'Not allowed'; end if;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Cement', 1) returning id into c1;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Steel', 2) returning id into c2;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Sand & Aggregates', 3) returning id into c3;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Tiles', 4) returning id into c4;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Plumbing', 5) returning id into c5;
  insert into menu_items (restaurant_id, category_id, name, description, price, is_veg, unit, allow_decimal, tax_rate, hsn, sort) values
    (p_restaurant, c1, 'Cement OPC 53 Grade', '50 kg bag',              380, true, 'bag',  false, 18, '2523', 1),
    (p_restaurant, c1, 'Cement PPC',          '50 kg bag',              360, true, 'bag',  false, 18, '2523', 2),
    (p_restaurant, c2, 'TMT Bar 8 mm',        'Fe 500D',                 66, true, 'kg',   true,  18, '7214', 1),
    (p_restaurant, c2, 'TMT Bar 12 mm',       'Fe 500D',                 64, true, 'kg',   true,  18, '7214', 2),
    (p_restaurant, c2, 'Binding Wire',        '',                        85, true, 'kg',   true,  18, '7217', 3),
    (p_restaurant, c3, 'M-Sand',              'Manufactured sand',       55, true, 'cft',  true,  5,  '2517', 1),
    (p_restaurant, c3, 'Metal 20 mm',         'Crushed stone',           48, true, 'cft',  true,  5,  '2517', 2),
    (p_restaurant, c4, 'Vitrified Tile 2x2',  'Per square foot',         52, true, 'sqft', true,  18, '6907', 1),
    (p_restaurant, c5, 'PVC Pipe 1 inch',     '3 metre length',         210, true, 'nos',  false, 18, '3917', 1),
    (p_restaurant, c5, 'Elbow 1 inch',        '',                        18, true, 'nos',  false, 18, '3917', 2);
end;
$$;

create or replace function public.seed_sample_salon(p_restaurant uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare c1 uuid; c2 uuid; c3 uuid; c4 uuid;
begin
  if not (is_staff(p_restaurant, array['owner','manager']::staff_role[]) or is_platform_admin()) then raise exception 'Not allowed'; end if;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Hair', 1) returning id into c1;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Beard', 2) returning id into c2;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Skin', 3) returning id into c3;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Products', 4) returning id into c4;
  insert into menu_items (restaurant_id, category_id, name, description, price, is_veg, unit, allow_decimal, tax_rate, hsn, sort) values
    (p_restaurant, c1, 'Haircut (Men)',     '30 min', 150, true, 'service', false, 18, '9997', 1),
    (p_restaurant, c1, 'Haircut (Women)',   '45 min', 400, true, 'service', false, 18, '9997', 2),
    (p_restaurant, c1, 'Hair Colour',       '90 min', 1200, true, 'service', false, 18, '9997', 3),
    (p_restaurant, c1, 'Head Massage',      '20 min', 200, true, 'service', false, 18, '9997', 4),
    (p_restaurant, c2, 'Beard Trim',        '15 min', 80,  true, 'service', false, 18, '9997', 1),
    (p_restaurant, c2, 'Clean Shave',       '20 min', 100, true, 'service', false, 18, '9997', 2),
    (p_restaurant, c3, 'Facial',            '60 min', 800, true, 'service', false, 18, '9997', 1),
    (p_restaurant, c3, 'De-tan',            '30 min', 500, true, 'service', false, 18, '9997', 2),
    (p_restaurant, c4, 'Shampoo 200 ml',    '',       250, true, 'nos',     false, 18, '3305', 1),
    (p_restaurant, c4, 'Hair Wax',          '',       300, true, 'nos',     false, 18, '3305', 2);
end;
$$;

create or replace function public.create_restaurant(p_name text, p_with_sample boolean default true, p_business_type text default 'restaurant')
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
  v_modules jsonb;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if exists (select 1 from staff_members where user_id = auth.uid() and role = 'owner') and not is_platform_admin() then
    raise exception 'You already have a business. Contact your software provider to add another.';
  end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Business name is required'; end if;
  if p_business_type not in ('restaurant', 'retail', 'salon') then raise exception 'Unknown business type'; end if;

  v_modules := case p_business_type
    when 'restaurant' then '{"dine_in": true,  "tables": true,  "kot": true,  "kitchen": true,  "delivery": true}'
    when 'retail'     then '{"dine_in": false, "tables": false, "kot": false, "kitchen": false, "delivery": true}'
    else                   '{"dine_in": false, "tables": false, "kot": false, "kitchen": false, "delivery": false}'
  end::jsonb;

  -- Self sign-up starts a 14-day free trial with every feature.
  insert into restaurants (name, business_type, status, valid_until, max_staff)
  values (trim(p_name), p_business_type, 'trial', now() + interval '14 days', 5)
  returning id into v_id;
  insert into restaurant_settings (restaurant_id, modules, gst_rate, delivery_fee)
  values (v_id, v_modules,
          case when p_business_type = 'restaurant' then 5 else 18 end,
          case when p_business_type = 'restaurant' then 40 else 0 end);
  insert into staff_members (restaurant_id, user_id, role, email, title)
  values (v_id, auth.uid(), 'owner', (select lower(email) from auth.users where id = auth.uid()), 'Owner');
  if p_with_sample then
    if p_business_type = 'restaurant' then perform seed_sample_menu(v_id);
    elsif p_business_type = 'retail' then perform seed_sample_retail(v_id);
    else perform seed_sample_salon(v_id);
    end if;
  end if;
  return v_id;
end;
$$;
