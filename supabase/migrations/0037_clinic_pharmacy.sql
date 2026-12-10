create table if not exists public.med_batches (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  item_id       uuid not null references public.menu_items(id) on delete cascade,
  batch_no      text not null check (length(trim(batch_no)) between 1 and 40),
  expiry        date not null,
  qty           numeric not null default 0 check (qty >= 0),
  cost          numeric,
  mrp           numeric,
  purchase_id   uuid references public.purchases(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists med_batches_item_idx on public.med_batches (item_id, expiry);
alter table public.med_batches enable row level security;
drop policy if exists "staff read batches" on public.med_batches;
create policy "staff read batches" on public.med_batches for select to authenticated using (is_staff(restaurant_id));

alter table public.clinic_visits add column if not exists dispensed_at timestamptz;

create table if not exists public.clinic_dispenses (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  visit_id      uuid references public.clinic_visits(id) on delete set null,
  patient_id    uuid references public.clinic_patients(id) on delete set null,
  order_id      uuid references public.orders(id) on delete set null,
  lines         jsonb not null default '[]'::jsonb,
  outside       text[] not null default '{}',
  created_by    uuid,
  created_at    timestamptz not null default now()
);
alter table public.clinic_dispenses enable row level security;
drop policy if exists "staff read dispenses" on public.clinic_dispenses;
create policy "staff read dispenses" on public.clinic_dispenses for select to authenticated using (is_staff(restaurant_id));

create or replace function public.add_purchase_batches(p_purchase uuid, p_batches jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare v_rid uuid; b jsonb; v_n integer := 0;
begin
  select restaurant_id into v_rid from purchases where id = p_purchase;
  if v_rid is null or not can(v_rid, 'stock') then raise exception 'Not allowed'; end if;
  for b in select * from jsonb_array_elements(coalesce(p_batches, '[]'::jsonb)) loop
    if not exists (select 1 from menu_items where id = (b ->> 'item_id')::uuid and restaurant_id = v_rid) then raise exception 'Item not found'; end if;
    if nullif(trim(b ->> 'batch_no'), '') is null or nullif(b ->> 'expiry', '') is null then continue; end if;
    insert into med_batches (restaurant_id, item_id, batch_no, expiry, qty, cost, mrp, purchase_id)
    values (v_rid, (b ->> 'item_id')::uuid, upper(trim(b ->> 'batch_no')), (b ->> 'expiry')::date,
            greatest(coalesce((b ->> 'qty')::numeric, 0), 0), nullif(b ->> 'cost', '')::numeric, nullif(b ->> 'mrp', '')::numeric, p_purchase);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

create or replace function public.clinic_dispense(p_visit uuid, p_lines jsonb, p_outside text[], p_separate boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v clinic_visits%rowtype; l jsonb; v_item uuid; v_qty numeric; v_left numeric; v_have numeric; bt record;
  v_used jsonb; v_out jsonb := '[]'::jsonb; v_order uuid; v_lines jsonb := '[]'::jsonb; r jsonb; v_name text;
  v_today date;
begin
  select * into v from clinic_visits where id = p_visit;
  if not found then raise exception 'Visit not found'; end if;
  if not (can(v.restaurant_id, 'pharmacy') or can(v.restaurant_id, 'stock')) then raise exception 'You do not have permission to give medicines'; end if;
  if v.dispensed_at is not null then raise exception 'Medicines for this visit were already given'; end if;
  select (now() at time zone coalesce(time_zone, 'Asia/Kolkata'))::date into v_today from restaurants where id = v.restaurant_id;

  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_item := (l ->> 'item_id')::uuid; v_qty := coalesce((l ->> 'qty')::numeric, 0);
    if v_qty <= 0 then continue; end if;
    select name into v_name from menu_items where id = v_item and restaurant_id = v.restaurant_id;
    if v_name is null then raise exception 'Medicine not found'; end if;
    v_used := '[]'::jsonb;
    if exists (select 1 from med_batches where item_id = v_item) then
      select coalesce(sum(qty), 0) into v_have from med_batches where item_id = v_item and expiry >= v_today;
      if v_have < v_qty then raise exception 'Only % of % in stock (not expired)', v_have, v_name; end if;
      v_left := v_qty;
      for bt in select id, batch_no, expiry, qty from med_batches where item_id = v_item and expiry >= v_today and qty > 0 order by expiry, created_at for update loop
        exit when v_left <= 0;
        update med_batches set qty = qty - least(bt.qty, v_left) where id = bt.id;
        v_used := v_used || jsonb_build_object('batch_id', bt.id, 'batch_no', bt.batch_no, 'expiry', bt.expiry, 'qty', least(bt.qty, v_left));
        v_left := v_left - least(bt.qty, v_left);
      end loop;
    end if;
    v_out := v_out || jsonb_build_object('item_id', v_item, 'name', v_name, 'qty', v_qty, 'batches', v_used);
    v_lines := v_lines || jsonb_build_object('menu_item_id', v_item, 'qty', v_qty, 'kind', 'medicine');
  end loop;

  if jsonb_array_length(v_lines) > 0 then
    if not p_separate then
      select id into v_order from orders where patient_id = v.patient_id and status = 'open'
        and (visit_id = v.id or created_at >= now() - interval '12 hours') order by (visit_id = v.id) desc, created_at desc limit 1;
      if v_order is not null then
        select v_lines || coalesce(jsonb_agg(jsonb_build_object('menu_item_id', i.menu_item_id, 'qty', i.qty, 'kind', i.clinic_kind, 'doctor_id', i.doctor_id)), '[]'::jsonb)
          into v_lines from order_items i where i.order_id = v_order;
      end if;
    end if;
    r := clinic_save_bill(v.restaurant_id, v_order, v.patient_id, v.id, v_lines);
    v_order := (r ->> 'order_id')::uuid;
  end if;

  insert into clinic_dispenses (restaurant_id, visit_id, patient_id, order_id, lines, outside, created_by)
  values (v.restaurant_id, v.id, v.patient_id, v_order, v_out, coalesce(p_outside, '{}'), auth.uid());
  update clinic_visits set dispensed_at = now() where id = v.id;
  return jsonb_build_object('order_id', v_order, 'bill_no', r ->> 'bill_no', 'lines', v_out);
end;
$$;

do $$ declare f text; begin
  foreach f in array array['add_purchase_batches(uuid, jsonb)', 'clinic_dispense(uuid, jsonb, text[], boolean)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
