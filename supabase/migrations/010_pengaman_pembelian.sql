begin;
alter table public.draft_purchase_orders add column if not exists review_alerts jsonb not null default '[]';
create index if not exists open_po_vendor_date on public.draft_purchase_orders(supplier_id,target_date)
  where status in ('pending_approval','approved');

-- Recalculate at decision time, independently of the dashboard audit date.
create or replace function public.po_alerts_for(p_order public.draft_purchase_orders)
returns jsonb language sql stable set search_path='' as $$
  with lines as (
    select * from jsonb_to_recordset(p_order.items) as l(ingredient_id uuid,name text,unit_price numeric)
  ), baseline as (
    select l.name, l.unit_price, round(avg(h.unit_price),2) as average
    from lines l join public.ingredient_price_history h on h.ingredient_id=l.ingredient_id
    where (now() at time zone 'Asia/Jakarta')::date - h.recorded_at between 1 and 7
    group by l.ingredient_id,l.name,l.unit_price
  ), warnings as (
    select 'Harga ' || name || ' naik ' || round((unit_price-average)*100/nullif(average,0),2)
      || '% dari rata-rata 7 hari (Rp' || average || ').' as message
    from baseline where average>0 and unit_price>average*1.15
    union all
    select l.name || ' juga dipesan pada ' || other.po_reference || ' untuk pemasok dan tanggal yang sama.'
    from public.draft_purchase_orders other
    join lines l on other.items @> jsonb_build_array(jsonb_build_object('ingredient_id',l.ingredient_id))
    where other.id<>p_order.id and other.supplier_id=p_order.supplier_id
      and other.target_date=p_order.target_date and other.status in ('pending_approval','approved')
  )
  select coalesce(jsonb_agg(message order by message),'[]'::jsonb) from warnings;
$$;

create or replace function public.purchase_alerts()
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_object_agg(d.id,public.po_alerts_for(d)),'{}'::jsonb)
    from public.draft_purchase_orders d where d.status='pending_approval';
$$;

create or replace function public.review_purchase_guarded(p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  draft public.draft_purchase_orders;
  warnings jsonb;
begin
  select * into draft from public.draft_purchase_orders
    where id=(p_input->>'id')::uuid and status='pending_approval' for update;
  if not found then raise exception 'Already reviewed' using errcode='P0002'; end if;
  warnings := public.po_alerts_for(draft);
  if p_input->>'status'='approved' and jsonb_array_length(warnings)>0 and
    (p_input->'acknowledged_alerts' is distinct from warnings
      or nullif(btrim(p_input->>'review_note'),'') is null)
  then raise exception 'Review alerts first' using errcode='P0003'; end if;
  perform public.review_purchase_draft(p_input);
  update public.draft_purchase_orders set review_alerts=warnings where id=draft.id returning * into draft;
  return to_jsonb(draft);
end;
$$;
revoke all on function public.review_purchase_draft(jsonb) from public,anon,authenticated,service_role;
revoke all on function public.po_alerts_for(public.draft_purchase_orders),public.purchase_alerts(),
  public.review_purchase_guarded(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.purchase_alerts(),public.review_purchase_guarded(jsonb) to service_role;
commit;
