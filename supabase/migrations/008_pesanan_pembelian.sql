-- Run after 003. Retain the old PO numbers and their reminder history.
begin;
alter table public.draft_purchase_orders
  add column if not exists submission_id uuid,
  add column if not exists supplier_id uuid,
  add column if not exists supplier_name text,
  add column if not exists supplier_phone text,
  add column if not exists items jsonb not null default '[]'::jsonb,
  add column if not exists requested_by text,
  add column if not exists reviewed_by text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text,
  add column if not exists revision_of uuid references public.draft_purchase_orders(id);

create unique index if not exists po_submission_supplier
  on public.draft_purchase_orders(submission_id,supplier_id);
create unique index if not exists po_one_revision
  on public.draft_purchase_orders(revision_of);
create sequence if not exists public.purchase_ref_number;

-- Only the backend may write orders. Existing dashboard reports still need read access.
drop policy if exists "Prototype allow all on draft_purchase_orders" on public.draft_purchase_orders;
drop policy if exists purchase_dashboard_read on public.draft_purchase_orders;
create policy purchase_dashboard_read on public.draft_purchase_orders for select using (true);
revoke all on public.draft_purchase_orders from public, anon, authenticated;
grant select on public.draft_purchase_orders to anon, authenticated, service_role;
grant update (reminder_stage) on public.draft_purchase_orders to service_role;

-- One transaction for all suppliers. Store the names, units and prices seen at submission.
create or replace function public.create_purchase_drafts(p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  rid uuid := (p_input->>'submission_id')::uuid;
  previous uuid := (p_input->>'revision_of')::uuid;
  lines jsonb := p_input->'items';
  target date := (p_input->>'target_date')::date;
  requester text := btrim(p_input->>'requested_by');
  vendor record;
  details jsonb;
  amount numeric;
  draft public.draft_purchase_orders;
  result jsonb := '[]';
begin
  if rid is null or coalesce(requester,'')='' or target is null
    or target < (now() at time zone 'Asia/Jakarta')::date
    or coalesce(jsonb_array_length(lines),0) not between 1 and 100
    or (select count(distinct (v->>'ingredient_id')::uuid) from jsonb_array_elements(lines) v) <> jsonb_array_length(lines)
  then raise exception 'Invalid draft' using errcode='22023'; end if;

  if previous is not null then
    perform 1 from public.draft_purchase_orders where id=previous and status='revised' for update;
    if not found or (select count(distinct v->>'supplier_id') from jsonb_array_elements(lines) v) <> 1
    then raise exception 'Invalid revision' using errcode='P0001'; end if;
  end if;

  for vendor in
    select (v->>'supplier_id')::uuid as id, count(*) as line_count
    from jsonb_array_elements(lines) v group by 1 order by 1
  loop
    select jsonb_agg(jsonb_build_object(
      'ingredient_id', i.id, 'name', i.name, 'unit', i.unit, 'quantity', l.quantity,
      'unit_price', c.unit_price, 'subtotal', round(c.unit_price*l.quantity,2)
    ) order by i.name), sum(round(c.unit_price*l.quantity,2))
    into details, amount
    from jsonb_to_recordset(lines) as l(supplier_id uuid,ingredient_id uuid,quantity numeric,unit_price numeric)
    join public.supplier_catalog c on c.supplier_id=l.supplier_id and c.ingredient_id=l.ingredient_id
    join public.ingredients i on i.id=c.ingredient_id
    where l.supplier_id=vendor.id and c.is_available and c.available_stock>=l.quantity
      and l.quantity>0 and l.quantity=round(l.quantity,3) and c.unit_price=l.unit_price;

    if coalesce(jsonb_array_length(details),0) <> vendor.line_count then
      raise exception 'Catalog changed' using errcode='P0001';
    end if;
    insert into public.draft_purchase_orders(
      po_reference,submission_id,supplier_id,supplier_name,supplier_phone,items,total_estimated_amount,
      target_date,requested_by,notes,revision_of,status)
    select 'PO-' || to_char(target,'YYYYMMDD') || '-' || nextval('public.purchase_ref_number'),
      rid,s.id,s.name,coalesce(s.phone,s.contact_phone),details,amount,target,requester,
      nullif(btrim(p_input->>'notes'),''),previous,'pending_approval'
    from public.suppliers s where s.id=vendor.id and s.is_active and s.api_status='online'
    returning * into draft;
    if not found then raise exception 'Supplier unavailable' using errcode='P0001'; end if;
    result := result || jsonb_build_array(to_jsonb(draft));
  end loop;
  return result;
end;
$$;

create or replace function public.review_purchase_draft(p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  decision text := p_input->>'status';
  reviewer text := nullif(btrim(p_input->>'reviewed_by'),'');
  reason text := nullif(btrim(p_input->>'review_note'),'');
  draft public.draft_purchase_orders;
begin
  if reviewer is null or coalesce(decision,'') not in ('approved','revised','rejected')
    or (decision <> 'approved' and reason is null)
  then raise exception 'Invalid review' using errcode='22023'; end if;

  select * into draft from public.draft_purchase_orders
    where id=(p_input->>'id')::uuid and status='pending_approval' for update;
  if not found then raise exception 'Already reviewed' using errcode='P0002'; end if;
  if decision='approved' and (
    draft.target_date < (now() at time zone 'Asia/Jakarta')::date or jsonb_array_length(draft.items)=0
    or exists (
      select 1 from jsonb_to_recordset(draft.items) l(ingredient_id uuid,quantity numeric,unit_price numeric)
      where not exists (
        select 1 from public.supplier_catalog c
        join public.suppliers s on s.id=c.supplier_id
        where c.supplier_id=draft.supplier_id and c.ingredient_id=l.ingredient_id
          and s.is_active and s.api_status='online' and c.is_available
          and c.available_stock>=l.quantity and c.unit_price=l.unit_price
      )
    )
  ) then raise exception 'Needs revision' using errcode='P0001'; end if;

  update public.draft_purchase_orders set status=decision,reviewed_by=reviewer,
    review_note=reason,reviewed_at=now() where id=draft.id returning * into draft;
  return to_jsonb(draft);
end;
$$;

revoke all on function public.create_purchase_drafts(jsonb), public.review_purchase_draft(jsonb)
  from public, anon, authenticated;
grant execute on function public.create_purchase_drafts(jsonb), public.review_purchase_draft(jsonb) to service_role;
commit;
