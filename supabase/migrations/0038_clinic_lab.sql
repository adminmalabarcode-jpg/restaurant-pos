create table if not exists public.lab_tests (
  item_id       uuid primary key references public.menu_items(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  params        jsonb not null default '[]'::jsonb,
  where_done    text not null default 'clinic' check (where_done in ('clinic', 'outside')),
  lab_name      text not null default '',
  updated_at    timestamptz not null default now()
);
alter table public.lab_tests enable row level security;
drop policy if exists "staff read lab tests" on public.lab_tests;
create policy "staff read lab tests" on public.lab_tests for select to authenticated using (is_staff(restaurant_id));

create table if not exists public.lab_orders (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  patient_id    uuid not null references public.clinic_patients(id) on delete cascade,
  visit_id      uuid references public.clinic_visits(id) on delete set null,
  doctor_id     uuid references public.clinic_doctors(id) on delete set null,
  item_id       uuid references public.menu_items(id) on delete set null,
  name          text not null,
  status        text not null default 'ordered' check (status in ('ordered', 'sample', 'sent', 'result', 'seen', 'cancelled')),
  where_done    text not null default 'clinic' check (where_done in ('clinic', 'outside')),
  lab_name      text not null default '',
  results       jsonb not null default '[]'::jsonb,
  note          text not null default '',
  file_path     text,
  order_id      uuid references public.orders(id) on delete set null,
  ordered_at    timestamptz not null default now(),
  sample_at     timestamptz,
  result_at     timestamptz,
  seen_at       timestamptz,
  created_by    uuid
);
create index if not exists lab_orders_rid_status on public.lab_orders (restaurant_id, status, ordered_at desc);
create index if not exists lab_orders_patient on public.lab_orders (patient_id, ordered_at desc);
alter table public.lab_orders enable row level security;
drop policy if exists "staff read lab orders" on public.lab_orders;
create policy "staff read lab orders" on public.lab_orders for select to authenticated using (is_staff(restaurant_id));

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'lab_orders') then
    alter publication supabase_realtime add table public.lab_orders;
  end if;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lab-reports', 'lab-reports', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'])
on conflict (id) do update set public = false;

create or replace function public.lab_file_ok(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from restaurants r where r.id::text = split_part(p_name, '/', 1)
                 and (can(r.id, 'lab') or can(r.id, 'clinical')));
$$;
revoke execute on function public.lab_file_ok(text) from public, anon;
grant execute on function public.lab_file_ok(text) to authenticated;
drop policy if exists "lab files read" on storage.objects;
create policy "lab files read" on storage.objects for select to authenticated using (bucket_id = 'lab-reports' and public.lab_file_ok(name));
drop policy if exists "lab files add" on storage.objects;
create policy "lab files add" on storage.objects for insert to authenticated with check (bucket_id = 'lab-reports' and public.lab_file_ok(name));

create or replace function public.lab_save_test(p_item uuid, p_params jsonb, p_where text, p_lab text)
returns void language plpgsql security definer set search_path = public as $$
declare v_rid uuid;
begin
  select restaurant_id into v_rid from menu_items where id = p_item;
  if v_rid is null or not (can(v_rid, 'lab') or can(v_rid, 'settings')) then raise exception 'Not allowed'; end if;
  if jsonb_typeof(coalesce(p_params, '[]'::jsonb)) <> 'array' then raise exception 'Wrong parameters'; end if;
  insert into lab_tests (item_id, restaurant_id, params, where_done, lab_name)
  values (p_item, v_rid, coalesce(p_params, '[]'::jsonb), coalesce(nullif(p_where, ''), 'clinic'), coalesce(trim(p_lab), ''))
  on conflict (item_id) do update set params = excluded.params, where_done = excluded.where_done, lab_name = excluded.lab_name, updated_at = now();
end;
$$;

create or replace function public.clinic_order_tests(p_patient uuid, p_visit uuid, p_doctor uuid, p_items uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare pt clinic_patients%rowtype; it record; v_order uuid; v_lines jsonb := '[]'::jsonb; r jsonb; v_n integer := 0; v_id uuid; v_ids uuid[] := '{}';
begin
  select * into pt from clinic_patients where id = p_patient;
  if not found then raise exception 'Patient not found'; end if;
  if not (can(pt.restaurant_id, 'clinical') or can(pt.restaurant_id, 'billing') or can(pt.restaurant_id, 'lab')) then raise exception 'Not allowed'; end if;
  if p_visit is not null and not exists (select 1 from clinic_visits where id = p_visit and patient_id = p_patient) then raise exception 'Visit not found'; end if;
  if p_doctor is not null and not exists (select 1 from clinic_doctors where id = p_doctor and restaurant_id = pt.restaurant_id) then raise exception 'Doctor not found'; end if;
  if coalesce(array_length(p_items, 1), 0) = 0 then raise exception 'Pick at least one test'; end if;

  for it in select m.id, m.name, coalesce(t.where_done, 'clinic') w, coalesce(t.lab_name, '') lab
              from menu_items m left join lab_tests t on t.item_id = m.id
             where m.id = any(p_items) and m.restaurant_id = pt.restaurant_id loop
    insert into lab_orders (restaurant_id, patient_id, visit_id, doctor_id, item_id, name, where_done, lab_name, created_by)
    values (pt.restaurant_id, p_patient, p_visit, p_doctor, it.id, it.name, it.w, it.lab, auth.uid()) returning id into v_id;
    v_ids := v_ids || v_id;
    v_lines := v_lines || jsonb_build_object('menu_item_id', it.id, 'qty', 1, 'kind', 'test', 'doctor_id', p_doctor);
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'Test not found'; end if;

  select id into v_order from orders where patient_id = p_patient and status = 'open'
    and ((p_visit is not null and visit_id = p_visit) or created_at >= now() - interval '12 hours')
   order by (visit_id is not distinct from p_visit) desc, created_at desc limit 1;
  if v_order is not null then
    select v_lines || coalesce(jsonb_agg(jsonb_build_object('menu_item_id', i.menu_item_id, 'qty', i.qty, 'kind', i.clinic_kind, 'doctor_id', i.doctor_id)), '[]'::jsonb)
      into v_lines from order_items i where i.order_id = v_order;
  end if;
  r := clinic_save_bill(pt.restaurant_id, v_order, p_patient, p_visit, v_lines);
  update lab_orders set order_id = (r ->> 'order_id')::uuid where id = any(v_ids);
  return jsonb_build_object('ordered', v_n, 'order_id', r ->> 'order_id', 'bill_no', r ->> 'bill_no');
end;
$$;

create or replace function public.lab_update(p_id uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare o lab_orders%rowtype; v_status text := p_patch ->> 'status';
begin
  select * into o from lab_orders where id = p_id;
  if not found then raise exception 'Test not found'; end if;
  if v_status = 'seen' then
    if not can(o.restaurant_id, 'clinical') then raise exception 'Only a doctor can mark results seen'; end if;
  elsif not (can(o.restaurant_id, 'lab') or can(o.restaurant_id, 'clinical')) then
    raise exception 'You do not have permission to use the lab';
  end if;
  if v_status is not null and v_status not in ('ordered', 'sample', 'sent', 'result', 'seen', 'cancelled') then raise exception 'Wrong status'; end if;
  if p_patch ? 'file_path' and split_part(coalesce(p_patch ->> 'file_path', ''), '/', 1) <> o.restaurant_id::text then raise exception 'Wrong file'; end if;
  update lab_orders set
    status     = coalesce(v_status, status),
    where_done = coalesce(p_patch ->> 'where_done', where_done),
    lab_name   = coalesce(p_patch ->> 'lab_name', lab_name),
    results    = coalesce(p_patch -> 'results', results),
    note       = coalesce(p_patch ->> 'note', note),
    file_path  = case when p_patch ? 'file_path' then p_patch ->> 'file_path' else file_path end,
    sample_at  = case when v_status in ('sample', 'sent') and sample_at is null then now() else sample_at end,
    result_at  = case when v_status = 'result' then now() else result_at end,
    seen_at    = case when v_status = 'seen' then now() else seen_at end
  where id = p_id;
end;
$$;

do $$ declare f text; begin
  foreach f in array array['lab_save_test(uuid, jsonb, text, text)', 'clinic_order_tests(uuid, uuid, uuid, uuid[])', 'lab_update(uuid, jsonb)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
