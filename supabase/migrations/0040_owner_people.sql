create or replace function public.cc_people(p_rid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select admin_may('people')
      or (platform_role() = 'sales' and exists (select 1 from restaurants where id = p_rid and created_by = auth.uid()));
$$;
revoke execute on function public.cc_people(uuid) from public, anon, authenticated;

create or replace function public.admin_can_people(p_rid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select cc_people(p_rid) or is_staff(p_rid, array['owner']::staff_role[]);
$$;
revoke execute on function public.admin_can_people(uuid) from public, anon, authenticated;

do $do$
declare d text; v_line text := 'if not admin_can_people(p_rid) then raise exception ''Not allowed''; end if;';
begin
  d := pg_get_functiondef('public.admin_add_person(uuid, text, text, text, text, text, text[])'::regprocedure);
  if position('cc_people' in d) = 0 then
    d := replace(d, v_line, v_line || E'\n  if lower(coalesce(p_role_key, '''')) = ''owner'' and not cc_people(p_rid) then raise exception ''Only your software provider can add another owner''; end if;');
    execute d;
  end if;

  d := pg_get_functiondef('public.admin_reset_password(uuid, uuid, text)'::regprocedure);
  if position('cc_people' in d) = 0 then
    d := replace(d, v_line, v_line || E'\n  if not cc_people(p_rid) and exists (select 1 from staff_members where restaurant_id = p_rid and user_id = p_user and role = ''owner'') then raise exception ''Ask your software provider to reset an owner password''; end if;');
    execute d;
  end if;

  d := pg_get_functiondef('public.admin_update_person(uuid, uuid, jsonb)'::regprocedure);
  if position('cc_people' in d) = 0 then
    d := replace(d, v_line, v_line || E'\n  if not cc_people(p_rid) and exists (select 1 from staff_members where restaurant_id = p_rid and user_id = p_user and role = ''owner'') then raise exception ''An owner can only be changed from the Control Center''; end if;');
    execute d;
  end if;

  d := pg_get_functiondef('public.admin_remove_person(uuid, uuid, uuid)'::regprocedure);
  if position('cc_people' in d) = 0 then
    d := replace(d, v_line, v_line || E'\n  if not cc_people(p_rid) and p_user is not null and exists (select 1 from staff_members where restaurant_id = p_rid and user_id = p_user and role = ''owner'') then raise exception ''An owner can only be removed from the Control Center''; end if;');
    execute d;
  end if;

  d := pg_get_functiondef('public.admin_business_people(uuid)'::regprocedure);
  if position('admin_can_people' in d) = 0 then
    d := replace(d, 'if not admin_may(''view'') then raise exception ''Not allowed''; end if;', 'if not (admin_may(''view'') or admin_can_people(p_rid)) then raise exception ''Not allowed''; end if;');
    execute d;
  end if;

  foreach d in array array['admin_add_person(uuid, text, text, text, text, text, text[])', 'admin_reset_password(uuid, uuid, text)', 'admin_update_person(uuid, uuid, jsonb)', 'admin_remove_person(uuid, uuid, uuid)', 'admin_business_people(uuid)'] loop
    if position('cc_people' in pg_get_functiondef(('public.' || d)::regprocedure)) = 0 and d <> 'admin_business_people(uuid)' then
      raise exception 'Could not patch %', d;
    end if;
  end loop;
end;
$do$;
