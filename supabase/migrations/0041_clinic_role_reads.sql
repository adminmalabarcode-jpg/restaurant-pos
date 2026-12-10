-- Clinic role reads: pharmacist gets the prescription list, front desk gets
-- the visit for billing (no clinical notes), lab results only for lab and doctors.
-- (Applied live on 2026-12-10; this file records it.)

CREATE OR REPLACE FUNCTION public.clinic_bill_visit(p_patient uuid, p_visit uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v clinic_visits%rowtype; v_rid uuid; v_clin boolean;
begin
  select restaurant_id into v_rid from clinic_patients where id = p_patient;
  if v_rid is null or not can(v_rid, 'billing') then raise exception 'Not allowed'; end if;
  v_clin := can(v_rid, 'clinical') or can(v_rid, 'prescribe');
  if p_visit is not null then
    select * into v from clinic_visits where id = p_visit and patient_id = p_patient;
  else
    select * into v from clinic_visits where patient_id = p_patient and created_at >= now() - interval '18 hours' order by created_at desc limit 1;
  end if;
  if v.id is null then return null; end if;
  return jsonb_build_object(
    'id', v.id, 'doctor_id', v.doctor_id, 'created_at', v.created_at,
    'rx', (select coalesce(jsonb_agg(jsonb_build_object('drug', e ->> 'drug', 'dose', coalesce(e ->> 'dose', ''), 'days', coalesce(e ->> 'days', ''), 'when', coalesce(e ->> 'when', ''))), '[]'::jsonb)
             from jsonb_array_elements(case when jsonb_typeof(v.rx) = 'array' then v.rx else '[]'::jsonb end) e),
    'complaint', case when v_clin then v.complaint else '' end,
    'diagnosis', case when v_clin then to_jsonb(v.diagnosis) else '[]'::jsonb end);
end;
$function$;

CREATE OR REPLACE FUNCTION public.clinic_rx_waiting(p_rid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (can(p_rid, 'pharmacy') or can(p_rid, 'stock')) then raise exception 'You do not have permission to use the pharmacy'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', v.id, 'created_at', v.created_at, 'rx', v.rx,
      'patient', jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code, 'allergy', coalesce(p.allergy, '')),
      'doctor', case when d.id is null then null else jsonb_build_object('name', d.name) end,
      'token', case when t.id is null then null else jsonb_build_object('token', t.token) end) order by v.created_at)
    from clinic_visits v
    join clinic_patients p on p.id = v.patient_id
    left join clinic_doctors d on d.id = v.doctor_id
    left join clinic_tokens t on t.id = v.token_id
    where v.restaurant_id = p_rid and v.dispensed_at is null and v.created_at >= now() - interval '24 hours'
      and jsonb_typeof(v.rx) = 'array'
      and exists (select 1 from jsonb_array_elements(v.rx) e where length(trim(coalesce(e ->> 'drug', ''))) > 0)), '[]'::jsonb);
end;
$function$;

grant execute on function public.clinic_bill_visit(uuid, uuid) to authenticated;
grant execute on function public.clinic_rx_waiting(uuid) to authenticated;

do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname = 'public' and tablename = 'lab_orders' and cmd = 'SELECT' loop
    execute format('drop policy %I on public.lab_orders', r.policyname);
  end loop;
end $$;

create policy "lab and clinical read lab orders" on public.lab_orders
  for select to authenticated
  using (can(restaurant_id, 'lab') or can(restaurant_id, 'clinical') or can(restaurant_id, 'prescribe'));
