alter table public.orders add column if not exists patient_id uuid references public.clinic_patients(id) on delete set null;
alter table public.orders add column if not exists visit_id uuid references public.clinic_visits(id) on delete set null;
alter table public.order_items add column if not exists doctor_id uuid references public.clinic_doctors(id) on delete set null;
alter table public.order_items add column if not exists clinic_kind text check (clinic_kind in ('consult', 'service', 'medicine', 'test'));
create index if not exists orders_patient_idx on public.orders (patient_id, created_at desc) where patient_id is not null;

create or replace function public.clinic_followup_free(p_patient uuid, p_doctor uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from orders o join order_items i on i.order_id = o.id
      join clinic_doctors d on d.id = i.doctor_id
     where o.patient_id = p_patient and o.status = 'settled' and i.doctor_id = p_doctor
       and i.clinic_kind = 'consult' and i.unit_price > 0
       and o.settled_at >= now() - make_interval(days => greatest(d.follow_up_days, 0))
       and is_staff(o.restaurant_id));
$$;
revoke execute on function public.clinic_followup_free(uuid, uuid) from public, anon;
grant execute on function public.clinic_followup_free(uuid, uuid) to authenticated;

create or replace function public.clinic_save_bill(p_restaurant uuid, p_order_id uuid, p_patient uuid, p_visit uuid, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  pt clinic_patients%rowtype; r jsonb; v_oid uuid; l jsonb; v_items jsonb := '[]'::jsonb; v_free boolean := false;
  v_fee numeric; v_doc uuid;
begin
  if not can(p_restaurant, 'billing') then raise exception 'You do not have permission to make bills'; end if;
  select * into pt from clinic_patients where id = p_patient and restaurant_id = p_restaurant;
  if not found then raise exception 'Patient not found'; end if;
  if p_visit is not null and not exists (select 1 from clinic_visits where id = p_visit and patient_id = p_patient) then raise exception 'Visit not found'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one line'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    if (l ->> 'doctor_id') is not null and not exists (select 1 from clinic_doctors where id = (l ->> 'doctor_id')::uuid and restaurant_id = p_restaurant) then
      raise exception 'Doctor not found';
    end if;
    v_items := v_items || jsonb_build_object('menu_item_id', l ->> 'menu_item_id', 'qty', coalesce((l ->> 'qty')::numeric, 1), 'note', coalesce(l ->> 'note', ''), 'stylist_id', null);
  end loop;

  r := save_order(p_restaurant, p_order_id, 'takeaway', null,
         jsonb_build_object('name', pt.name, 'phone', coalesce(pt.phone, ''), 'address', ''),
         'Patient ' || pt.code, v_items, 'open', false);
  v_oid := (r ->> 'order_id')::uuid;
  update orders set patient_id = p_patient, visit_id = coalesce(p_visit, visit_id) where id = v_oid;

  for l in select * from jsonb_array_elements(p_lines) loop
    v_doc := nullif(l ->> 'doctor_id', '')::uuid;
    update order_items set doctor_id = v_doc, clinic_kind = nullif(l ->> 'kind', '')
     where order_id = v_oid and menu_item_id = (l ->> 'menu_item_id')::uuid;
    if l ->> 'kind' = 'consult' and v_doc is not null then
      select fee into v_fee from clinic_doctors where id = v_doc;
      if clinic_followup_free(p_patient, v_doc) then v_fee := 0; v_free := true; end if;
      update order_items set unit_price = v_fee,
             note = case when v_fee = 0 then 'Free follow-up' else note end
       where order_id = v_oid and menu_item_id = (l ->> 'menu_item_id')::uuid;
    end if;
  end loop;
  perform recalc_order(v_oid);
  return r || jsonb_build_object('free_followup', v_free);
end;
$$;
revoke execute on function public.clinic_save_bill(uuid, uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.clinic_save_bill(uuid, uuid, uuid, uuid, jsonb) to authenticated;
