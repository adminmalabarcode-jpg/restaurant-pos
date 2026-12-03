-- Stylist photos: shown on the calendar, the bill screen and the public booking page.
alter table public.stylists add column if not exists photo_url text;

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
    'stylists', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'photo_url', photo_url) order by sort, name), '[]')
                   from stylists where restaurant_id = v_id and active and online)
  );
end;
$$;
grant execute on function public.booking_info(text) to anon, authenticated;
