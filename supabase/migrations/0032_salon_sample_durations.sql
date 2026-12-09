create or replace function public.seed_sample_salon(p_restaurant uuid)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare c1 uuid; c2 uuid; c3 uuid; c4 uuid;
begin
  if not (is_staff(p_restaurant, array['owner','manager']::staff_role[]) or is_platform_admin()) then raise exception 'Not allowed'; end if;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Hair', 1) returning id into c1;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Beard', 2) returning id into c2;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Skin', 3) returning id into c3;
  insert into categories (restaurant_id, name, sort) values (p_restaurant, 'Products', 4) returning id into c4;
  insert into menu_items (restaurant_id, category_id, name, description, price, is_veg, unit, allow_decimal, tax_rate, hsn, sort, duration_min) values
    (p_restaurant, c1, 'Haircut (Men)',     '30 min', 150, true, 'service', false, 18, '9997', 1, 30),
    (p_restaurant, c1, 'Haircut (Women)',   '45 min', 400, true, 'service', false, 18, '9997', 2, 45),
    (p_restaurant, c1, 'Hair Colour',       '90 min', 1200, true, 'service', false, 18, '9997', 3, 90),
    (p_restaurant, c1, 'Head Massage',      '20 min', 200, true, 'service', false, 18, '9997', 4, 20),
    (p_restaurant, c2, 'Beard Trim',        '15 min', 80,  true, 'service', false, 18, '9997', 1, 15),
    (p_restaurant, c2, 'Clean Shave',       '20 min', 100, true, 'service', false, 18, '9997', 2, 20),
    (p_restaurant, c3, 'Facial',            '60 min', 800, true, 'service', false, 18, '9997', 1, 60),
    (p_restaurant, c3, 'De-tan',            '30 min', 500, true, 'service', false, 18, '9997', 2, 30),
    (p_restaurant, c4, 'Shampoo 200 ml',    '',       250, true, 'nos',     false, 18, '3305', 1, null),
    (p_restaurant, c4, 'Hair Wax',          '',       300, true, 'nos',     false, 18, '3305', 2, null);
end;
$function$;

update public.menu_items m set duration_min = (substring(m.description from '^(\d+) min'))::int
 where m.duration_min is null and m.unit = 'service' and m.description ~ '^\d+ min$'
   and exists (select 1 from public.restaurants r where r.id = m.restaurant_id and r.business_type = 'salon');
