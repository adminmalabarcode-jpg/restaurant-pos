-- Prints SQL that recreates what lives outside the public schema: storage policies and realtime tables.
select format('drop policy if exists %I on storage.objects; create policy %I on storage.objects as %s for %s to %s%s%s;',
              policyname, policyname, permissive, cmd, array_to_string(roles, ', '),
              case when qual is not null then ' using (' || qual || ')' else '' end,
              case when with_check is not null then ' with check (' || with_check || ')' else '' end)
  from pg_policies where schemaname = 'storage' and tablename = 'objects';
select format('do $x$ begin alter publication supabase_realtime add table %I.%I; exception when others then null; end $x$;', schemaname, tablename)
  from pg_publication_tables where pubname = 'supabase_realtime';
