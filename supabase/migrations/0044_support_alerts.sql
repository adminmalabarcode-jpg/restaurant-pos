-- Alerts to the support team when a business opens a request or replies:
-- WhatsApp (CallMeBot, to your own number) and email (Resend). Sent from the database with pg_net,
-- so an alert goes out even when nobody has the Control Center open.

create extension if not exists pg_net with schema extensions;

-- One row. No policies: only the functions below read or change it, and keys never leave the database.
create table if not exists public.support_alert_settings (
  id             integer primary key default 1 check (id = 1),
  whatsapp_on    boolean not null default false,
  whatsapp_phone text,
  whatsapp_key   text,
  email_on       boolean not null default false,
  email_to       text,
  email_from     text not null default 'Malabar Code Support <support@malabarcode.com>',
  resend_key     text,
  on_replies     boolean not null default true,
  updated_at     timestamptz not null default now()
);
insert into public.support_alert_settings (id) values (1) on conflict do nothing;
alter table public.support_alert_settings enable row level security;

create table if not exists public.support_alert_log (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  channel     text not null,
  ticket_id   bigint,
  request_id  bigint,
  note        text not null default ''
);
create index if not exists support_alert_log_at_idx on public.support_alert_log (at desc);
alter table public.support_alert_log enable row level security;

-- Sends one alert on every channel that is switched on. Never raises: an alert must not stop a request.
create or replace function public.support_send_alert(p_ticket bigint, p_subject text, p_text text)
returns integer language plpgsql security definer set search_path = public, extensions as $$
declare s support_alert_settings; v_req bigint; n integer := 0; v_phone text;
begin
  select * into s from support_alert_settings where id = 1;
  if not found then return 0; end if;

  if s.whatsapp_on and coalesce(s.whatsapp_phone, '') <> '' and coalesce(s.whatsapp_key, '') <> '' then
    begin
      v_phone := regexp_replace(s.whatsapp_phone, '[^0-9]', '', 'g');
      if length(v_phone) = 10 then v_phone := '91' || v_phone; end if;
      select net.http_get(
        url := 'https://api.callmebot.com/whatsapp.php',
        params := jsonb_build_object('phone', '+' || v_phone, 'text', left(p_text, 1500), 'apikey', s.whatsapp_key),
        timeout_milliseconds := 10000) into v_req;
      insert into support_alert_log (channel, ticket_id, request_id) values ('whatsapp', p_ticket, v_req);
      n := n + 1;
    exception when others then
      insert into support_alert_log (channel, ticket_id, note) values ('whatsapp', p_ticket, left(sqlerrm, 300));
    end;
  end if;

  if s.email_on and coalesce(s.email_to, '') <> '' and coalesce(s.resend_key, '') <> '' then
    begin
      select net.http_post(
        url := 'https://api.resend.com/emails',
        body := jsonb_build_object('from', s.email_from, 'to', string_to_array(replace(s.email_to, ' ', ''), ','),
                                   'subject', left(p_subject, 200), 'text', p_text),
        headers := jsonb_build_object('Authorization', 'Bearer ' || s.resend_key, 'Content-Type', 'application/json'),
        timeout_milliseconds := 10000) into v_req;
      insert into support_alert_log (channel, ticket_id, request_id) values ('email', p_ticket, v_req);
      n := n + 1;
    exception when others then
      insert into support_alert_log (channel, ticket_id, note) values ('email', p_ticket, left(sqlerrm, 300));
    end;
  end if;

  delete from support_alert_log where at < now() - interval '30 days';
  return n;
end;
$$;
revoke execute on function public.support_send_alert(bigint, text, text) from public, anon, authenticated;

-- New request, or the business wrote again.
create or replace function public.support_alert_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare t support_tickets; v_biz text; v_first boolean; v_head text; v_text text;
begin
  if new.internal or new.from_support then return new; end if;
  select * into t from support_tickets where id = new.ticket_id;
  if not found then return new; end if;
  v_first := not exists (select 1 from support_messages where ticket_id = new.ticket_id and id < new.id);
  if not v_first and not coalesce((select on_replies from support_alert_settings where id = 1), true) then return new; end if;
  select name into v_biz from restaurants where id = t.restaurant_id;

  v_head := case when v_first then 'New support request' else 'New reply' end
            || ' #' || t.id || case when t.priority = 'urgent' then ' (URGENT)' else '' end;
  v_text := v_head || E'\n' || coalesce(v_biz, '') || ': ' || t.subject
            || E'\n' || coalesce(nullif(new.author_name, ''), 'Someone') || ': '
            || coalesce(nullif(left(new.body, 400), ''), '(photo)')
            || case when cardinality(new.files) > 0 and new.body <> '' then ' [+' || cardinality(new.files) || ' photo]' else '' end
            || E'\n' || 'https://app.malabarcode.com/admin/support';
  perform support_send_alert(t.id, v_head || ' · ' || coalesce(v_biz, '') || ' · ' || t.subject, v_text);
  return new;
exception when others then
  return new;
end;
$$;
revoke execute on function public.support_alert_trigger() from public, anon, authenticated;

drop trigger if exists support_alert on public.support_messages;
create trigger support_alert after insert on public.support_messages
  for each row execute function public.support_alert_trigger();

-- ---------- Control Center (owner only) ----------
create or replace function public.admin_alert_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s support_alert_settings;
begin
  if coalesce(platform_role(), '') <> 'owner' then raise exception 'Only the owner can see alert settings'; end if;
  select * into s from support_alert_settings where id = 1;
  return jsonb_build_object(
    'whatsapp_on', s.whatsapp_on, 'whatsapp_phone', s.whatsapp_phone,
    'whatsapp_key_set', coalesce(s.whatsapp_key, '') <> '',
    'email_on', s.email_on, 'email_to', s.email_to, 'email_from', s.email_from,
    'resend_key_set', coalesce(s.resend_key, '') <> '',
    'resend_key_hint', case when coalesce(s.resend_key, '') <> '' then '…' || right(s.resend_key, 4) end,
    'on_replies', s.on_replies);
end;
$$;

-- A key left empty keeps the saved one.
create or replace function public.admin_save_alert_settings(
  p_whatsapp_on boolean, p_whatsapp_phone text, p_whatsapp_key text,
  p_email_on boolean, p_email_to text, p_email_from text, p_resend_key text, p_on_replies boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(platform_role(), '') <> 'owner' then raise exception 'Only the owner can change alert settings'; end if;
  if p_whatsapp_on and length(regexp_replace(coalesce(p_whatsapp_phone, ''), '[^0-9]', '', 'g')) < 10 then
    raise exception 'Enter the WhatsApp number that gets the alerts';
  end if;
  if p_email_on and coalesce(trim(p_email_to), '') !~ '^[^@\s,]+@[^@\s,]+\.[^@\s,]+(\s*,\s*[^@\s,]+@[^@\s,]+\.[^@\s,]+)*$' then
    raise exception 'Enter the email address that gets the alerts';
  end if;
  update support_alert_settings set
    whatsapp_on = coalesce(p_whatsapp_on, false),
    whatsapp_phone = nullif(trim(coalesce(p_whatsapp_phone, '')), ''),
    whatsapp_key = coalesce(nullif(trim(coalesce(p_whatsapp_key, '')), ''), whatsapp_key),
    email_on = coalesce(p_email_on, false),
    email_to = nullif(trim(coalesce(p_email_to, '')), ''),
    email_from = coalesce(nullif(trim(coalesce(p_email_from, '')), ''), email_from),
    resend_key = coalesce(nullif(trim(coalesce(p_resend_key, '')), ''), resend_key),
    on_replies = coalesce(p_on_replies, true),
    updated_at = now()
  where id = 1;
  if (select whatsapp_on and coalesce(whatsapp_key, '') = '' from support_alert_settings where id = 1) then
    raise exception 'Add the CallMeBot API key to turn on WhatsApp alerts';
  end if;
  if (select email_on and coalesce(resend_key, '') = '' from support_alert_settings where id = 1) then
    raise exception 'Add the Resend API key to turn on email alerts';
  end if;
end;
$$;

create or replace function public.admin_test_alert()
returns integer language plpgsql security definer set search_path = public as $$
begin
  if coalesce(platform_role(), '') <> 'owner' then raise exception 'Not allowed'; end if;
  return support_send_alert(null, 'Test alert from Malabar Code',
    'Test alert from Malabar Code support. If you can read this, alerts are working.' || E'\n' || 'https://app.malabarcode.com/admin/support');
end;
$$;

-- Last alerts and what the WhatsApp/email service answered.
create or replace function public.admin_alert_log()
returns table (at timestamptz, channel text, ticket_id bigint, status integer, reply text)
language plpgsql stable security definer set search_path = public, extensions as $$
#variable_conflict use_column
begin
  if coalesce(platform_role(), '') <> 'owner' then raise exception 'Not allowed'; end if;
  return query
    select l.at, l.channel, l.ticket_id, r.status_code,
           left(coalesce(nullif(l.note, ''), r.error_msg, regexp_replace(coalesce(r.content, ''), '<[^>]*>', ' ', 'g'), ''), 200)
      from support_alert_log l
      left join net._http_response r on r.id = l.request_id
     order by l.at desc limit 15;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'admin_alert_settings()',
    'admin_save_alert_settings(boolean, text, text, boolean, text, text, text, boolean)',
    'admin_test_alert()',
    'admin_alert_log()'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
