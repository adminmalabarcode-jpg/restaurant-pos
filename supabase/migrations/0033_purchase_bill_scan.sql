alter table public.purchases add column if not exists bill_file text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('purchase-bills', 'purchase-bills', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.bill_file_ok(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from restaurants r where r.id::text = split_part(p_name, '/', 1) and can(r.id, 'stock'));
$$;
revoke execute on function public.bill_file_ok(text) from public, anon;
grant execute on function public.bill_file_ok(text) to authenticated;

drop policy if exists "bill files read" on storage.objects;
create policy "bill files read" on storage.objects for select to authenticated
  using (bucket_id = 'purchase-bills' and public.bill_file_ok(name));
drop policy if exists "bill files add" on storage.objects;
create policy "bill files add" on storage.objects for insert to authenticated
  with check (bucket_id = 'purchase-bills' and public.bill_file_ok(name));

create table if not exists public.bill_scans (
  id bigserial primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  user_id uuid,
  file_path text,
  at timestamptz not null default now()
);
create index if not exists bill_scans_rid_at on public.bill_scans (restaurant_id, at desc);
alter table public.bill_scans enable row level security;

create or replace function public.note_bill_scan(p_restaurant uuid, p_path text)
returns void language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  if not can(p_restaurant, 'stock') then raise exception 'You do not have permission to enter purchases'; end if;
  if split_part(coalesce(p_path, ''), '/', 1) <> p_restaurant::text then raise exception 'Wrong file'; end if;
  select count(*) into v_n from bill_scans where restaurant_id = p_restaurant and at > now() - interval '1 day';
  if v_n >= 60 then raise exception 'You have scanned 60 bills today. Enter the rest by hand or try tomorrow.'; end if;
  insert into bill_scans (restaurant_id, user_id, file_path) values (p_restaurant, auth.uid(), p_path);
end;
$$;
revoke execute on function public.note_bill_scan(uuid, text) from public, anon;
grant execute on function public.note_bill_scan(uuid, text) to authenticated;

create or replace function public.set_purchase_file(p_purchase uuid, p_path text)
returns void language plpgsql security definer set search_path = public as $$
declare v_rid uuid;
begin
  select restaurant_id into v_rid from purchases where id = p_purchase;
  if v_rid is null or not can(v_rid, 'stock') then raise exception 'Not allowed'; end if;
  if split_part(coalesce(p_path, ''), '/', 1) <> v_rid::text then raise exception 'Wrong file'; end if;
  update purchases set bill_file = p_path where id = p_purchase;
end;
$$;
revoke execute on function public.set_purchase_file(uuid, text) from public, anon;
grant execute on function public.set_purchase_file(uuid, text) to authenticated;
