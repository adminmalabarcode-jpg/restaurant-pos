-- =====================================================================
-- Client reminders (WhatsApp, one tap each)
--  * which reminders a business sends, and their message text
--  * reminder_queue: who should get which message today
--  * reminder_log: what was sent or skipped, so nobody gets it twice
-- =====================================================================

alter table public.restaurant_settings
  add column if not exists reminders jsonb not null default '{
    "confirm": true, "before": true, "before_hours": 24,
    "rebook": true, "rebook_days": 30,
    "birthday": true, "miss": false, "miss_days": 60,
    "texts": {}
  }'::jsonb;

create table if not exists public.reminder_log (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  kind           text not null check (kind in ('confirm', 'before', 'rebook', 'birthday', 'miss')),
  customer_id    uuid references public.customers(id) on delete set null,
  phone          text not null,
  ref            text not null,           -- appointment id, birthday year, or last-visit date
  appointment_id uuid references public.appointments(id) on delete set null,
  skipped        boolean not null default false,
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  unique (restaurant_id, kind, phone, ref)
);
create index if not exists reminder_log_day_idx on public.reminder_log (restaurant_id, created_at desc);
alter table public.reminder_log enable row level security;
drop policy if exists "staff read reminder log" on public.reminder_log;
create policy "staff read reminder log" on public.reminder_log for select using (is_staff(restaurant_id));

-- Who should get a message today.
create or replace function public.reminder_queue(p_restaurant uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_tz text; s jsonb; v_today date; v_out jsonb;
begin
  if not (can(p_restaurant, 'billing') or can(p_restaurant, 'customers')) then raise exception 'You do not have permission'; end if;
  select time_zone into v_tz from restaurants where id = p_restaurant;
  select reminders into s from restaurant_settings where restaurant_id = p_restaurant;
  v_today := (now() at time zone v_tz)::date;

  with visits as (
    select o.customer_id, max((o.settled_at at time zone v_tz)::date) as last_visit
      from orders o where o.restaurant_id = p_restaurant and o.status = 'settled' and o.customer_id is not null
     group by o.customer_id
  ), upcoming as (
    select distinct customer_phone from appointments
     where restaurant_id = p_restaurant and starts_at > now() and status in ('booked', 'arrived') and customer_phone is not null
  ), q as (
    -- Booking confirmation: booked in the last 3 days, still ahead.
    select 'confirm' as kind, a.customer_id, a.customer_name as name, a.customer_phone as phone, a.id::text as ref,
           a.id as appointment_id, a.starts_at, null::date as day, 1 as prio,
           (select st.name from stylists st where st.id = a.stylist_id) as stylist
      from appointments a
     where coalesce((s ->> 'confirm')::boolean, true)
       and a.restaurant_id = p_restaurant and a.status = 'booked' and a.customer_phone is not null
       and a.starts_at > now() and a.created_at > now() - interval '3 days'
    union all
    -- Visit reminder: starting within the next N hours (and not already confirmed in the last 6 hours).
    select 'before', a.customer_id, a.customer_name, a.customer_phone, a.id::text, a.id, a.starts_at, null, 2,
           (select st.name from stylists st where st.id = a.stylist_id)
      from appointments a
     where coalesce((s ->> 'before')::boolean, true)
       and a.restaurant_id = p_restaurant and a.status in ('booked', 'arrived') and a.customer_phone is not null
       and a.starts_at > now() and a.starts_at < now() + make_interval(hours => coalesce((s ->> 'before_hours')::integer, 24))
       and a.created_at < now() - interval '6 hours'
    union all
    -- Birthday: today or in the next 7 days (also across New Year).
    select 'birthday', c.id, c.name, c.phone, extract(year from bd.d)::text, null, null, bd.d, 3, null
      from customers c
      cross join lateral (
        select case when x < v_today then (make_date(extract(year from v_today)::integer + 1, extract(month from c.birthday)::integer, 1)
                                           + (extract(day from c.birthday)::integer - 1)) else x end as d
          from (select make_date(extract(year from v_today)::integer, extract(month from c.birthday)::integer, 1)
                       + (extract(day from c.birthday)::integer - 1) as x) y
      ) bd
     where coalesce((s ->> 'birthday')::boolean, true)
       and c.restaurant_id = p_restaurant and c.birthday is not null and c.phone is not null
       and bd.d between v_today and v_today + 7
    union all
    -- Time to rebook: last visit N days ago (up to 14 days late), nothing booked.
    select 'rebook', c.id, c.name, c.phone, v.last_visit::text, null, null, v.last_visit, 4, null
      from customers c join visits v on v.customer_id = c.id
     where coalesce((s ->> 'rebook')::boolean, true)
       and c.restaurant_id = p_restaurant and c.phone is not null
       and v.last_visit between v_today - coalesce((s ->> 'rebook_days')::integer, 30) - 14
                            and v_today - coalesce((s ->> 'rebook_days')::integer, 30)
       and not exists (select 1 from upcoming u where u.customer_phone = c.phone)
    union all
    -- We miss you: no visit for N days (up to 30 days more).
    select 'miss', c.id, c.name, c.phone, v.last_visit::text, null, null, v.last_visit, 5, null
      from customers c join visits v on v.customer_id = c.id
     where coalesce((s ->> 'miss')::boolean, false)
       and c.restaurant_id = p_restaurant and c.phone is not null
       and v.last_visit between v_today - coalesce((s ->> 'miss_days')::integer, 60) - 30
                            and v_today - coalesce((s ->> 'miss_days')::integer, 60)
       and not (coalesce((s ->> 'rebook')::boolean, true)
                and v.last_visit between v_today - coalesce((s ->> 'rebook_days')::integer, 30) - 14
                                     and v_today - coalesce((s ->> 'rebook_days')::integer, 30))
       and not exists (select 1 from upcoming u where u.customer_phone = c.phone)
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', q.kind, 'customer_id', q.customer_id, 'name', q.name, 'phone', q.phone,
                                               'ref', q.ref, 'appointment_id', q.appointment_id, 'starts_at', q.starts_at, 'day', q.day,
                                               'stylist', q.stylist)
                            order by q.prio, q.starts_at nulls last, q.day nulls last, q.name), '[]')
    into v_out
    from q
   where not exists (select 1 from reminder_log l
                      where l.restaurant_id = p_restaurant and l.kind = q.kind and l.phone = q.phone and l.ref = q.ref);
  return v_out;
end;
$$;

create or replace function public.log_reminder(p_restaurant uuid, p_kind text, p_phone text, p_ref text,
                                               p_customer uuid default null, p_appointment uuid default null, p_skipped boolean default false)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not (can(p_restaurant, 'billing') or can(p_restaurant, 'customers')) then raise exception 'You do not have permission'; end if;
  if p_customer is not null and not exists (select 1 from customers where id = p_customer and restaurant_id = p_restaurant) then
    raise exception 'Client not found';
  end if;
  insert into reminder_log (restaurant_id, kind, customer_id, phone, ref, appointment_id, skipped)
  values (p_restaurant, p_kind, p_customer, p_phone, p_ref,
          (select id from appointments where id = p_appointment and restaurant_id = p_restaurant), p_skipped)
  on conflict (restaurant_id, kind, phone, ref) do nothing;
end;
$$;

revoke execute on function public.reminder_queue(uuid) from public, anon;
grant  execute on function public.reminder_queue(uuid) to authenticated;
revoke execute on function public.log_reminder(uuid, text, text, text, uuid, uuid, boolean) from public, anon;
grant  execute on function public.log_reminder(uuid, text, text, text, uuid, uuid, boolean) to authenticated;
