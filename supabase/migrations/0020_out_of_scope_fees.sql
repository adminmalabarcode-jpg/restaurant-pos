-- Out-of-scope lines (gift vouchers, deposits) take no service charge or municipality fee.
create or replace function public.bill_math(p_order uuid, p_discount numeric, p_apply boolean)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  o orders%rowtype; s restaurant_settings%rowtype; r restaurants%rowtype;
  v_sub numeric; v_base numeric; f numeric; v_sc numeric := 0; v_mf numeric := 0; v_tax numeric := 0;
  v_incl boolean; v_sp numeric; v_mp numeric; v_gross numeric; v_left numeric;
  l record; v_net numeric; v_lsc numeric; v_lmf numeric; v_ltax numeric; v_amt numeric;
  v_dtax numeric := 0; v_total numeric; v_net_sum numeric := 0; v_big uuid; v_legacy boolean;
  v_taxsum numeric; v_lsp numeric; v_lmp numeric;
begin
  select * into o from orders where id = p_order;
  select * into s from restaurant_settings where restaurant_id = o.restaurant_id;
  select * into r from restaurants where id = o.restaurant_id;
  v_incl := coalesce(s.prices_include_tax, false);
  v_sp := coalesce(s.service_charge_pct, 0) / 100;
  v_mp := coalesce(s.municipality_fee_pct, 0) / 100;
  select coalesce(sum(line_total), 0) into v_sub from order_items where order_id = p_order;
  v_base := greatest(v_sub - coalesce(p_discount, 0), 0);
  f := case when v_sub > 0 then v_base / v_sub else 0 end;
  v_legacy := not v_incl and v_sp = 0 and v_mp = 0;

  if v_legacy then
    -- Same as before: tax on the discounted lines, rounded once for the bill.
    select coalesce(sum(line_total * tax_rate), 0) into v_taxsum from order_items where order_id = p_order;
    v_tax := case when v_sub > 0 then round(v_taxsum / 100 * f, 2) else 0 end;
    if p_apply then
      update order_items set net_amount = round(line_total * f, 2), fee_amount = 0,
             tax_amount = round(round(line_total * f, 2) * tax_rate / 100, 2)
       where order_id = p_order;
      -- any rounding fils go on the biggest taxed line, so lines add up to the bill
      v_left := v_tax - (select coalesce(sum(tax_amount), 0) from order_items where order_id = p_order);
      if v_left <> 0 then
        update order_items set tax_amount = tax_amount + v_left
         where id = (select id from order_items where order_id = p_order and tax_rate > 0 order by line_total * tax_rate desc, id limit 1);
      end if;
    end if;
  else
    v_left := round(v_base, 2);
    select id into v_big from order_items where order_id = p_order order by line_total desc, id limit 1;
    for l in select id, line_total, tax_rate, tax_category from order_items where order_id = p_order order by line_total desc, id loop
      v_amt := round(l.line_total * f, 2);
      if l.id = v_big then
        -- the biggest line takes the rounding so lines add up to the discounted subtotal
        v_amt := round(v_base, 2) - (select coalesce(sum(round(x.line_total * f, 2)), 0) from order_items x where x.order_id = p_order and x.id <> v_big);
      end if;
      -- out-of-scope lines (gift vouchers, deposits) carry no fees and no VAT
      v_lsp := case when l.tax_category = 'out_of_scope' then 0 else v_sp end;
      v_lmp := case when l.tax_category = 'out_of_scope' then 0 else v_mp end;
      if v_incl then
        v_net := round(v_amt / ((1 + v_lsp + v_lmp) * (1 + l.tax_rate / 100)), 2);
        v_lsc := round(v_net * v_lsp, 2);
        v_lmf := round(v_net * v_lmp, 2);
        v_ltax := v_amt - v_net - v_lsc - v_lmf;
        if l.tax_rate = 0 then
          -- no VAT on this line: rounding fils stay in its value
          v_net := v_net + v_ltax;
          v_ltax := 0;
        end if;
      else
        v_net := v_amt;
        v_lsc := round(v_net * v_lsp, 2);
        v_lmf := round(v_net * v_lmp, 2);
        v_ltax := round((v_net + v_lsc + v_lmf) * l.tax_rate / 100, 2);
      end if;
      v_sc := v_sc + v_lsc; v_mf := v_mf + v_lmf; v_tax := v_tax + v_ltax; v_net_sum := v_net_sum + v_net;
      if p_apply then
        update order_items set net_amount = v_net, fee_amount = v_lsc + v_lmf, tax_amount = v_ltax where id = l.id;
      end if;
    end loop;
  end if;

  -- UAE: delivery is a standard-rated charge too.
  if r.country = 'AE' and r.vat_registered and o.delivery_fee > 0 then
    v_dtax := case when v_incl then round(o.delivery_fee * s.gst_rate / (100 + s.gst_rate), 2)
                   else round(o.delivery_fee * s.gst_rate / 100, 2) end;
  end if;

  if v_incl then
    v_total := round(v_base, 2) + o.delivery_fee;
  else
    v_total := round(v_base, 2) + v_sc + v_mf + v_tax + o.delivery_fee + v_dtax;
  end if;

  return jsonb_build_object('subtotal', round(v_sub, 2), 'discount', round(coalesce(p_discount, 0), 2),
    'service_charge', v_sc, 'municipality_fee', v_mf, 'tax', v_tax + v_dtax, 'delivery_tax', v_dtax,
    'delivery_fee', o.delivery_fee, 'total', round(v_total, 2), 'inclusive', v_incl);
end;
$$;
revoke execute on function public.bill_math(uuid, numeric, boolean) from public, anon, authenticated;
