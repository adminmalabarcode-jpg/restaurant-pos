create table if not exists public.feature_catalog (
  key   text primary key,
  label text not null check (length(trim(label)) between 1 and 60),
  hint  text not null default '',
  grp   text not null default 'Other',
  sort  integer not null default 0
);
alter table public.feature_catalog enable row level security;
drop policy if exists "read feature catalog" on public.feature_catalog;
create policy "read feature catalog" on public.feature_catalog for select to authenticated using (true);

create table if not exists public.type_features (
  business_type text not null check (business_type in ('restaurant','retail','salon','lodge','clinic')),
  key           text not null references public.feature_catalog(key) on delete cascade,
  state         text not null check (state in ('on','opt','no')),
  primary key (business_type, key)
);
alter table public.type_features enable row level security;
drop policy if exists "read type features" on public.type_features;
create policy "read type features" on public.type_features for select to authenticated using (true);

insert into public.feature_catalog (key, label, hint, grp, sort) values
  ('dine_in','Dine-in orders','Customers sit at a table','Selling',1),
  ('tables','Tables screen','Floor view with table status','Selling',2),
  ('delivery','Delivery','Address, delivery charge','Selling',3),
  ('quotes','Quotations and challans','Quotes that become bills, delivery challans','Selling',4),
  ('returns','Returns and credit notes','Take items back, refund or reduce khata','Selling',5),
  ('kot','KOT','Send order tickets to the kitchen','Kitchen',10),
  ('kitchen','Kitchen screen','Live screen for cooks','Kitchen',11),
  ('rooms','Rooms and front desk','Bookings, check-in, room bills, Booking.com and Agoda','Bookings',20),
  ('appointments','Appointments and online booking','Calendar, booking link for clients','Bookings',21),
  ('consent','Consent forms','Guests or patients read and sign your forms online','Bookings',22),
  ('customers','Customers','Customer list and history','Customers',30),
  ('loyalty','Loyalty, packages and memberships','Points on every bill, prepaid packs, member discounts','Customers',31),
  ('reports','Reports','Sales, tax and period reports','Money and stock',40),
  ('stock','Stock and purchases','Stock counts, low-stock alerts, supplier bills, bill scan','Money and stock',41),
  ('khata','Khata (credit)','Sell on credit, limits, collect later','Money and stock',42)
on conflict (key) do nothing;

insert into public.type_features (business_type, key, state)
select t.bt, f.key, (string_to_array(f.states, ','))[t.i]
from (values ('dine_in','on,no,no,opt,no'), ('tables','on,no,no,opt,no'), ('kot','on,no,no,opt,no'), ('kitchen','on,no,no,opt,no'),
             ('delivery','on,opt,no,no,no'), ('customers','on,on,on,on,on'), ('reports','on,on,on,on,on'), ('stock','opt,on,opt,opt,on'),
             ('khata','opt,on,opt,no,no'), ('quotes','no,on,no,no,no'), ('returns','no,on,opt,no,opt'), ('appointments','no,no,on,no,on'),
             ('loyalty','opt,opt,on,opt,no'), ('rooms','no,no,no,on,no'), ('consent','no,no,no,opt,on')) f(key, states)
cross join (values ('restaurant',1), ('retail',2), ('salon',3), ('lodge',4), ('clinic',5)) t(bt, i)
on conflict (business_type, key) do nothing;

create or replace function public.apply_type_features(p_rid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_type text; v_allowed jsonb; v_mods jsonb; f record;
begin
  select business_type, coalesce(allowed_modules, '{}'::jsonb) into v_type, v_allowed from restaurants where id = p_rid;
  select coalesce(modules, '{}'::jsonb) into v_mods from restaurant_settings where restaurant_id = p_rid;
  for f in select key, state from type_features where business_type = v_type loop
    if f.state = 'no' then
      v_allowed := v_allowed || jsonb_build_object(f.key, false);
      v_mods := v_mods || jsonb_build_object(f.key, false);
    else
      v_mods := v_mods || jsonb_build_object(f.key, f.state = 'on' and coalesce((v_allowed ->> f.key)::boolean, true));
    end if;
  end loop;
  update restaurants set allowed_modules = v_allowed where id = p_rid;
  update restaurant_settings set modules = v_mods where restaurant_id = p_rid;
end;
$$;
revoke execute on function public.apply_type_features(uuid) from public, anon, authenticated;

create or replace function public.admin_feature_usage()
returns table (business_type text, key text, businesses bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not admin_may('view') then raise exception 'Not allowed'; end if;
  return query
    select r.business_type::text, f.key, count(*)
      from restaurants r join restaurant_settings s on s.restaurant_id = r.id
      cross join feature_catalog f
     where coalesce((s.modules ->> f.key)::boolean, false) or (f.key in ('customers','reports') and coalesce((r.allowed_modules ->> f.key)::boolean, true))
     group by 1, 2;
end;
$$;

create or replace function public.admin_save_feature(p_key text, p_label text, p_hint text, p_states jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare v_t text; v_state text; v_n integer := 0; v_c integer;
begin
  if not admin_may('roles') then raise exception 'Not allowed'; end if;
  if not exists (select 1 from feature_catalog where key = p_key) then raise exception 'Unknown feature'; end if;
  update feature_catalog set label = trim(p_label), hint = coalesce(trim(p_hint), '') where key = p_key;
  for v_t, v_state in select * from jsonb_each_text(coalesce(p_states, '{}'::jsonb)) loop
    if v_t not in ('restaurant','retail','salon','lodge','clinic') or v_state not in ('on','opt','no') then raise exception 'Wrong value'; end if;
    insert into type_features (business_type, key, state) values (v_t, p_key, v_state)
    on conflict (business_type, key) do update set state = excluded.state;
    if v_state = 'no' then
      update restaurants r set allowed_modules = coalesce(r.allowed_modules, '{}'::jsonb) || jsonb_build_object(p_key, false)
       where r.business_type = v_t and coalesce((r.allowed_modules ->> p_key)::boolean, true);
      get diagnostics v_c = row_count; v_n := v_n + v_c;
      update restaurant_settings s set modules = coalesce(s.modules, '{}'::jsonb) || jsonb_build_object(p_key, false)
        from restaurants r where r.id = s.restaurant_id and r.business_type = v_t;
    else
      update restaurants r set allowed_modules = coalesce(r.allowed_modules, '{}'::jsonb) || jsonb_build_object(p_key, true)
       where r.business_type = v_t and (r.allowed_modules ->> p_key) = 'false';
    end if;
  end loop;
  perform admin_log('feature.saved', null, jsonb_build_object('feature', p_key, 'label', trim(p_label), 'states', p_states, 'turned_off', v_n));
  return v_n;
end;
$$;

do $$ declare f text; begin
  foreach f in array array['admin_feature_usage()', 'admin_save_feature(text, text, text, jsonb)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

do $do$
declare d text;
begin
  d := pg_get_functiondef('public.admin_create_business(text, text, text, text, timestamp with time zone, jsonb, integer, boolean)'::regprocedure);
  if position('apply_type_features' in d) = 0 then
    d := regexp_replace(d, '\n  return v_id;\nend;', E'\n  perform apply_type_features(v_id);\n  return v_id;\nend;');
    if position('apply_type_features' in d) = 0 then raise exception 'Could not patch admin_create_business'; end if;
    execute d;
  end if;
end;
$do$;
