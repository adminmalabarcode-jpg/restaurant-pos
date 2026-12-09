-- New clinics with "add sample" get clinic services, not salon ones.
create or replace function public.seed_sample_clinic(p_restaurant uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare c1 uuid; c2 uuid; c3 uuid;
begin
  if not (is_staff(p_restaurant, array['owner','manager']::staff_role[]) or is_platform_admin()) then raise exception 'Not allowed'; end if;
  if exists (select 1 from menu_items where restaurant_id = p_restaurant) then return; end if;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Consultation', 1) returning id into c1;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Procedures', 2) returning id into c2;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Medicines', 3) returning id into c3;
  insert into menu_items (restaurant_id, category_id, name, description, price, is_veg, unit, allow_decimal, tax_rate, hsn, sort) values
    (p_restaurant, c1, 'Consultation',             '15 min', 300,  true, 'service', false, 0,  '999312', 1),
    (p_restaurant, c1, 'Follow-up consultation',   '10 min', 150,  true, 'service', false, 0,  '999312', 2),
    (p_restaurant, c2, 'Scaling & polishing',      '30 min', 800,  true, 'service', false, 0,  '999312', 1),
    (p_restaurant, c2, 'Tooth filling',            '30 min', 1000, true, 'service', false, 0,  '999312', 2),
    (p_restaurant, c2, 'Root canal (per sitting)', '45 min', 2500, true, 'service', false, 0,  '999312', 3),
    (p_restaurant, c2, 'Extraction',               '30 min', 600,  true, 'service', false, 0,  '999312', 4),
    (p_restaurant, c2, 'IOPA X-ray',               '10 min', 250,  true, 'service', false, 0,  '999316', 5),
    (p_restaurant, c3, 'Amoxicillin 500 mg',       'Capsule', 6,   true, 'nos',     false, 12, '3004',   1),
    (p_restaurant, c3, 'Ibuprofen 400 mg',         'Tablet',  3,   true, 'nos',     false, 12, '3004',   2),
    (p_restaurant, c3, 'Chlorhexidine mouthwash',  '150 ml',  95,  true, 'nos',     false, 18, '3306',   3);
end;
$$;
revoke execute on function public.seed_sample_clinic(uuid) from public, anon, authenticated;

do $do$
declare d text; f text;
begin
  foreach f in array array['public.create_restaurant(text, boolean, text)', 'public.admin_create_business(text, text, text, text, timestamp with time zone, jsonb, integer, boolean)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('seed_sample_clinic' in d) = 0 then
      d := replace(d, E'    elsif p_business_type = ''lodge'' then perform seed_sample_lodge(v_id);\n',
                      E'    elsif p_business_type = ''lodge'' then perform seed_sample_lodge(v_id);\n'
                      || E'    elsif p_business_type = ''clinic'' then perform seed_sample_clinic(v_id);\n');
      if position('seed_sample_clinic' in d) = 0 then
        raise exception 'Could not patch %', f;
      end if;
      execute d;
    end if;
  end loop;
end
$do$;
