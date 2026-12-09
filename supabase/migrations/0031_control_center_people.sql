-- Control Center, part 2: admin roles, people in a business (temporary password or invite),
-- sign-in with a mobile number, role templates per business type, and an activity log.

-- ---------- Admin roles ----------
alter table public.platform_admins add column if not exists role text not null default 'owner';
alter table public.platform_admins add column if not exists display_name text;
do $$ begin
  alter table public.platform_admins add constraint platform_admins_role_check check (role in ('owner', 'support', 'sales'));
exception when duplicate_object then null; end $$;

create or replace function public.platform_role()
returns text language sql stable security definer set search_path = public as $$
  select role from platform_admins where user_id = auth.uid();
$$;

-- view: see everything · people: add, reset, turn off, remove people · create: new businesses
-- manage: features, type, plan, country · roles: role templates · team: admin team and settings
create or replace function public.admin_may(p_action text)
returns boolean language sql stable security definer set search_path = public as $$
  select case platform_role()
    when 'owner' then true
    when 'support' then p_action in ('view', 'people')
    when 'sales' then p_action in ('view', 'create')
    else false end;
$$;

alter table public.restaurants add column if not exists created_by uuid;

-- ---------- Activity log ----------
create table if not exists public.admin_activity (
  id            bigserial primary key,
  at            timestamptz not null default now(),
  actor         uuid,
  actor_email   text,
  action        text not null,
  restaurant_id uuid references public.restaurants(id) on delete set null,
  detail        jsonb not null default '{}'::jsonb
);
create index if not exists admin_activity_at_idx on public.admin_activity (at desc);
create index if not exists admin_activity_rid_idx on public.admin_activity (restaurant_id, at desc);
alter table public.admin_activity enable row level security;

create or replace function public.admin_log(p_action text, p_rid uuid, p_detail jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public as $$
  insert into admin_activity (actor, actor_email, action, restaurant_id, detail)
  values (auth.uid(), (select lower(email) from auth.users where id = auth.uid()), p_action, p_rid, coalesce(p_detail, '{}'::jsonb));
$$;
revoke execute on function public.admin_log(text, uuid, jsonb) from public, anon, authenticated;

create or replace function public.admin_list_activity(p_rid uuid default null, p_limit integer default 50)
returns table (id bigint, at timestamptz, actor_email text, action text, restaurant_id uuid, business text, detail jsonb)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not admin_may('view') then raise exception 'Not allowed'; end if;
  return query
    select a.id, a.at, a.actor_email, a.action, a.restaurant_id, r.name, a.detail
      from admin_activity a left join restaurants r on r.id = a.restaurant_id
     where p_rid is null or a.restaurant_id = p_rid
     order by a.at desc
     limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

-- ---------- Logins: temporary password, mobile number ----------
create table if not exists public.login_flags (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  must_change  boolean not null default false,
  phone        text,
  updated_at   timestamptz not null default now()
);
alter table public.login_flags enable row level security;
drop policy if exists "see own login flags" on public.login_flags;
create policy "see own login flags" on public.login_flags for select using (user_id = auth.uid());

-- A mobile number signs in through a private address nobody can receive mail at.
create or replace function public.login_address(p_login text)
returns text language plpgsql immutable as $$
declare v text := lower(trim(coalesce(p_login, ''))); d text;
begin
  if position('@' in v) > 0 then return v; end if;
  d := regexp_replace(v, '[^0-9]', '', 'g');
  if length(d) = 10 and d ~ '^[6-9]' then d := '91' || d;            -- Indian mobile
  elsif length(d) = 10 and d ~ '^05' then d := '971' || substr(d, 2); -- UAE mobile written 05x
  end if;
  if length(d) < 10 or length(d) > 15 then return null; end if;
  return d || '@phone.malabarcode.invalid';
end;
$$;

-- Makes the login, or finds the one that has this address. Not callable from the app.
create or replace function public.make_login(p_login text, p_password text, out user_id uuid, out created boolean)
language plpgsql security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare v_addr text := login_address(p_login); v_id uuid;
begin
  if v_addr is null or (position('@' in v_addr) > 0 and v_addr !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Enter a valid email or mobile number';
  end if;
  select id into v_id from auth.users where lower(email) = v_addr;
  if v_id is not null then user_id := v_id; created := false; return; end if;
  if p_password is null or length(p_password) < 8 then raise exception 'The temporary password needs at least 8 characters'; end if;
  v_id := gen_random_uuid();
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_addr,
    crypt(p_password, gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, 'email', v_id::text,
    jsonb_build_object('sub', v_id::text, 'email', v_addr, 'email_verified', true), null, now(), now());
  insert into login_flags (user_id, must_change, phone)
  values (v_id, true, case when v_addr like '%@phone.malabarcode.invalid' then split_part(v_addr, '@', 1) end)
  on conflict on constraint login_flags_pkey do update set must_change = true;
  user_id := v_id; created := true;
end;
$$;
revoke execute on function public.make_login(text, text) from public, anon, authenticated;

create or replace function public.my_login()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('must_change', coalesce((select must_change from login_flags where user_id = auth.uid()), false));
$$;

-- Called right after the person sets their own password.
create or replace function public.password_changed()
returns void language sql security definer set search_path = public as $$
  update login_flags set must_change = false, updated_at = now() where user_id = auth.uid();
$$;

-- ---------- Role templates ----------
create table if not exists public.role_templates (
  business_type text not null,
  key           text not null check (key ~ '^[a-z][a-z0-9_]{1,30}$' and key <> 'owner'),
  name          text not null check (length(trim(name)) between 1 and 40),
  perms         text[] not null default '{}',
  sort          integer not null default 0,
  updated_at    timestamptz not null default now(),
  primary key (business_type, key),
  constraint role_templates_perms_known check (perms <@ array['billing','settle','discount','cancel_bill','kitchen','shift','reports','menu','settings','customers','stock','clinical','prescribe','lab','pharmacy'])
);
alter table public.role_templates enable row level security;
drop policy if exists "signed-in read role templates" on public.role_templates;
create policy "signed-in read role templates" on public.role_templates for select to authenticated using (true);

insert into public.role_templates (business_type, key, name, perms, sort) values
  ('restaurant','manager','Manager','{billing,settle,discount,cancel_bill,kitchen,shift,reports,menu,settings,customers,stock}',1),
  ('restaurant','cashier','Cashier','{billing,settle,shift,customers}',2),
  ('restaurant','waiter','Waiter','{billing}',3),
  ('restaurant','kitchen','Kitchen','{kitchen}',4),
  ('restaurant','accountant','Accountant','{reports}',5),
  ('retail','manager','Manager','{billing,settle,discount,cancel_bill,shift,reports,menu,settings,customers,stock}',1),
  ('retail','cashier','Cashier','{billing,settle,shift,customers}',2),
  ('retail','sales_staff','Sales staff','{billing}',3),
  ('retail','store_keeper','Store keeper','{billing,menu,stock}',4),
  ('retail','accountant','Accountant','{reports}',5),
  ('salon','manager','Manager','{billing,settle,discount,cancel_bill,shift,reports,menu,settings,customers,stock}',1),
  ('salon','receptionist','Receptionist','{billing,settle,shift,customers}',2),
  ('salon','stylist','Stylist','{billing}',3),
  ('salon','accountant','Accountant','{reports}',4),
  ('lodge','manager','Manager','{billing,settle,discount,cancel_bill,shift,reports,menu,settings,customers,stock}',1),
  ('lodge','front_desk','Front desk','{billing,settle,shift,customers}',2),
  ('lodge','housekeeping','Housekeeping','{billing}',3),
  ('lodge','accountant','Accountant','{reports}',4),
  ('clinic','manager','Manager','{billing,settle,discount,cancel_bill,shift,reports,menu,settings,customers,stock,clinical,prescribe,lab,pharmacy}',1),
  ('clinic','front_desk','Front desk','{billing,settle,shift,customers}',2),
  ('clinic','doctor','Doctor','{billing,clinical,prescribe,lab}',3),
  ('clinic','nurse','Nurse / assistant','{billing,clinical}',4),
  ('clinic','pharmacy','Pharmacy','{billing,settle,pharmacy,stock}',5),
  ('clinic','lab','Lab','{lab}',6),
  ('clinic','accountant','Accountant','{reports}',7)
on conflict (business_type, key) do nothing;

create or replace function public.sort_perms(p text[])
returns text[] language sql immutable as $$ select coalesce(array_agg(x order by x), '{}') from unnest(p) x $$;

alter table public.staff_members add column if not exists role_key text;
alter table public.staff_members add column if not exists custom boolean not null default false;
alter table public.staff_invites add column if not exists role_key text;

-- Existing staff: match their title to a template; a person whose ticks differ keeps them as their own.
update public.staff_members s
   set role_key = t.key, custom = (sort_perms(s.perms) is distinct from sort_perms(t.perms))
  from public.restaurants r, public.role_templates t
 where r.id = s.restaurant_id and s.role <> 'owner' and s.role_key is null
   and t.business_type = r.business_type and lower(t.name) = lower(coalesce(s.title, ''));

create or replace function public.admin_save_role_template(p_type text, p_key text, p_name text, p_perms text[], p_sort integer default null)
returns integer language plpgsql security definer set search_path = public as $$
declare v_n integer; v_key text := lower(trim(p_key));
begin
  if not admin_may('roles') then raise exception 'Not allowed'; end if;
  if p_type not in ('restaurant', 'retail', 'salon', 'lodge', 'clinic') then raise exception 'Unknown business type'; end if;
  insert into role_templates (business_type, key, name, perms, sort)
  values (p_type, v_key, trim(p_name), sort_perms(coalesce(p_perms, '{}')),
          coalesce(p_sort, (select coalesce(max(sort), 0) + 1 from role_templates where business_type = p_type)))
  on conflict (business_type, key) do update
     set name = excluded.name, perms = excluded.perms, sort = coalesce(p_sort, role_templates.sort), updated_at = now();
  -- Everyone on this role gets the change, except people given their own ticks.
  update staff_members s set perms = sort_perms(coalesce(p_perms, '{}')), title = trim(p_name)
    from restaurants r
   where r.id = s.restaurant_id and r.business_type = p_type and s.role_key = v_key and not s.custom and s.role <> 'owner';
  get diagnostics v_n = row_count;
  update staff_invites i set perms = sort_perms(coalesce(p_perms, '{}')), title = trim(p_name)
    from restaurants r where r.id = i.restaurant_id and r.business_type = p_type and i.role_key = v_key;
  perform admin_log('role.saved', null, jsonb_build_object('type', p_type, 'role', v_key, 'name', trim(p_name), 'perms', p_perms, 'people_updated', v_n));
  return v_n;
end;
$$;

create or replace function public.admin_delete_role_template(p_type text, p_key text)
returns void language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  if not admin_may('roles') then raise exception 'Not allowed'; end if;
  select count(*) into v_n from staff_members s join restaurants r on r.id = s.restaurant_id
   where r.business_type = p_type and s.role_key = p_key;
  if v_n > 0 then raise exception '% people have this role. Give them another role first.', v_n; end if;
  delete from role_templates where business_type = p_type and key = p_key;
  perform admin_log('role.deleted', null, jsonb_build_object('type', p_type, 'role', p_key));
end;
$$;

create or replace function public.admin_role_usage()
returns table (business_type text, key text, people bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not admin_may('view') then raise exception 'Not allowed'; end if;
  return query
    select r.business_type::text, s.role_key, count(*) from staff_members s join restaurants r on r.id = s.restaurant_id
     where s.role_key is not null group by 1, 2;
end;
$$;

-- ---------- People in a business ----------
create or replace function public.admin_can_people(p_rid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select admin_may('people')
      or (platform_role() = 'sales' and exists (select 1 from restaurants where id = p_rid and created_by = auth.uid()));
$$;

create or replace function public.admin_business_people(p_rid uuid)
returns table (kind text, user_id uuid, invite_id uuid, name text, login text, role text, role_key text, title text,
               perms text[], custom boolean, active boolean, must_change boolean, last_sign_in_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not admin_may('view') then raise exception 'Not allowed'; end if;
  return query
    select * from (
    select 'member'::text as kind, s.user_id as user_id, null::uuid as invite_id, s.display_name as name,
           coalesce('+' || f.phone, lower(u.email))::text as login, s.role::text as role, s.role_key, s.title, s.perms, s.custom, s.active,
           coalesce(f.must_change, false) as must_change, u.last_sign_in_at, s.created_at
      from staff_members s join auth.users u on u.id = s.user_id left join login_flags f on f.user_id = s.user_id
     where s.restaurant_id = p_rid
    union all
    select 'invite', null, i.id, i.display_name, i.email, i.role::text, i.role_key, i.title, i.perms, false, true, false, null, i.created_at
      from staff_invites i where i.restaurant_id = p_rid
    ) q order by (q.role = 'owner') desc, q.created_at;
end;
$$;

create or replace function public.admin_add_person(
  p_rid uuid, p_name text, p_login text, p_role_key text, p_method text,
  p_password text default null, p_perms text[] default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r restaurants%rowtype; t role_templates%rowtype;
  v_owner boolean := lower(coalesce(p_role_key, '')) = 'owner';
  v_role staff_role; v_title text; v_perms text[]; v_custom boolean := false;
  v_addr text := login_address(p_login); v_user uuid; v_created boolean; v_used integer;
begin
  if not admin_can_people(p_rid) then raise exception 'Not allowed'; end if;
  select * into r from restaurants where id = p_rid;
  if not found then raise exception 'Business not found'; end if;
  if v_addr is null then raise exception 'Enter a valid email or mobile number'; end if;
  if p_method not in ('password', 'invite') then raise exception 'Choose a temporary password or an invite link'; end if;

  if v_owner then
    v_role := 'owner'; v_title := 'Owner'; v_perms := '{}';
  else
    select * into t from role_templates where business_type = r.business_type and key = p_role_key;
    if not found then raise exception 'Pick a role'; end if;
    v_role := case when t.key = 'manager' then 'manager' else 'cashier' end;
    v_title := t.name;
    v_perms := sort_perms(coalesce(p_perms, t.perms));
    v_custom := p_perms is not null and sort_perms(p_perms) is distinct from sort_perms(t.perms);
    select (select count(*) from staff_members where restaurant_id = p_rid and active and role <> 'owner')
         + (select count(*) from staff_invites where restaurant_id = p_rid and role <> 'owner') into v_used;
    if v_used >= r.max_staff then
      raise exception 'This plan allows % staff logins. Raise the limit in Plan first.', r.max_staff;
    end if;
  end if;

  if p_method = 'invite' then
    if v_addr like '%@phone.malabarcode.invalid' then raise exception 'An invite link needs an email address. Use a temporary password for a mobile number.'; end if;
    select id into v_user from auth.users where lower(email) = v_addr;
    if v_user is null then
      insert into staff_invites (restaurant_id, email, display_name, title, perms, role, role_key)
      values (p_rid, v_addr, nullif(trim(p_name), ''), v_title, v_perms, v_role, case when v_owner then null else p_role_key end)
      on conflict (restaurant_id, email) do update set display_name = excluded.display_name, title = excluded.title,
        perms = excluded.perms, role = excluded.role, role_key = excluded.role_key;
      perform admin_log('person.invited', p_rid, jsonb_build_object('login', v_addr, 'role', coalesce(p_role_key, 'owner')));
      return jsonb_build_object('kind', 'invite', 'login', v_addr);
    end if;
    v_created := false;
  else
    select m.user_id, m.created into v_user, v_created from make_login(p_login, p_password) m;
  end if;

  if exists (select 1 from staff_members where restaurant_id = p_rid and user_id = v_user) then
    raise exception 'This person is already in this business';
  end if;
  insert into staff_members (restaurant_id, user_id, role, email, display_name, title, perms, role_key, custom)
  values (p_rid, v_user, v_role, v_addr, nullif(trim(p_name), ''), v_title, v_perms,
          case when v_owner then null else p_role_key end, v_custom);
  perform admin_log('person.added', p_rid, jsonb_build_object('login', coalesce(login_phone(v_addr), v_addr), 'role', coalesce(p_role_key, 'owner'),
                    'method', p_method, 'new_login', v_created));
  return jsonb_build_object('kind', 'member', 'user_id', v_user, 'new_login', v_created, 'login', coalesce(login_phone(v_addr), v_addr));
end;
$$;

create or replace function public.login_phone(p_addr text)
returns text language sql immutable as $$
  select case when p_addr like '%@phone.malabarcode.invalid' then '+' || split_part(p_addr, '@', 1) end;
$$;

create or replace function public.admin_reset_password(p_rid uuid, p_user uuid, p_password text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not admin_can_people(p_rid) then raise exception 'Not allowed'; end if;
  if not exists (select 1 from staff_members where restaurant_id = p_rid and user_id = p_user) then raise exception 'Person not found in this business'; end if;
  if exists (select 1 from platform_admins where user_id = p_user) then raise exception 'This person is on the admin team. Reset their password from Admin team.'; end if;
  if p_password is null or length(p_password) < 8 then raise exception 'The temporary password needs at least 8 characters'; end if;
  update auth.users set encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now() where id = p_user;
  insert into login_flags (user_id, must_change) values (p_user, true)
  on conflict on constraint login_flags_pkey do update set must_change = true, updated_at = now();
  perform admin_log('person.password_reset', p_rid, jsonb_build_object('user_id', p_user));
end;
$$;

-- p_patch: role_key, perms (null = back to the role's ticks), active, name
create or replace function public.admin_update_person(p_rid uuid, p_user uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare s staff_members%rowtype; t role_templates%rowtype; v_type text; v_perms text[];
begin
  if not admin_can_people(p_rid) then raise exception 'Not allowed'; end if;
  select * into s from staff_members where restaurant_id = p_rid and user_id = p_user;
  if not found then raise exception 'Person not found in this business'; end if;
  select business_type into v_type from restaurants where id = p_rid;
  if p_patch ? 'role_key' and s.role <> 'owner' then
    select * into t from role_templates where business_type = v_type and key = p_patch ->> 'role_key';
    if not found then raise exception 'Pick a role'; end if;
    s.role_key := t.key; s.title := t.name; s.role := case when t.key = 'manager' then 'manager' else 'cashier' end;
    s.perms := t.perms; s.custom := false;
  end if;
  if p_patch ? 'perms' and s.role <> 'owner' then
    select * into t from role_templates where business_type = v_type and key = s.role_key;
    if jsonb_typeof(p_patch -> 'perms') = 'null' then
      s.perms := coalesce(t.perms, s.perms); s.custom := false;
    else
      select sort_perms(array_agg(x)) into v_perms from jsonb_array_elements_text(p_patch -> 'perms') x;
      s.perms := coalesce(v_perms, '{}'); s.custom := t.key is null or s.perms is distinct from sort_perms(t.perms);
    end if;
  end if;
  if p_patch ? 'active' then s.active := (p_patch ->> 'active')::boolean; end if;
  if p_patch ? 'name' then s.display_name := nullif(trim(p_patch ->> 'name'), ''); end if;
  update staff_members set role = s.role, role_key = s.role_key, title = s.title, perms = s.perms, custom = s.custom,
         active = s.active, display_name = s.display_name
   where restaurant_id = p_rid and user_id = p_user;
  perform admin_log('person.changed', p_rid, jsonb_build_object('user_id', p_user, 'change', p_patch));
end;
$$;

create or replace function public.admin_remove_person(p_rid uuid, p_user uuid, p_invite uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not admin_can_people(p_rid) then raise exception 'Not allowed'; end if;
  if p_invite is not null then
    delete from staff_invites where id = p_invite and restaurant_id = p_rid;
    perform admin_log('person.invite_cancelled', p_rid, jsonb_build_object('invite_id', p_invite));
    return;
  end if;
  if (select role from staff_members where restaurant_id = p_rid and user_id = p_user) = 'owner'
     and (select count(*) from staff_members where restaurant_id = p_rid and role = 'owner') <= 1 then
    raise exception 'A business needs an owner. Add the new owner first.';
  end if;
  delete from staff_members where restaurant_id = p_rid and user_id = p_user;
  perform admin_log('person.removed', p_rid, jsonb_build_object('user_id', p_user));
end;
$$;

-- Invites carry their role, so a later change to the role reaches them.
create or replace function public.accept_invites()
returns integer language plpgsql security definer set search_path = public as $$
declare v_email text; v_n integer := 0; i staff_invites%rowtype;
begin
  if auth.uid() is null then return 0; end if;
  select lower(email) into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then return 0; end if;
  for i in select * from staff_invites where email = v_email loop
    insert into staff_members (restaurant_id, user_id, role, email, display_name, title, perms, role_key)
    values (i.restaurant_id, auth.uid(), i.role, v_email, i.display_name,
            coalesce(i.title, case when i.role = 'owner' then 'Owner' end), i.perms, i.role_key)
    on conflict (restaurant_id, user_id) do nothing;
    delete from staff_invites where id = i.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- ---------- Admin team ----------
create or replace function public.admin_team()
returns table (user_id uuid, email text, name text, role text, is_me boolean, last_sign_in_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not admin_may('view') then raise exception 'Not allowed'; end if;
  return query
    select p.user_id, lower(u.email)::text, p.display_name, p.role, p.user_id = auth.uid(), u.last_sign_in_at, p.created_at
      from platform_admins p join auth.users u on u.id = p.user_id
     order by p.role = 'owner' desc, p.created_at;
end;
$$;

create or replace function public.admin_add_team_member(p_email text, p_name text, p_role text, p_password text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_created boolean;
begin
  if not admin_may('team') then raise exception 'Not allowed'; end if;
  if p_role not in ('owner', 'support', 'sales') then raise exception 'Pick a role'; end if;
  if position('@' in coalesce(p_email, '')) = 0 then raise exception 'Admin team members sign in with an email'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then
    if p_password is null then raise exception 'No account with this email yet. Set a temporary password to make one.'; end if;
    select m.user_id, m.created into v_user, v_created from make_login(p_email, p_password) m;
  else
    v_created := false;
  end if;
  insert into platform_admins (user_id, role, display_name) values (v_user, p_role, nullif(trim(p_name), ''))
  on conflict on constraint platform_admins_pkey do update set role = excluded.role, display_name = coalesce(excluded.display_name, platform_admins.display_name);
  perform admin_log('team.added', null, jsonb_build_object('email', lower(trim(p_email)), 'role', p_role, 'new_login', v_created));
  return jsonb_build_object('user_id', v_user, 'new_login', v_created);
end;
$$;

create or replace function public.admin_set_team_role(p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not admin_may('team') then raise exception 'Not allowed'; end if;
  if p_role not in ('owner', 'support', 'sales') then raise exception 'Pick a role'; end if;
  if p_role <> 'owner' and (select role from platform_admins where user_id = p_user) = 'owner'
     and (select count(*) from platform_admins where role = 'owner') <= 1 then
    raise exception 'There must be at least one owner';
  end if;
  update platform_admins set role = p_role where user_id = p_user;
  perform admin_log('team.role', null, jsonb_build_object('user_id', p_user, 'role', p_role));
end;
$$;

create or replace function public.admin_remove_admin(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not admin_may('team') then raise exception 'Not allowed'; end if;
  if p_user = auth.uid() then raise exception 'You cannot remove yourself. Ask another owner.'; end if;
  if (select role from platform_admins where user_id = p_user) = 'owner'
     and (select count(*) from platform_admins where role = 'owner') <= 1 then
    raise exception 'There must be at least one owner';
  end if;
  delete from platform_admins where user_id = p_user;
  perform admin_log('team.removed', null, jsonb_build_object('user_id', p_user));
end;
$$;

create or replace function public.admin_add_admin(p_email text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform admin_add_team_member(p_email, null, 'owner', null);
end;
$$;

-- ---------- Older admin functions follow the admin roles ----------
do $do$
declare f text; d text; v_check text;
begin
  foreach f in array array[
    'public.admin_update_business(uuid, jsonb)|manage',
    'public.admin_set_country(uuid, text)|manage',
    'public.admin_set_clinic(uuid, jsonb)|manage',
    'public.admin_create_business(text, text, text, text, timestamp with time zone, jsonb, integer, boolean)|create',
    'public.admin_list_businesses()|view',
    'public.admin_daily_sales(integer, text)|view',
    'public.admin_get_clinic(uuid)|view',
    'public.admin_list_admins()|view'
  ] loop
    begin
      d := pg_get_functiondef(split_part(f, '|', 1)::regprocedure);
    exception when undefined_function then continue; end;
    v_check := format('if not admin_may(%L) then raise exception ''Not allowed''; end if;', split_part(f, '|', 2));
    if position('admin_may(' in d) = 0 then
      if position('if not is_platform_admin() then raise exception ''Not allowed''; end if;' in d) = 0 then
        raise exception 'Could not find the admin check in %', f;
      end if;
      d := replace(d, 'if not is_platform_admin() then raise exception ''Not allowed''; end if;', v_check);
      execute d;
    end if;
  end loop;

  -- A new business can start without an owner (the owner is added next, with a password or an invite),
  -- remembers who made it, and Sales can only start trials.
  d := pg_get_functiondef('public.admin_create_business(text, text, text, text, timestamp with time zone, jsonb, integer, boolean)'::regprocedure);
  if position('created_by = auth.uid()' in d) = 0 then
    d := replace(d, $r$if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid owner email'; end if;$r$,
      $r$if v_email = '' then v_email := null; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid owner email'; end if;
  if platform_role() = 'sales' and p_status <> 'trial' then raise exception 'Sales can only start a trial'; end if;$r$);
    d := replace(d, $r$  select id into v_user from auth.users where lower(email) = v_email;
  if v_user is not null then$r$, $r$  update restaurants set created_by = auth.uid() where id = v_id;
  perform admin_log('business.created', v_id, jsonb_build_object('name', trim(p_name), 'type', p_business_type, 'status', p_status));
  select id into v_user from auth.users where lower(email) = v_email;
  if v_email is null then
    null;
  elsif v_user is not null then$r$);
    if position('created_by = auth.uid()' in d) = 0 or position('if v_email is null then' in d) = 0 then
      raise exception 'Could not patch admin_create_business';
    end if;
    execute d;
  end if;
end;
$do$;

revoke execute on function public.platform_role() from public, anon;
grant execute on function public.platform_role() to authenticated;
revoke execute on function public.admin_may(text) from public, anon;
grant execute on function public.admin_may(text) to authenticated;
revoke execute on function public.admin_can_people(uuid) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array[
    'admin_list_activity(uuid, integer)', 'my_login()', 'password_changed()',
    'admin_save_role_template(text, text, text, text[], integer)', 'admin_delete_role_template(text, text)', 'admin_role_usage()',
    'admin_business_people(uuid)', 'admin_add_person(uuid, text, text, text, text, text, text[])',
    'admin_reset_password(uuid, uuid, text)', 'admin_update_person(uuid, uuid, jsonb)', 'admin_remove_person(uuid, uuid, uuid)',
    'admin_team()', 'admin_add_team_member(text, text, text, text)', 'admin_set_team_role(uuid, text)',
    'admin_remove_admin(uuid)', 'admin_add_admin(text)', 'accept_invites()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
