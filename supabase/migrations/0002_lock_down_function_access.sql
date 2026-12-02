-- Only signed-in staff may call the app functions; anonymous visitors may not.
-- (Applied to the live project on 2026-12-02.)
revoke execute on function public.is_staff(uuid, public.staff_role[]) from public, anon;
revoke execute on function public.create_restaurant(text, boolean) from public, anon;
revoke execute on function public.save_order(uuid, uuid, public.order_type, uuid, jsonb, text, jsonb, public.order_status, boolean) from public, anon;
revoke execute on function public.settle_order(uuid, jsonb, numeric) from public, anon;
revoke execute on function public.mark_bill_printed(uuid) from public, anon;
revoke execute on function public.cancel_order(uuid) from public, anon;
-- seed_sample_menu is only used inside create_restaurant.
revoke execute on function public.seed_sample_menu(uuid) from public, anon, authenticated;

grant execute on function public.is_staff(uuid, public.staff_role[]) to authenticated;
grant execute on function public.create_restaurant(text, boolean) to authenticated;
grant execute on function public.save_order(uuid, uuid, public.order_type, uuid, jsonb, text, jsonb, public.order_status, boolean) to authenticated;
grant execute on function public.settle_order(uuid, jsonb, numeric) to authenticated;
grant execute on function public.mark_bill_printed(uuid) to authenticated;
grant execute on function public.cancel_order(uuid) to authenticated;
