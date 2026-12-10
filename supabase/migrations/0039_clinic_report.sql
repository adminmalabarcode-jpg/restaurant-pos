create or replace function public.clinic_report(p_rid uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text; v_a timestamptz; v_b timestamptz; r jsonb;
begin
  if not can(p_rid, 'reports') then raise exception 'You do not have permission to see reports'; end if;
  select coalesce(time_zone, 'Asia/Kolkata') into v_tz from restaurants where id = p_rid;
  v_a := (p_from::timestamp at time zone v_tz);
  v_b := ((p_to + 1)::timestamp at time zone v_tz);

  with paid as (
    select o.* from orders o where o.restaurant_id = p_rid and o.patient_id is not null and o.status = 'settled'
       and o.settled_at >= v_a and o.settled_at < v_b
  ), lines as (
    select i.* from order_items i join paid o on o.id = i.order_id
  ), docs as (
    select d.id, d.name, d.specialty, d.share_rule, d.share_value,
      (select count(*) from clinic_tokens t where t.doctor_id = d.id and t.status = 'done' and t.day between p_from and p_to) as patients,
      (select count(*) from lines l where l.doctor_id = d.id and l.clinic_kind = 'consult' and l.unit_price = 0) as free_followups,
      (select coalesce(sum(l.line_total), 0) from lines l where l.doctor_id = d.id and l.clinic_kind = 'consult') as consult,
      (select coalesce(sum(l.line_total), 0) from lines l where l.doctor_id = d.id and coalesce(l.clinic_kind, 'service') = 'service') as procedures,
      (select coalesce(sum(l.line_total), 0) from lines l where l.doctor_id = d.id and l.clinic_kind = 'test') as tests
    from clinic_doctors d where d.restaurant_id = p_rid and (d.active or exists (select 1 from lines l where l.doctor_id = d.id))
  )
  select jsonb_build_object(
    'patients_seen', (select count(*) from clinic_tokens t where t.restaurant_id = p_rid and t.status = 'done' and t.day between p_from and p_to),
    'new_patients', (select count(*) from clinic_patients p where p.restaurant_id = p_rid and p.created_at >= v_a and p.created_at < v_b),
    'collected', (select coalesce(sum(total), 0) from paid),
    'bills', (select count(*) from paid),
    'unpaid', (select coalesce(sum(total), 0) from orders o where o.restaurant_id = p_rid and o.patient_id is not null and o.status = 'open'),
    'unpaid_bills', (select count(*) from orders o where o.restaurant_id = p_rid and o.patient_id is not null and o.status = 'open'),
    'exempt', (select coalesce(sum(line_total), 0) from lines where coalesce(tax_rate, 0) = 0),
    'taxable', (select coalesce(sum(line_total), 0) from lines where coalesce(tax_rate, 0) > 0),
    'tax', (select coalesce(sum(tax), 0) from paid),
    'discount', (select coalesce(sum(discount), 0) from paid),
    'methods', (select coalesce(jsonb_object_agg(method, amt), '{}'::jsonb) from (
                  select p.method::text as method, sum(p.amount) as amt from payments p join paid o on o.id = p.order_id group by 1) m),
    'doctors', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', id, 'name', name, 'specialty', specialty, 'share_rule', share_rule, 'share_value', share_value,
                  'patients', patients, 'free_followups', free_followups, 'consult', consult, 'procedures', procedures, 'tests', tests,
                  'total', consult + procedures + tests,
                  'share', round(case share_rule
                     when 'consult_pct' then consult * share_value / 100
                     when 'procedure_pct' then procedures * share_value / 100
                     when 'after_lab_pct' then (consult + procedures) * share_value / 100
                     when 'per_patient' then patients * share_value
                     else 0 end, 2)) order by name), '[]'::jsonb) from docs),
    'dispensed', (select count(*) from clinic_dispenses x where x.restaurant_id = p_rid and x.created_at >= v_a and x.created_at < v_b),
    'bought_outside', (select coalesce(sum(coalesce(array_length(x.outside, 1), 0)), 0) from clinic_dispenses x where x.restaurant_id = p_rid and x.created_at >= v_a and x.created_at < v_b),
    'top_medicines', (select coalesce(jsonb_agg(m order by m.qty desc), '[]'::jsonb) from (
                  select name, sum(qty) as qty, sum(line_total) as amount from lines where clinic_kind = 'medicine' group by name order by sum(qty) desc limit 5) m),
    'lab_ordered', (select count(*) from lab_orders x where x.restaurant_id = p_rid and x.ordered_at >= v_a and x.ordered_at < v_b and x.status <> 'cancelled'),
    'lab_results', (select count(*) from lab_orders x where x.restaurant_id = p_rid and x.result_at >= v_a and x.result_at < v_b),
    'lab_waiting', (select count(*) from lab_orders x where x.restaurant_id = p_rid and x.status in ('ordered', 'sample', 'sent')),
    'lab_outside', (select count(*) from lab_orders x where x.restaurant_id = p_rid and x.where_done = 'outside' and x.ordered_at >= v_a and x.ordered_at < v_b and x.status <> 'cancelled')
  ) into r;
  r := r || jsonb_build_object('share_total', (select coalesce(sum((d ->> 'share')::numeric), 0) from jsonb_array_elements(r -> 'doctors') d));
  return r;
end;
$$;
revoke execute on function public.clinic_report(uuid, date, date) from public, anon;
grant execute on function public.clinic_report(uuid, date, date) to authenticated;
