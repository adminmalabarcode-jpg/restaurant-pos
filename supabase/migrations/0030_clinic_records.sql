-- Clinic records: doctors, patients, tokens (walk-ins and appointments) and visits (consultations).
-- Reads go through row-level security; token numbers and online booking go through functions.

create table if not exists public.clinic_doctors (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  user_id        uuid references auth.users(id) on delete set null,
  name           text not null check (length(trim(name)) between 1 and 80),
  specialty      text not null default '' check (length(specialty) <= 60),
  reg_no         text not null default '' check (length(reg_no) <= 40),
  room           text not null default '' check (length(room) <= 30),
  prefix         text not null default 'A' check (prefix ~ '^[A-Z]{1,2}$'),
  fee            numeric(10,2) not null default 0 check (fee >= 0),
  follow_up_days integer not null default 7 check (follow_up_days between 0 and 90),
  share_rule     text not null default 'salaried'
                 check (share_rule in ('salaried', 'consult_pct', 'procedure_pct', 'after_lab_pct', 'per_patient')),
  share_value    numeric(10,2) not null default 0 check (share_value >= 0),
  days           integer[] not null default '{1,2,3,4,5,6}' check (days <@ array[0,1,2,3,4,5,6]),
  -- [["09:00","13:00"],["16:00","20:00"]]
  sessions       jsonb not null default '[["09:00","13:00"],["16:00","20:00"]]'::jsonb check (jsonb_typeof(sessions) = 'array'),
  slot_minutes   integer not null default 15 check (slot_minutes in (10, 15, 20, 30)),
  max_walkins    integer not null default 15 check (max_walkins between 0 and 200),
  online         boolean not null default true,
  tone           text not null default '#CFE7E6' check (tone ~ '^#[0-9A-Fa-f]{6}$'),
  active         boolean not null default true,
  sort           integer not null default 0,
  created_at     timestamptz not null default now()
);
create unique index if not exists clinic_doctors_prefix on public.clinic_doctors (restaurant_id, prefix) where active;
create index if not exists clinic_doctors_user on public.clinic_doctors (user_id);

create table if not exists public.clinic_patients (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  code          text not null,
  name          text not null check (length(trim(name)) between 1 and 80),
  sex           text check (sex in ('F', 'M', 'O')),
  dob           date,
  age_years     integer check (age_years between 0 and 130),
  phone         text check (length(phone) <= 20),
  allergy       text not null default '' check (length(allergy) <= 200),
  alert         text not null default '' check (length(alert) <= 200),
  notes         text not null default '' check (length(notes) <= 2000),
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  unique (restaurant_id, code)
);
create index if not exists clinic_patients_phone on public.clinic_patients (restaurant_id, phone);
create index if not exists clinic_patients_name on public.clinic_patients (restaurant_id, lower(name));

create table if not exists public.clinic_tokens (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  doctor_id     uuid not null references public.clinic_doctors(id) on delete restrict,
  patient_id    uuid not null references public.clinic_patients(id) on delete cascade,
  day           date not null,
  seq           integer not null,
  token         text not null,
  slot          text check (slot ~ '^\d{2}:\d{2}$'),
  status        text not null default 'booked'
                check (status in ('booked', 'checked', 'waiting', 'in', 'done', 'noshow', 'cancelled')),
  source        text not null default 'desk' check (source in ('walkin', 'desk', 'phone', 'online')),
  reason        text not null default '' check (length(reason) <= 120),
  called_at     timestamptz,
  done_at       timestamptz,
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  unique (doctor_id, day, seq)
);
create index if not exists clinic_tokens_day on public.clinic_tokens (restaurant_id, day);
create index if not exists clinic_tokens_patient on public.clinic_tokens (patient_id);

create table if not exists public.clinic_visits (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  patient_id    uuid not null references public.clinic_patients(id) on delete cascade,
  doctor_id     uuid references public.clinic_doctors(id) on delete set null,
  token_id      uuid references public.clinic_tokens(id) on delete set null,
  complaint     text not null default '' check (length(complaint) <= 2000),
  diagnosis     text[] not null default '{}',
  vitals        jsonb not null default '{}'::jsonb,
  chart         jsonb not null default '{}'::jsonb,
  panel         jsonb not null default '{}'::jsonb,
  rx            jsonb not null default '[]'::jsonb check (jsonb_typeof(rx) = 'array'),
  notes         text not null default '' check (length(notes) <= 4000),
  next_visit    date,
  next_note     text not null default '' check (length(next_note) <= 200),
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid()
);
create index if not exists clinic_visits_patient on public.clinic_visits (patient_id, created_at desc);
create index if not exists clinic_visits_restaurant on public.clinic_visits (restaurant_id, created_at desc);

-- Patient numbers: P-0001, P-0002… per clinic.
create or replace function public.clinic_patient_code()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext('clinic_patient:' || new.restaurant_id::text));
  new.code := 'P-' || lpad((coalesce((
      select max(substring(code from 3)::integer) from clinic_patients
       where restaurant_id = new.restaurant_id and code ~ '^P-\d+$'), 0) + 1)::text, 4, '0');
  new.name := trim(new.name);
  new.phone := coalesce(norm_phone((select country from restaurants where id = new.restaurant_id), new.phone),
                        nullif(trim(coalesce(new.phone, '')), ''));
  return new;
end;
$$;
drop trigger if exists a_clinic_patient_code on public.clinic_patients;
create trigger a_clinic_patient_code before insert on public.clinic_patients
  for each row execute function public.clinic_patient_code();
revoke execute on function public.clinic_patient_code() from public, anon, authenticated;

alter table public.clinic_doctors  enable row level security;
alter table public.clinic_patients enable row level security;
alter table public.clinic_tokens   enable row level security;
alter table public.clinic_visits   enable row level security;

drop policy if exists "staff read doctors" on public.clinic_doctors;
create policy "staff read doctors" on public.clinic_doctors for select using (is_staff(restaurant_id));
drop policy if exists "managers write doctors" on public.clinic_doctors;
create policy "managers write doctors" on public.clinic_doctors for all
  using (can(restaurant_id, 'settings') and business_ok(restaurant_id))
  with check (can(restaurant_id, 'settings') and business_ok(restaurant_id));

drop policy if exists "staff read patients" on public.clinic_patients;
create policy "staff read patients" on public.clinic_patients for select using (is_staff(restaurant_id));
drop policy if exists "desk adds patients" on public.clinic_patients;
create policy "desk adds patients" on public.clinic_patients for insert
  with check ((can(restaurant_id, 'billing') or can(restaurant_id, 'customers') or can(restaurant_id, 'clinical'))
              and business_ok(restaurant_id));
drop policy if exists "desk edits patients" on public.clinic_patients;
create policy "desk edits patients" on public.clinic_patients for update
  using ((can(restaurant_id, 'billing') or can(restaurant_id, 'customers') or can(restaurant_id, 'clinical')) and business_ok(restaurant_id))
  with check ((can(restaurant_id, 'billing') or can(restaurant_id, 'customers') or can(restaurant_id, 'clinical')) and business_ok(restaurant_id));

drop policy if exists "staff read tokens" on public.clinic_tokens;
create policy "staff read tokens" on public.clinic_tokens for select using (is_staff(restaurant_id));
drop policy if exists "staff move tokens" on public.clinic_tokens;
create policy "staff move tokens" on public.clinic_tokens for update
  using ((can(restaurant_id, 'billing') or can(restaurant_id, 'clinical') or can(restaurant_id, 'prescribe')) and business_ok(restaurant_id))
  with check ((can(restaurant_id, 'billing') or can(restaurant_id, 'clinical') or can(restaurant_id, 'prescribe')) and business_ok(restaurant_id));
-- New tokens only through clinic_issue_token, so numbers never clash.

drop policy if exists "clinical read visits" on public.clinic_visits;
create policy "clinical read visits" on public.clinic_visits for select
  using (can(restaurant_id, 'clinical') or can(restaurant_id, 'prescribe'));
drop policy if exists "doctors write visits" on public.clinic_visits;
create policy "doctors write visits" on public.clinic_visits for insert
  with check (can(restaurant_id, 'prescribe') and business_ok(restaurant_id));
drop policy if exists "doctors edit visits" on public.clinic_visits;
create policy "doctors edit visits" on public.clinic_visits for update
  using (can(restaurant_id, 'prescribe') and business_ok(restaurant_id))
  with check (can(restaurant_id, 'prescribe') and business_ok(restaurant_id));

-- Today in the clinic's own time zone.
create or replace function public.clinic_today(p_restaurant uuid)
returns date
language sql stable security definer set search_path = public
as $$
  select (now() at time zone coalesce((select time_zone from restaurants where id = p_restaurant), 'Asia/Kolkata'))::date;
$$;
revoke execute on function public.clinic_today(uuid) from public, anon;
grant  execute on function public.clinic_today(uuid) to authenticated;

-- Inner worker: next number for a doctor on a day. Callers check rights first.
create or replace function public.clinic_new_token(p_doctor uuid, p_patient uuid, p_day date, p_slot text, p_source text, p_reason text)
returns public.clinic_tokens
language plpgsql security definer set search_path = public
as $$
declare d clinic_doctors; v_seq integer; t clinic_tokens;
begin
  select * into d from clinic_doctors where id = p_doctor and active for update;
  if d.id is null then raise exception 'Pick a doctor'; end if;
  if not exists (select 1 from clinic_patients where id = p_patient and restaurant_id = d.restaurant_id) then
    raise exception 'Pick a patient';
  end if;
  if p_slot is not null and exists (select 1 from clinic_tokens where doctor_id = p_doctor and day = p_day
                                       and slot = p_slot and status not in ('cancelled', 'noshow')) then
    raise exception 'That time is already booked for this doctor';
  end if;
  select coalesce(max(seq), 0) + 1 into v_seq from clinic_tokens where doctor_id = p_doctor and day = p_day;
  insert into clinic_tokens (restaurant_id, doctor_id, patient_id, day, seq, token, slot, status, source, reason)
  values (d.restaurant_id, p_doctor, p_patient, p_day, v_seq, d.prefix || '-' || lpad(v_seq::text, 2, '0'),
          p_slot, case when p_slot is null then 'waiting' else 'booked' end,
          coalesce(nullif(p_source, ''), 'desk'), left(coalesce(p_reason, ''), 120))
  returning * into t;
  return t;
end;
$$;
revoke execute on function public.clinic_new_token(uuid, uuid, date, text, text, text) from public, anon, authenticated;

-- Front desk: a walk-in token (no slot) or an appointment (with a slot).
create or replace function public.clinic_issue_token(p_doctor uuid, p_patient uuid, p_day date default null,
                                                     p_slot text default null, p_source text default 'desk', p_reason text default '')
returns public.clinic_tokens
language plpgsql security definer set search_path = public
as $$
declare v_rest uuid; v_day date;
begin
  select restaurant_id into v_rest from clinic_doctors where id = p_doctor;
  if v_rest is null or not (can(v_rest, 'billing') or can(v_rest, 'clinical')) then raise exception 'Not allowed'; end if;
  if not business_ok(v_rest) then raise exception 'This business is paused'; end if;
  if p_source not in ('walkin', 'desk', 'phone') then raise exception 'Unknown source'; end if;
  v_day := coalesce(p_day, clinic_today(v_rest));
  if v_day < clinic_today(v_rest) then raise exception 'Pick today or a later day'; end if;
  if p_slot is not null and p_slot !~ '^\d{2}:\d{2}$' then raise exception 'Pick a time'; end if;
  return clinic_new_token(p_doctor, p_patient, v_day, p_slot, p_source, p_reason);
end;
$$;
revoke execute on function public.clinic_issue_token(uuid, uuid, date, text, text, text) from public, anon;
grant  execute on function public.clinic_issue_token(uuid, uuid, date, text, text, text) to authenticated;

-- Doctor or desk: finish whoever is in the room and call the next one (checked-in first, then waiting).
create or replace function public.clinic_call_next(p_doctor uuid)
returns public.clinic_tokens
language plpgsql security definer set search_path = public
as $$
declare v_rest uuid; v_day date; t clinic_tokens;
begin
  select restaurant_id into v_rest from clinic_doctors where id = p_doctor;
  if v_rest is null or not (can(v_rest, 'billing') or can(v_rest, 'clinical') or can(v_rest, 'prescribe')) then
    raise exception 'Not allowed';
  end if;
  v_day := clinic_today(v_rest);
  perform 1 from clinic_doctors where id = p_doctor for update;
  update clinic_tokens set status = 'done', done_at = now()
   where doctor_id = p_doctor and day = v_day and status = 'in';
  select * into t from clinic_tokens
   where doctor_id = p_doctor and day = v_day and status in ('checked', 'waiting')
   order by case status when 'checked' then 0 else 1 end, coalesce(slot, '99:99'), seq
   limit 1;
  if t.id is null then return null; end if;
  update clinic_tokens set status = 'in', called_at = now() where id = t.id returning * into t;
  return t;
end;
$$;
revoke execute on function public.clinic_call_next(uuid) from public, anon;
grant  execute on function public.clinic_call_next(uuid) to authenticated;

-- ---------- Public booking page (/visit/<slug>) ----------

create or replace function public.clinic_booking_restaurant(p_slug text)
returns uuid
language sql stable security definer set search_path = public
as $$
  select r.id from restaurants r join restaurant_settings s on s.restaurant_id = r.id
   where r.id = booking_restaurant(p_slug)
     and r.business_type = 'clinic'
     and coalesce((s.clinic -> 'addons' ->> 'booking')::boolean, false);
$$;
revoke execute on function public.clinic_booking_restaurant(text) from public, anon, authenticated;

create or replace function public.clinic_booking_info(p_slug text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_id uuid;
begin
  v_id := clinic_booking_restaurant(p_slug);
  if v_id is null then return null; end if;
  return (
    select jsonb_build_object(
      'name', r.name, 'address', r.address, 'phone', r.phone, 'logo_url', r.logo_url,
      'brand_color', r.brand_color, 'today', clinic_today(r.id),
      'max_days', least(greatest(coalesce((s.booking ->> 'max_days')::integer, 14), 1), 60),
      'doctors', coalesce((
        select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'specialty', d.specialty, 'fee', d.fee,
                                            'tone', d.tone, 'days', d.days) order by d.sort, d.name)
          from clinic_doctors d where d.restaurant_id = r.id and d.active and d.online), '[]'::jsonb))
      from restaurants r join restaurant_settings s on s.restaurant_id = r.id where r.id = v_id);
end;
$$;
revoke execute on function public.clinic_booking_info(text) from public;
grant  execute on function public.clinic_booking_info(text) to anon, authenticated;

-- Free times for a doctor on a day.
create or replace function public.clinic_booking_slots(p_slug text, p_doctor uuid, p_day date)
returns text[]
language plpgsql stable security definer set search_path = public
as $$
declare v_id uuid; d clinic_doctors; v_tz text; v_now timestamp; s jsonb; v_from time; v_to time; v_t time; v_out text[] := '{}';
begin
  v_id := clinic_booking_restaurant(p_slug);
  if v_id is null then return v_out; end if;
  select * into d from clinic_doctors where id = p_doctor and restaurant_id = v_id and active and online;
  if d.id is null then return v_out; end if;
  if p_day < clinic_today(v_id) or p_day > clinic_today(v_id) + 60 then return v_out; end if;
  if not (extract(dow from p_day)::integer = any (d.days)) then return v_out; end if;
  select time_zone into v_tz from restaurants where id = v_id;
  v_now := now() at time zone coalesce(v_tz, 'Asia/Kolkata');
  for s in select value from jsonb_array_elements(d.sessions) loop
    begin
      v_from := (s ->> 0)::time; v_to := (s ->> 1)::time;
    exception when others then continue;
    end;
    v_t := v_from;
    while v_t + make_interval(mins => d.slot_minutes) <= v_to loop
      if (p_day + v_t) > v_now + interval '15 minutes'
         and not exists (select 1 from clinic_tokens k where k.doctor_id = d.id and k.day = p_day
                           and k.slot = to_char(v_t, 'HH24:MI') and k.status not in ('cancelled', 'noshow')) then
        v_out := v_out || to_char(v_t, 'HH24:MI');
      end if;
      exit when v_t + make_interval(mins => d.slot_minutes) <= v_t;  -- would pass midnight
      v_t := v_t + make_interval(mins => d.slot_minutes);
    end loop;
  end loop;
  return v_out;
end;
$$;
revoke execute on function public.clinic_booking_slots(text, uuid, date) from public;
grant  execute on function public.clinic_booking_slots(text, uuid, date) to anon, authenticated;

create or replace function public.clinic_book(p_slug text, p_doctor uuid, p_day date, p_slot text, p_name text, p_phone text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_id uuid; v_name text; v_phone text; v_patient uuid; t clinic_tokens;
begin
  v_id := clinic_booking_restaurant(p_slug);
  if v_id is null then raise exception 'Online booking is not open right now'; end if;
  v_name := nullif(trim(coalesce(p_name, '')), '');
  if v_name is null or length(v_name) > 60 then raise exception 'Please enter your name'; end if;
  v_phone := norm_phone((select country from restaurants where id = v_id), p_phone);
  if v_phone is null then raise exception 'Please enter a valid mobile number'; end if;
  if not (p_slot = any (clinic_booking_slots(p_slug, p_doctor, p_day))) then
    raise exception 'That time was just taken. Please pick another time.';
  end if;
  if (select count(*) from clinic_tokens k join clinic_patients p on p.id = k.patient_id
       where k.restaurant_id = v_id and p.phone = v_phone and k.source = 'online'
         and k.status = 'booked' and k.day >= clinic_today(v_id)) >= 2 then
    raise exception 'You already have bookings coming up. Please call us to book more.';
  end if;
  if (select count(*) from clinic_tokens where restaurant_id = v_id and source = 'online'
        and created_at > now() - interval '1 hour') >= 40 then
    raise exception 'Too many bookings right now. Please call us.';
  end if;

  select id into v_patient from clinic_patients where restaurant_id = v_id and phone = v_phone
   order by created_at limit 1;
  if v_patient is null then
    insert into clinic_patients (restaurant_id, code, name, phone, created_by)
    values (v_id, '', v_name, v_phone, null) returning id into v_patient;
  end if;
  t := clinic_new_token(p_doctor, v_patient, p_day, p_slot, 'online', 'Online booking');
  return jsonb_build_object('token', t.token, 'day', t.day, 'slot', t.slot,
                            'doctor', (select name from clinic_doctors where id = p_doctor));
end;
$$;
revoke execute on function public.clinic_book(text, uuid, date, text, text, text) from public;
grant  execute on function public.clinic_book(text, uuid, date, text, text, text) to anon, authenticated;
