-- Adding to a bill that is already open on a table.
--  * One open bill per table: a second new bill on a busy table is refused
--    (the app opens the existing bill instead, so items are added to it).
--  * If items change after the bill was printed, the printed mark is cleared,
--    so the table shows "seated" again and the new bill must be printed.
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.save_order(uuid, uuid, order_type, uuid, jsonb, text, jsonb, order_status, boolean)'::regprocedure);
  if position('v_old_sig' in d) = 0 then
    d := replace(d, E'  v_order   orders%rowtype;\n', E'  v_order   orders%rowtype;\n  v_old_sig text;\n  v_busy    bigint;\n');
    d := replace(d,
      E'    insert into orders (restaurant_id, bill_no, token_no, order_type, status, created_by)\n',
      E'    if p_order_type = ''dine_in'' and p_table_id is not null then\n'
      || E'      select bill_no into v_busy from orders\n'
      || E'       where restaurant_id = p_restaurant and table_id = p_table_id and order_type = ''dine_in'' and status in (''open'', ''held'')\n'
      || E'       limit 1;\n'
      || E'      if v_busy is not null then\n'
      || E'        raise exception ''Table % already has bill #%. Open it from Tables to add more items.'',\n'
      || E'          (select code from dining_tables where id = p_table_id), v_busy;\n'
      || E'      end if;\n'
      || E'    end if;\n'
      || E'    insert into orders (restaurant_id, bill_no, token_no, order_type, status, created_by)\n');
    d := replace(d, E'    delete from order_items where order_id = v_order.id;\n',
      E'    select string_agg(menu_item_id::text || '':'' || qty::text || '':'' || coalesce(note, ''''), '','' order by menu_item_id, qty, note)\n'
      || E'      into v_old_sig from order_items where order_id = v_order.id;\n'
      || E'    delete from order_items where order_id = v_order.id;\n');
    d := replace(d, E'  perform recalc_order(v_order.id);\n',
      E'  perform recalc_order(v_order.id);\n'
      || E'  if v_old_sig is distinct from (select string_agg(menu_item_id::text || '':'' || qty::text || '':'' || coalesce(note, ''''), '','' order by menu_item_id, qty, note)\n'
      || E'                                 from order_items where order_id = v_order.id) then\n'
      || E'    update orders set bill_printed_at = null where id = v_order.id and bill_printed_at is not null;\n'
      || E'  end if;\n');
    if position('already has bill' in d) = 0 or position('v_old_sig from order_items' in d) = 0
       or position('bill_printed_at = null' in d) = 0 then
      raise exception 'Could not patch save_order';
    end if;
    execute d;
  end if;
end
$do$;
