-- SaaS billing: Malabar Code's own plans, invoices and payments from businesses.
-- Online payment goes through Razorpay (test mode until KYC); bank transfer or cash is recorded by the owner.
-- A paid invoice extends the business's valid_until; business_ok() already locks billing once it has passed.

-- ---------- Seller details on invoices ----------
alter table public.platform_settings
  add column if not exists billing_name        text not null default 'Malabar Code',
  add column if not exists billing_address     text,
  add column if not exists billing_gstin       text,
  add column if not exists billing_state_code  text not null default '32',
  add column if not exists billing_email       text,
  add column if not exists invoice_prefix      text not null default 'MC',
  add column if not exists invoice_seq         integer not null default 0,
  add column if not exists invoice_fy          text;

alter table public.restaurants
  add column if not exists plan_id    text,
  add column if not exists plan_cycle text check (plan_cycle in ('month', 'year'));

-- ---------- Plans ----------
create table if not exists public.saas_plans (
  id           text primary key check (id ~ '^[a-z0-9_]{2,40}$'),
  name         text not null,
  country      text not null default 'IN' check (country in ('IN', 'AE')),
  currency     text not null default 'INR' check (currency in ('INR', 'AED')),
  price_month  numeric(10,2) not null check (price_month >= 0),
  price_year   numeric(10,2) not null check (price_year >= 0),
  max_staff    integer check (max_staff is null or max_staff > 0),
  blurb        text not null default '',
  features     text[] not null default '{}',
  active       boolean not null default true,
  sort         integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
alter table public.saas_plans enable row level security;
drop policy if exists "signed in read plans" on public.saas_plans;
create policy "signed in read plans" on public.saas_plans for select to authenticated using (active or is_platform_admin());

insert into public.saas_plans (id, name, country, currency, price_month, price_year, max_staff, blurb, features, sort) values
  ('in_starter', 'Starter', 'IN', 'INR', 599, 5988, 3,  'One counter, owner and two staff', array['Billing and GST invoices','Reports','Up to 3 logins','Help and support'], 1),
  ('in_growth',  'Growth',  'IN', 'INR', 1199, 11988, 8, 'Busy outlet with a team', array['Everything in Starter','Up to 8 logins','Stock and customers','WhatsApp bills'], 2),
  ('in_pro',     'Pro',     'IN', 'INR', 2159, 21588, 25, 'Large outlet, all features', array['Everything in Growth','Up to 25 logins','All add-ons your type allows','Priority support'], 3),
  ('ae_starter', 'Starter', 'AE', 'AED', 119, 1188, 3,  'One counter, owner and two staff', array['Billing and VAT invoices','Reports','Up to 3 logins','Help and support'], 1),
  ('ae_growth',  'Growth',  'AE', 'AED', 215, 2148, 8,  'Busy outlet with a team', array['Everything in Starter','Up to 8 logins','Stock and customers','WhatsApp bills'], 2),
  ('ae_pro',     'Pro',     'AE', 'AED', 359, 3588, 25, 'Large outlet, all features', array['Everything in Growth','Up to 25 logins','All add-ons your type allows','Priority support'], 3)
on conflict (id) do nothing;

-- ---------- Invoices (one per payment; 'due' while a payment is open) ----------
create table if not exists public.saas_invoices (
  id             uuid primary key default gen_random_uuid(),
  invoice_no     text unique,
  restaurant_id  uuid not null references public.restaurants(id) on delete cascade,
  plan_id        text not null references public.saas_plans(id),
  plan_name      text not null,
  cycle          text not null check (cycle in ('month', 'year')),
  period_start   timestamptz,
  period_end     timestamptz,
  currency       text not null,
  amount         numeric(12,2) not null,
  tax_rate       numeric(5,2) not null default 0,
  cgst           numeric(12,2) not null default 0,
  sgst           numeric(12,2) not null default 0,
  igst           numeric(12,2) not null default 0,
  total          numeric(12,2) not null,
  status         text not null default 'due' check (status in ('due', 'paid', 'void')),
  method         text check (method in ('razorpay', 'bank', 'upi', 'cash', 'free')),
  reference      text,
  rzp_order_id   text unique,
  rzp_payment_id text,
  buyer          jsonb not null default '{}'::jsonb,
  seller         jsonb not null default '{}'::jsonb,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  paid_at        timestamptz
);
create index if not exists saas_invoices_rid_idx on public.saas_invoices (restaurant_id, created_at desc);
alter table public.saas_invoices enable row level security;
drop policy if exists "owner reads own invoices" on public.saas_invoices;
create policy "owner reads own invoices" on public.saas_invoices for select to authenticated
  using (is_staff(restaurant_id, array['owner', 'manager']::staff_role[]) or is_platform_admin());

create table if not exists public.payment_events (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  provider   text not null default 'razorpay',
  event      text not null,
  ref        text,
  result     text not null default '',
  payload    jsonb not null default '{}'::jsonb
);
create index if not exists payment_events_at_idx on public.payment_events (at desc);
alter table public.payment_events enable row level security;

-- The server proves itself with a token whose hash lives here (no policies: nobody reads it).
create table if not exists public.billing_secrets (
  id          integer primary key default 1 check (id = 1),
  token_hash  text not null
);
alter table public.billing_secrets enable row level security;

create or replace function public.billing_token_ok(p_token text)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select coalesce(length(p_token), 0) >= 32
     and exists (select 1 from billing_secrets where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex'));
$$;
revoke execute on function public.billing_token_ok(text) from public, anon, authenticated;

-- ---------- Price, tax and period ----------
create or replace function public.billing_quote(p_rid uuid, p_plan text, p_cycle text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p saas_plans; r restaurants; s platform_settings; v_amount numeric; v_rate numeric := 0; v_intra boolean;
        v_cgst numeric := 0; v_sgst numeric := 0; v_igst numeric := 0;
begin
  select * into p from saas_plans where id = p_plan and active;
  if not found then raise exception 'Pick a plan'; end if;
  if p_cycle not in ('month', 'year') then raise exception 'Pick monthly or yearly'; end if;
  select * into r from restaurants where id = p_rid;
  if not found then raise exception 'Business not found'; end if;
  if p.country <> coalesce(r.country, 'IN') then raise exception 'This plan is not for your country'; end if;
  select * into s from platform_settings where id = 1;

  v_amount := case when p_cycle = 'year' then p.price_year else p.price_month end;
  -- GST only when Malabar Code has a GSTIN and the business is in India. Exports (UAE) are zero-rated.
  if coalesce(s.billing_gstin, '') <> '' and coalesce(r.country, 'IN') = 'IN' then
    v_rate := 18;
    v_intra := coalesce(nullif(left(coalesce(r.gstin, ''), 2), ''), s.billing_state_code) = s.billing_state_code;
    if v_intra then
      v_cgst := round(v_amount * 0.09, 2); v_sgst := round(v_amount * 0.09, 2);
    else
      v_igst := round(v_amount * 0.18, 2);
    end if;
  end if;
  return jsonb_build_object(
    'plan_id', p.id, 'plan_name', p.name, 'cycle', p_cycle, 'currency', p.currency, 'amount', v_amount,
    'tax_rate', v_rate, 'cgst', v_cgst, 'sgst', v_sgst, 'igst', v_igst, 'total', v_amount + v_cgst + v_sgst + v_igst,
    'max_staff', p.max_staff,
    'buyer', jsonb_build_object('name', r.name, 'address', r.address, 'gstin', r.gstin, 'phone', r.phone, 'country', r.country),
    'seller', jsonb_build_object('name', s.billing_name, 'address', s.billing_address, 'gstin', s.billing_gstin,
                                 'state_code', s.billing_state_code, 'email', coalesce(s.billing_email, s.support_email), 'phone', s.support_phone));
end;
$$;
revoke execute on function public.billing_quote(uuid, text, text) from public, anon;
grant execute on function public.billing_quote(uuid, text, text) to authenticated;

-- Marks an invoice paid and moves the business's end date forward. Same payment twice = no change.
create or replace function public.billing_mark_paid(p_invoice uuid, p_method text, p_reference text, p_payment_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i saas_invoices; r restaurants; s platform_settings; v_fy text; v_seq int; v_start timestamptz; v_end timestamptz; v_max int;
begin
  select * into i from saas_invoices where id = p_invoice for update;
  if not found then raise exception 'Invoice not found'; end if;
  if i.status = 'paid' then return jsonb_build_object('result', 'already_paid', 'invoice_no', i.invoice_no); end if;
  if i.status = 'void' then raise exception 'This invoice was cancelled'; end if;

  select * into r from restaurants where id = i.restaurant_id for update;
  -- Paying early adds to the time left; paying late starts from today.
  v_start := greatest(now(), coalesce(r.valid_until, now()));
  v_end := v_start + case when i.cycle = 'year' then interval '1 year' else interval '1 month' end;

  -- Invoice number: <prefix>/<financial year>/<number>, restarting each April.
  v_fy := case when extract(month from now() at time zone 'Asia/Kolkata') >= 4
               then to_char(now() at time zone 'Asia/Kolkata', 'YYYY') || '-' || to_char((now() at time zone 'Asia/Kolkata') + interval '1 year', 'YY')
               else to_char((now() at time zone 'Asia/Kolkata') - interval '1 year', 'YYYY') || '-' || to_char(now() at time zone 'Asia/Kolkata', 'YY') end;
  update platform_settings
     set invoice_seq = case when invoice_fy = v_fy then invoice_seq + 1 else 1 end, invoice_fy = v_fy
   where id = 1
  returning * into s;
  v_seq := s.invoice_seq;

  update saas_invoices set
    status = 'paid', method = p_method, reference = nullif(trim(coalesce(p_reference, '')), ''),
    rzp_payment_id = coalesce(p_payment_id, rzp_payment_id), paid_at = now(),
    period_start = v_start, period_end = v_end,
    invoice_no = s.invoice_prefix || '/' || v_fy || '/' || lpad(v_seq::text, 4, '0')
  where id = p_invoice
  returning * into i;

  select max_staff into v_max from saas_plans where id = i.plan_id;
  update restaurants set
    valid_until = v_end,
    status = case when status = 'suspended' then status else 'active' end,
    plan_id = i.plan_id, plan_cycle = i.cycle,
    max_staff = coalesce(v_max, max_staff)
  where id = i.restaurant_id;
  return jsonb_build_object('result', 'paid', 'invoice_no', i.invoice_no, 'valid_until', v_end);
end;
$$;
revoke execute on function public.billing_mark_paid(uuid, text, text, text) from public, anon, authenticated;

-- ---------- Business: start an online payment ----------
-- Called as the signed-in owner by our server route. Returns the amount for the Razorpay order.
create or replace function public.billing_prepare(p_rid uuid, p_plan text, p_cycle text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q jsonb; v_id uuid;
begin
  if not is_staff(p_rid, array['owner', 'manager']::staff_role[]) then raise exception 'Only the owner or a manager can pay'; end if;
  q := billing_quote(p_rid, p_plan, p_cycle);
  if (q->>'total')::numeric <= 0 then raise exception 'This plan is free. Ask support to turn it on.'; end if;
  -- One open payment at a time.
  update saas_invoices set status = 'void' where restaurant_id = p_rid and status = 'due' and method is distinct from 'bank';
  insert into saas_invoices (restaurant_id, plan_id, plan_name, cycle, currency, amount, tax_rate, cgst, sgst, igst, total, buyer, seller, created_by)
  values (p_rid, q->>'plan_id', q->>'plan_name', p_cycle, q->>'currency', (q->>'amount')::numeric, (q->>'tax_rate')::numeric,
          (q->>'cgst')::numeric, (q->>'sgst')::numeric, (q->>'igst')::numeric, (q->>'total')::numeric, q->'buyer', q->'seller', auth.uid())
  returning id into v_id;
  return q || jsonb_build_object('invoice_id', v_id, 'subunits', round((q->>'total')::numeric * 100)::bigint);
end;
$$;
revoke execute on function public.billing_prepare(uuid, text, text) from public, anon;
grant execute on function public.billing_prepare(uuid, text, text) to authenticated;

-- ---------- Server only (token) ----------
create or replace function public.billing_attach_order(p_token text, p_invoice uuid, p_order text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not billing_token_ok(p_token) then raise exception 'Not allowed'; end if;
  update saas_invoices set rzp_order_id = p_order, method = 'razorpay' where id = p_invoice and status = 'due';
  if not found then raise exception 'Payment was cancelled. Try again.'; end if;
end;
$$;

-- Razorpay says an order is paid (from the checkout callback or the webhook). p_amount in paise/fils when known.
create or replace function public.billing_order_paid(p_token text, p_order text, p_payment text, p_amount bigint, p_source text, p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i saas_invoices; v jsonb;
begin
  if not billing_token_ok(p_token) then raise exception 'Not allowed'; end if;
  select * into i from saas_invoices where rzp_order_id = p_order;
  if not found then
    insert into payment_events (event, ref, result, payload) values (p_source, p_order, 'unknown order', coalesce(p_payload, '{}'::jsonb));
    return jsonb_build_object('result', 'unknown_order');
  end if;
  if p_amount is not null and p_amount <> round(i.total * 100) then
    insert into payment_events (event, ref, result, payload) values (p_source, p_order, 'amount mismatch', coalesce(p_payload, '{}'::jsonb));
    return jsonb_build_object('result', 'amount_mismatch');
  end if;
  if i.status = 'void' then
    -- Paid after starting another payment: still honour it.
    update saas_invoices set status = 'due' where id = i.id;
  end if;
  v := billing_mark_paid(i.id, 'razorpay', p_payment, p_payment);
  insert into payment_events (event, ref, result, payload) values (p_source, p_order, v->>'result', coalesce(p_payload, '{}'::jsonb));
  return v || jsonb_build_object('restaurant_id', i.restaurant_id);
end;
$$;

create or replace function public.billing_log_event(p_token text, p_event text, p_ref text, p_result text, p_payload jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not billing_token_ok(p_token) then return; end if;
  insert into payment_events (event, ref, result, payload) values (left(p_event, 80), left(p_ref, 80), left(p_result, 200), coalesce(p_payload, '{}'::jsonb));
  delete from payment_events where at < now() - interval '180 days';
end;
$$;

revoke execute on function public.billing_attach_order(text, uuid, text) from public;
revoke execute on function public.billing_order_paid(text, text, text, bigint, text, jsonb) from public;
revoke execute on function public.billing_log_event(text, text, text, text, jsonb) from public;
grant execute on function public.billing_attach_order(text, uuid, text) to anon, authenticated;
grant execute on function public.billing_order_paid(text, text, text, bigint, text, jsonb) to anon, authenticated;
grant execute on function public.billing_log_event(text, text, text, text, jsonb) to anon, authenticated;

-- ---------- Control Center ----------
create or replace function public.admin_billing_overview()
returns table (
  restaurant_id uuid, name text, business_type text, country text, status text, valid_until timestamptz,
  plan_id text, plan_name text, plan_cycle text, last_paid_at timestamptz, last_total numeric, currency text,
  paid_total numeric, open_due boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_platform_admin() then raise exception 'Not allowed'; end if;
  return query
    select r.id, r.name, r.business_type::text, coalesce(r.country, 'IN'), r.status, r.valid_until,
           r.plan_id, p.name, r.plan_cycle, lp.paid_at, lp.total, coalesce(lp.currency, p.currency),
           coalesce((select sum(total) from saas_invoices x where x.restaurant_id = r.id and x.status = 'paid'), 0),
           exists (select 1 from saas_invoices x where x.restaurant_id = r.id and x.status = 'due' and x.created_at > now() - interval '2 days')
      from restaurants r
      left join saas_plans p on p.id = r.plan_id
      left join lateral (select paid_at, total, currency from saas_invoices x
                          where x.restaurant_id = r.id and x.status = 'paid' order by paid_at desc limit 1) lp on true
     order by r.valid_until nulls last;
end;
$$;

create or replace function public.admin_billing_invoices(p_rid uuid default null, p_limit integer default 200)
returns table (id uuid, invoice_no text, restaurant_id uuid, business text, plan_name text, cycle text, currency text,
               total numeric, status text, method text, reference text, paid_at timestamptz, created_at timestamptz, period_end timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_platform_admin() then raise exception 'Not allowed'; end if;
  return query
    select i.id, i.invoice_no, i.restaurant_id, r.name, i.plan_name, i.cycle, i.currency, i.total, i.status, i.method,
           i.reference, i.paid_at, i.created_at, i.period_end
      from saas_invoices i join restaurants r on r.id = i.restaurant_id
     where (p_rid is null or i.restaurant_id = p_rid)
       and (i.status = 'paid' or i.created_at > now() - interval '30 days')
     order by coalesce(i.paid_at, i.created_at) desc
     limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end;
$$;

-- Owner records a bank transfer, UPI or cash payment, or gives a free period.
create or replace function public.admin_record_payment(p_rid uuid, p_plan text, p_cycle text, p_method text, p_reference text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q jsonb; v_id uuid; v jsonb;
begin
  if coalesce(platform_role(), '') <> 'owner' then raise exception 'Only the owner can record payments'; end if;
  if p_method not in ('bank', 'upi', 'cash', 'free') then raise exception 'Pick how they paid'; end if;
  q := billing_quote(p_rid, p_plan, p_cycle);
  insert into saas_invoices (restaurant_id, plan_id, plan_name, cycle, currency, amount, tax_rate, cgst, sgst, igst, total, buyer, seller, created_by, method)
  values (p_rid, q->>'plan_id', q->>'plan_name', p_cycle, q->>'currency',
          case when p_method = 'free' then 0 else (q->>'amount')::numeric end,
          case when p_method = 'free' then 0 else (q->>'tax_rate')::numeric end,
          case when p_method = 'free' then 0 else (q->>'cgst')::numeric end,
          case when p_method = 'free' then 0 else (q->>'sgst')::numeric end,
          case when p_method = 'free' then 0 else (q->>'igst')::numeric end,
          case when p_method = 'free' then 0 else (q->>'total')::numeric end,
          q->'buyer', q->'seller', auth.uid(), p_method)
  returning id into v_id;
  v := billing_mark_paid(v_id, p_method, p_reference, null);
  perform admin_log('billing.payment', p_rid, jsonb_build_object('plan', p_plan, 'cycle', p_cycle, 'method', p_method, 'invoice', v->>'invoice_no'));
  return v || jsonb_build_object('invoice_id', v_id);
end;
$$;

create or replace function public.admin_void_invoice(p_invoice uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(platform_role(), '') <> 'owner' then raise exception 'Only the owner can cancel invoices'; end if;
  update saas_invoices set status = 'void' where id = p_invoice and status = 'due';
  if not found then raise exception 'Only an unpaid invoice can be cancelled'; end if;
end;
$$;

create or replace function public.admin_save_plan(p_id text, p_name text, p_country text, p_price_month numeric, p_price_year numeric,
                                                  p_max_staff integer, p_blurb text, p_features text[], p_active boolean, p_sort integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(platform_role(), '') <> 'owner' then raise exception 'Only the owner can change plans'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Give the plan a name'; end if;
  insert into saas_plans (id, name, country, currency, price_month, price_year, max_staff, blurb, features, active, sort)
  values (lower(trim(p_id)), trim(p_name), p_country, case when p_country = 'AE' then 'AED' else 'INR' end, p_price_month, p_price_year,
          p_max_staff, coalesce(p_blurb, ''), coalesce(p_features, '{}'), coalesce(p_active, true), coalesce(p_sort, 0))
  on conflict (id) do update set
    name = excluded.name, price_month = excluded.price_month, price_year = excluded.price_year, max_staff = excluded.max_staff,
    blurb = excluded.blurb, features = excluded.features, active = excluded.active, sort = excluded.sort, updated_at = now();
  perform admin_log('billing.plan', null, jsonb_build_object('plan', p_id, 'month', p_price_month, 'year', p_price_year, 'active', p_active));
end;
$$;

create or replace function public.admin_payment_events(p_limit integer default 30)
returns table (at timestamptz, event text, ref text, result text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_platform_admin() then raise exception 'Not allowed'; end if;
  return query select e.at, e.event, e.ref, e.result from payment_events e order by e.at desc limit least(greatest(coalesce(p_limit, 30), 1), 200);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'admin_billing_overview()',
    'admin_billing_invoices(uuid, integer)',
    'admin_record_payment(uuid, text, text, text, text)',
    'admin_void_invoice(uuid)',
    'admin_save_plan(text, text, text, numeric, numeric, integer, text, text[], boolean, integer)',
    'admin_payment_events(integer)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
