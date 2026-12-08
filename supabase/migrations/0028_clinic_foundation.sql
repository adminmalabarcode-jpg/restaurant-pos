-- Clinic / hospital: a fifth business type.
-- The clinic picks its categories (dental, eye, general…); the software provider picks its add-ons.
-- This step only adds the type, its settings and the staff rights. Patient records, tokens,
-- visits and prescriptions get their own tables in the next step.

alter table public.restaurants drop constraint if exists restaurants_business_type_check;
alter table public.restaurants add constraint restaurants_business_type_check
  check (business_type in ('restaurant', 'retail', 'salon', 'lodge', 'clinic'));

-- { "categories": ["dental"], "addons": { "booking": true, "pharmacy": false, … } }
alter table public.restaurant_settings add column if not exists clinic jsonb not null default '{}'::jsonb;

-- Clinic staff rights.
alter table public.staff_members drop constraint if exists staff_perms_known;
alter table public.staff_members add constraint staff_perms_known check (perms <@ array[
  'billing','settle','discount','cancel_bill','kitchen','shift','reports','menu','settings','customers','stock',
  'clinical','prescribe','lab','pharmacy']);
alter table public.staff_invites drop constraint if exists staff_invites_perms_check;
alter table public.staff_invites add constraint staff_invites_perms_check check (perms <@ array[
  'billing','settle','discount','cancel_bill','kitchen','shift','reports','menu','settings','customers','stock',
  'clinical','prescribe','lab','pharmacy']);

-- New clinics: appointments, stock (pharmacy) and returns on; restaurant features off.
create or replace function public.module_defaults()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_type text;
begin
  select business_type into v_type from restaurants where id = new.restaurant_id;
  new.modules := jsonb_build_object(
      'stock',        v_type in ('retail', 'salon', 'clinic'),
      'khata',        v_type = 'retail',
      'quotes',       v_type = 'retail',
      'returns',      v_type in ('retail', 'clinic'),
      'appointments', v_type in ('salon', 'clinic'),
      'loyalty',      v_type = 'salon',
      'rooms',        v_type = 'lodge')
    || case when v_type in ('lodge', 'clinic')
            then '{"dine_in": false, "tables": false, "kot": false, "kitchen": false, "delivery": false}'::jsonb
            else '{}'::jsonb end
    || coalesce(new.modules, '{}'::jsonb);
  if v_type = 'salon' then
    new.loyalty := coalesce(new.loyalty, '{}'::jsonb) || '{"on": true}'::jsonb;
    if not exists (select 1 from stylists where restaurant_id = new.restaurant_id) then
      insert into stylists (restaurant_id, name) values (new.restaurant_id, 'Stylist 1');
    end if;
  end if;
  if v_type = 'clinic' and coalesce(new.clinic, '{}'::jsonb) = '{}'::jsonb then
    new.clinic := '{"categories": ["general"], "addons": {"booking": true, "whatsapp": true, "consent": true, "docapp": true}}'::jsonb;
  end if;
  return new;
end;
$$;

-- Both sign-up paths accept a clinic.
do $do$
declare d text; f text;
begin
  foreach f in array array['public.create_restaurant(text, boolean, text)', 'public.admin_create_business(text, text, text, text, timestamp with time zone, jsonb, integer, boolean)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('''clinic''' in d) = 0 then
      d := replace(d, E'if p_business_type not in (''restaurant'', ''retail'', ''salon'', ''lodge'') then',
                      E'if p_business_type not in (''restaurant'', ''retail'', ''salon'', ''lodge'', ''clinic'') then');
      if position('''clinic''' in d) = 0 then
        raise exception 'Could not patch %', f;
      end if;
      execute d;
    end if;
  end loop;
end
$do$;

-- Only the software provider sets a clinic's add-ons; the owner may change its categories.
create or replace function public.clinic_settings_rules()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if coalesce(current_setting('app.clinic_admin', true), '') <> 'on'
     and (new.clinic -> 'addons') is distinct from (old.clinic -> 'addons') then
    new.clinic := jsonb_set(coalesce(new.clinic, '{}'::jsonb), '{addons}', coalesce(old.clinic -> 'addons', '{}'::jsonb));
  end if;
  return new;
end;
$$;
drop trigger if exists c_clinic_settings_rules on public.restaurant_settings;
create trigger c_clinic_settings_rules before update on public.restaurant_settings
  for each row execute function public.clinic_settings_rules();
revoke execute on function public.clinic_settings_rules() from public, anon, authenticated;

create or replace function public.admin_set_clinic(p_id uuid, p_clinic jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'Not allowed'; end if;
  if (select business_type from restaurants where id = p_id) is distinct from 'clinic' then
    raise exception 'Not a clinic';
  end if;
  if jsonb_typeof(p_clinic -> 'categories') <> 'array' or jsonb_array_length(p_clinic -> 'categories') = 0 then
    raise exception 'Pick at least one category';
  end if;
  perform set_config('app.clinic_admin', 'on', true);
  update restaurant_settings
     set clinic = jsonb_build_object('categories', p_clinic -> 'categories', 'addons', coalesce(p_clinic -> 'addons', '{}'::jsonb))
   where restaurant_id = p_id;
  perform set_config('app.clinic_admin', 'off', true);
end;
$$;
revoke execute on function public.admin_set_clinic(uuid, jsonb) from public, anon;
grant  execute on function public.admin_set_clinic(uuid, jsonb) to authenticated;

create or replace function public.admin_get_clinic(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'Not allowed'; end if;
  return (select clinic from restaurant_settings where restaurant_id = p_id);
end;
$$;
revoke execute on function public.admin_get_clinic(uuid) from public, anon;
grant  execute on function public.admin_get_clinic(uuid) to authenticated;
