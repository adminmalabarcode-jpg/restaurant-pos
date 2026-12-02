-- =====================================================================
-- Control Center (super admin) helpers
--  * richer business list (colours, logo, contact, items, total sales)
--  * manage which accounts are super admins
--  * platform-wide sales per day for the overview chart
-- =====================================================================

drop function if exists public.admin_list_businesses();
create or replace function public.admin_list_businesses()
returns table (
  id uuid, name text, business_type text, status text, valid_until timestamptz,
  allowed_modules jsonb, max_staff integer, created_at timestamptz,
  owner_email text, owner_pending boolean, staff_count bigint,
  bills_today bigint, sales_today numeric, last_bill_at timestamptz,
  brand_color text, logo_url text, phone text, address text,
  item_count bigint, bills_total bigint, sales_30d numeric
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
           (select max(o.created_at) from orders o where o.restaurant_id = r.id),
           r.brand_color, r.logo_url, r.phone, r.address,
           (select count(*) from menu_items m where m.restaurant_id = r.id),
           (select count(*) from orders o where o.restaurant_id = r.id and o.status = 'settled'),
           (select coalesce(sum(o.total), 0) from orders o where o.restaurant_id = r.id and o.status = 'settled'
               and o.settled_at >= now() - interval '30 days')
      from restaurants r
     order by r.created_at desc;
end;
$$;
revoke execute on function public.admin_list_businesses() from public, anon;
grant  execute on function public.admin_list_businesses() to authenticated;

-- Sales across every business, per day (India time), for the last N days.
create or replace function public.admin_daily_sales(p_days integer default 14)
returns table (day date, bills bigint, sales numeric)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'Not allowed'; end if;
  return query
    select d::date,
           count(o.id),
           coalesce(sum(o.total), 0)
      from generate_series((now() at time zone 'Asia/Kolkata')::date - (greatest(p_days, 1) - 1), (now() at time zone 'Asia/Kolkata')::date, interval '1 day') d
      left join orders o
        on o.status = 'settled'
       and (o.settled_at at time zone 'Asia/Kolkata')::date = d::date
     group by d
     order by d;
end;
$$;
revoke execute on function public.admin_daily_sales(integer) from public, anon;
grant  execute on function public.admin_daily_sales(integer) to authenticated;

create or replace function public.admin_list_admins()
returns table (user_id uuid, email text, created_at timestamptz, is_me boolean)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'Not allowed'; end if;
  return query
    select p.user_id, lower(u.email)::text, p.created_at, p.user_id = auth.uid()
      from platform_admins p join auth.users u on u.id = p.user_id
     order by p.created_at;
end;
$$;

-- The person must already have an account (they sign up once at the login page).
create or replace function public.admin_add_admin(p_email text)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_user uuid;
begin
  if not is_platform_admin() then raise exception 'Not allowed'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then
    raise exception 'No account with this email yet. Ask them to create an account first, then add them here.';
  end if;
  insert into platform_admins (user_id) values (v_user) on conflict do nothing;
end;
$$;

create or replace function public.admin_remove_admin(p_user uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'Not allowed'; end if;
  if p_user = auth.uid() then raise exception 'You cannot remove yourself. Ask another super admin.'; end if;
  if (select count(*) from platform_admins) <= 1 then raise exception 'There must be at least one super admin'; end if;
  delete from platform_admins where user_id = p_user;
end;
$$;

revoke execute on function public.admin_list_admins() from public, anon;
grant  execute on function public.admin_list_admins() to authenticated;
revoke execute on function public.admin_add_admin(text) from public, anon;
grant  execute on function public.admin_add_admin(text) to authenticated;
revoke execute on function public.admin_remove_admin(uuid) from public, anon;
grant  execute on function public.admin_remove_admin(uuid) to authenticated;
