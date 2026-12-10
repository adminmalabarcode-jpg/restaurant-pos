-- Own login page add-on: the super admin turns on allowed_modules.own_login for one business;
-- its staff then sign in at /<slug> with the business's name, logo, colour and welcome line.

alter table restaurant_settings add column if not exists login_welcome text;

-- Names the app already uses as its own pages; a business link can never be one of these.
create or replace function reserved_slug(p text)
returns boolean
language sql
immutable
as $$
  select p = any (array[
    'admin','api','book','consent','login','print','reset-password','visit','home','more','pos','tables','calendar',
    'held','kitchen','quotes','challans','returns','customers','khata','offers','reminders','stock','purchases',
    'menu','shift','reports','vat','commission','rooms','staff','settings','clinic','icons','favicon.ico',
    'manifest.webmanifest','_next','www','app'
  ]);
$$;

-- Gives the business a link name if it has none (from its name, made unique).
create or replace function ensure_business_slug(p_rid uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare v_slug text; v_base text; n int := 1;
begin
  select booking_slug into v_slug from restaurants where id = p_rid;
  if v_slug is not null then return v_slug; end if;
  select trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g')) into v_base from restaurants where id = p_rid;
  if v_base is null or length(v_base) < 3 then v_base := 'business'; end if;
  v_base := left(v_base, 40);
  v_slug := v_base;
  while reserved_slug(v_slug) or exists (select 1 from restaurants where booking_slug = v_slug) loop
    n := n + 1;
    v_slug := v_base || '-' || n;
  end loop;
  update restaurants set booking_slug = v_slug where id = p_rid;
  return v_slug;
end;
$$;
revoke all on function ensure_business_slug(uuid) from public, anon, authenticated;

-- What the business's own sign-in page shows. Null when the add-on is off or the link is unknown.
create or replace function login_brand(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'name', r.name,
    'logo_url', r.logo_url,
    'brand_color', r.brand_color,
    'welcome', coalesce(nullif(trim(s.login_welcome), ''), null))
  from restaurants r
  left join restaurant_settings s on s.restaurant_id = r.id
  where r.booking_slug = lower(trim(p_slug))
    and coalesce((r.allowed_modules ->> 'own_login')::boolean, false)
    and r.status <> 'suspended'
  limit 1;
$$;
grant execute on function login_brand(text) to anon, authenticated;

-- The Control Center switch: same as before, and the business gets a link name when the add-on is turned on.
CREATE OR REPLACE FUNCTION public.admin_update_business(p_id uuid, p_patch jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_old jsonb;
  v_new jsonb;
begin
  if not admin_may('manage') then raise exception 'Not allowed'; end if;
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

  if coalesce((v_new ->> 'own_login')::boolean, false) then
    perform ensure_business_slug(p_id);
  end if;
end;
$function$;

-- The business's own sign-in link, for the Control Center and the owner. Null when the add-on is off.
create or replace function admin_login_link(p_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case when (admin_may('view') or is_staff(p_id, '{owner}')) and coalesce((allowed_modules ->> 'own_login')::boolean, false) then booking_slug end
  from restaurants where id = p_id;
$$;
grant execute on function admin_login_link(uuid) to authenticated;

-- A business link can never take the name of one of the app's pages.
alter table restaurants add constraint booking_slug_not_reserved check (booking_slug is null or not reserved_slug(booking_slug));
