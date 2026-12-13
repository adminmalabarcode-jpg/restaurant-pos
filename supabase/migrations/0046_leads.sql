-- Leads: people who asked for a demo (website form, Instagram DM, WhatsApp, referral), followed up in Control Center.
-- Also: reserve the new app page names, and pin search_path on small helper functions (security advisor).

create table if not exists public.leads (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  name           text not null default '',
  business_name  text not null default '',
  phone          text not null default '',
  city           text not null default '',
  business_type  text not null default '' check (business_type in ('', 'restaurant', 'retail', 'salon', 'lodge', 'clinic', 'other')),
  source         text not null default 'other' check (source in ('website', 'instagram', 'whatsapp', 'referral', 'call', 'walk_in', 'other')),
  status         text not null default 'new' check (status in ('new', 'contacted', 'demo_booked', 'demo_done', 'trial', 'won', 'lost')),
  message        text not null default '',
  notes          text not null default '',
  next_follow_up date,
  demo_at        timestamptz,
  assigned_to    uuid references auth.users(id) on delete set null,
  restaurant_id  uuid references public.restaurants(id) on delete set null,
  lost_reason    text not null default '',
  ip_hash        text
);
create index if not exists leads_status_idx on public.leads (status, next_follow_up);
create index if not exists leads_created_idx on public.leads (created_at desc);
alter table public.leads enable row level security;
drop policy if exists "admins read leads" on public.leads;
create policy "admins read leads" on public.leads for select to authenticated using (is_platform_admin());

-- Website demo form (no sign-in). At most 5 a device an hour; the same phone within a day updates the earlier lead.
create or replace function public.lead_submit(p_name text, p_phone text, p_business text, p_type text, p_city text, p_message text, p_ip_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'); v_id uuid; v_type text;
begin
  if length(regexp_replace(v_phone, '[^0-9]', '', 'g')) < 8 then raise exception 'Enter a phone number we can call'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter your name'; end if;
  if (select count(*) from leads where ip_hash = p_ip_hash and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Thanks, we already have your request. We will call you soon.';
  end if;
  v_type := case when p_type in ('restaurant', 'retail', 'salon', 'lodge', 'clinic', 'other') then p_type else '' end;
  select id into v_id from leads where phone = v_phone and created_at > now() - interval '1 day' order by created_at desc limit 1;
  if v_id is not null then
    update leads set message = left(trim(message || E'\n' || coalesce(p_message, '')), 1000), updated_at = now() where id = v_id;
    return jsonb_build_object('ok', true);
  end if;
  insert into leads (name, phone, business_name, business_type, city, message, source, ip_hash)
  values (left(trim(p_name), 80), left(v_phone, 20), left(trim(coalesce(p_business, '')), 120), v_type,
          left(trim(coalesce(p_city, '')), 60), left(trim(coalesce(p_message, '')), 1000), 'website', p_ip_hash)
  returning id into v_id;
  perform support_send_alert(null, 'New demo request · ' || left(trim(p_name), 80),
    'New demo request from the website' || E'\n' || left(trim(p_name), 80) || ' · ' || left(v_phone, 20)
    || case when coalesce(trim(p_business), '') <> '' then E'\n' || left(trim(p_business), 120) else '' end
    || case when v_type <> '' then ' (' || v_type || ')' else '' end
    || case when coalesce(trim(p_city), '') <> '' then ', ' || left(trim(p_city), 60) else '' end
    || E'\n' || 'https://app.malabarcode.com/admin/leads');
  return jsonb_build_object('ok', true);
exception when others then
  if sqlerrm like 'Enter %' or sqlerrm like 'Thanks%' then raise; end if;
  raise exception 'Could not send. Please WhatsApp us instead.';
end;
$$;
revoke execute on function public.lead_submit(text, text, text, text, text, text, text) from public;
grant execute on function public.lead_submit(text, text, text, text, text, text, text) to anon, authenticated;

-- Owner and sales add or update leads.
create or replace function public.admin_save_lead(p_id uuid, p_lead jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if coalesce(platform_role(), '') not in ('owner', 'sales') then raise exception 'Only the owner or sales can change leads'; end if;
  if p_id is null and coalesce(trim(p_lead->>'name'), '') = '' and coalesce(trim(p_lead->>'business_name'), '') = '' then raise exception 'Enter a name or business'; end if;
  if p_id is null then
    insert into leads (name, business_name, phone, city, business_type, source, status, message, notes, next_follow_up, demo_at, assigned_to, lost_reason)
    values (trim(coalesce(p_lead->>'name', '')), trim(coalesce(p_lead->>'business_name', '')),
            regexp_replace(coalesce(p_lead->>'phone', ''), '[^0-9+]', '', 'g'), trim(coalesce(p_lead->>'city', '')),
            coalesce(nullif(p_lead->>'business_type', ''), ''), coalesce(nullif(p_lead->>'source', ''), 'other'),
            coalesce(nullif(p_lead->>'status', ''), 'new'), '', coalesce(p_lead->>'notes', ''),
            nullif(p_lead->>'next_follow_up', '')::date, nullif(p_lead->>'demo_at', '')::timestamptz,
            coalesce(nullif(p_lead->>'assigned_to', '')::uuid, auth.uid()), coalesce(p_lead->>'lost_reason', ''))
    returning id into v_id;
  else
    update leads set
      name = trim(coalesce(p_lead->>'name', name)), business_name = trim(coalesce(p_lead->>'business_name', business_name)),
      phone = coalesce(regexp_replace(p_lead->>'phone', '[^0-9+]', '', 'g'), phone), city = trim(coalesce(p_lead->>'city', city)),
      business_type = coalesce(p_lead->>'business_type', business_type), source = coalesce(nullif(p_lead->>'source', ''), source),
      status = coalesce(nullif(p_lead->>'status', ''), status), notes = coalesce(p_lead->>'notes', notes),
      next_follow_up = case when p_lead ? 'next_follow_up' then nullif(p_lead->>'next_follow_up', '')::date else next_follow_up end,
      demo_at = case when p_lead ? 'demo_at' then nullif(p_lead->>'demo_at', '')::timestamptz else demo_at end,
      assigned_to = case when p_lead ? 'assigned_to' then nullif(p_lead->>'assigned_to', '')::uuid else assigned_to end,
      restaurant_id = case when p_lead ? 'restaurant_id' then nullif(p_lead->>'restaurant_id', '')::uuid else restaurant_id end,
      lost_reason = coalesce(p_lead->>'lost_reason', lost_reason),
      updated_at = now()
    where id = p_id
    returning id into v_id;
    if v_id is null then raise exception 'Lead not found'; end if;
  end if;
  return v_id;
end;
$$;
revoke execute on function public.admin_save_lead(uuid, jsonb) from public, anon;
grant execute on function public.admin_save_lead(uuid, jsonb) to authenticated;

create or replace function public.admin_delete_lead(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(platform_role(), '') <> 'owner' then raise exception 'Only the owner can delete leads'; end if;
  delete from leads where id = p_id;
end;
$$;
revoke execute on function public.admin_delete_lead(uuid) from public, anon;
grant execute on function public.admin_delete_lead(uuid) to authenticated;

-- ---------- New app page names can't be a business's sign-in link ----------
create or replace function public.reserved_slug(p text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select p = any (array[
    'admin','api','book','consent','login','print','reset-password','visit','home','more','pos','tables','calendar',
    'held','kitchen','quotes','challans','returns','customers','khata','offers','reminders','stock','purchases',
    'menu','shift','reports','vat','commission','rooms','staff','settings','clinic','icons','favicon.ico',
    'manifest.webmanifest','_next','www','app','terms','privacy','refund','help','plan','leads'
  ]);
$$;

-- ---------- Security advisor: fixed search_path on helper functions ----------
alter function public.login_address(text) set search_path = public, pg_temp;
alter function public.login_phone(text) set search_path = public, pg_temp;
alter function public.period_key(timestamp without time zone, text) set search_path = public, pg_temp;
alter function public.shop_kind_preset(text) set search_path = public, pg_temp;
alter function public.sort_perms(text[]) set search_path = public, pg_temp;
alter function public.support_clean_files(uuid, text[]) set search_path = public, pg_temp;
