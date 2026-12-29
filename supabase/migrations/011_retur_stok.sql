-- Jalankan setelah 010. Draf lama bisa sudah memotong stok, pertahankan tanda tersebut.
begin;
alter table public.supplier_return_items
  add column if not exists deduct_on_submit boolean not null default false;

drop policy if exists "Prototype allow all on supplier_returns" on public.supplier_returns;
drop policy if exists "Prototype allow all on supplier_return_items" on public.supplier_return_items;
drop policy if exists returns_read on public.supplier_returns;
drop policy if exists return_items_read on public.supplier_return_items;
create policy returns_read on public.supplier_returns for select using (true);
create policy return_items_read on public.supplier_return_items for select using (true);
revoke all on public.supplier_returns, public.supplier_return_items from public, anon, authenticated;
grant select on public.supplier_returns, public.supplier_return_items to anon, authenticated, service_role;

-- Skema lama memakai CASCADE untuk katalog dan SET NULL untuk harga.
-- Hentikan penghapusan pemasok sebelum hubungan tersebut hilang.
create or replace function public.check_supplier_references()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.supplier_catalog where supplier_id=old.id)
    or exists (select 1 from public.ingredient_price_history where supplier_id=old.id)
    or exists (select 1 from public.draft_purchase_orders where supplier_id=old.id)
  then raise exception 'Supplier in use' using errcode='23503'; end if;
  return old;
end;
$$;
drop trigger if exists check_supplier_references on public.suppliers;
create trigger check_supplier_references before delete on public.suppliers
  for each row execute function public.check_supplier_references();

create or replace function public.change_supplier_return(p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  doc public.supplier_returns;
  target text := p_input->>'status';
  batch public.inventory_batches;
  line record;
begin
  select * into doc from public.supplier_returns where id=(p_input->>'id')::uuid for update;
  if not found then raise exception 'Return not found' using errcode='P0002'; end if;

  if p_input->>'action' = 'delete' then
    if doc.status <> 'draft' or exists (
      select 1 from public.supplier_return_items where return_id=doc.id and deducted_from_batch
    ) then raise exception 'Cannot delete' using errcode='P0004'; end if;
    delete from public.supplier_returns where id=doc.id;
    return jsonb_build_object('deletedId', doc.id);
  end if;

  -- Cocokkan dengan getNextReturnStatuses di supplier-returns.ts.
  if p_input->>'expected_status' <> doc.status or (target is not null and not (
    (doc.status='draft' and target in ('diajukan','ditolak')) or
    (doc.status='diajukan' and target in ('disetujui','dikirim','ditolak','draft')) or
    (doc.status='disetujui' and target in ('dikirim','selesai','ditolak')) or
    (doc.status='dikirim' and target in ('selesai','ditolak')) or
    (doc.status='ditolak' and target='draft')
  )) then raise exception 'Invalid transition' using errcode='P0003'; end if;

  if target='diajukan' then
    perform set_config('freshflow.stock_action','out',true);
    perform set_config('freshflow.stock_notes','Retur ' || doc.return_number,true);
    -- Beberapa baris dapat merujuk batch yang sama. Satu mutasi per batch.
    -- FK disetel NULL saat batch habis, jadi jangan lewatkan rencana tanpa batch.
    for line in
      select inventory_batch_id, sum(quantity) as qty
      from public.supplier_return_items
      where return_id=doc.id and deduct_on_submit and not deducted_from_batch
      group by inventory_batch_id order by inventory_batch_id
    loop
      select * into batch from public.inventory_batches where id=line.inventory_batch_id for update;
      if not found or batch.quantity < line.qty or (
        p_input ? 'expected_balances' and batch.quantity is distinct from
          (p_input->'expected_balances'->>batch.id::text)::numeric
      ) or exists (
        select 1 from public.supplier_return_items r
        join public.ingredients i on i.id=batch.ingredient_id
        where r.return_id=doc.id and r.inventory_batch_id=batch.id and r.deduct_on_submit
          and (r.ingredient_id is distinct from i.id or r.unit<>i.unit or r.item_category<>'bahan')
      ) then raise exception 'Batch unavailable' using errcode='P0001'; end if;

      update public.supplier_return_items set deducted_from_batch=true
        where return_id=doc.id and inventory_batch_id=batch.id and deduct_on_submit;
      if batch.quantity=line.qty then
        delete from public.inventory_batches where id=batch.id;
      else
        update public.inventory_batches set quantity=quantity-line.qty where id=batch.id;
      end if;
    end loop;
    perform set_config('freshflow.stock_action','',true);
    perform set_config('freshflow.stock_notes','',true);
  end if;

  update public.supplier_returns set
    status=coalesce(target, status),
    resolution_type=coalesce(p_input->>'resolution_type', resolution_type),
    notes=case when p_input ? 'notes' then nullif(p_input->>'notes','') else notes end
    where id=doc.id returning * into doc;
  return to_jsonb(doc);
end;
$$;

create or replace function public.create_supplier_return(p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  lines jsonb := p_input->'items';
  day date := (p_input->>'return_date')::date;
  prefix text := 'RTR-' || to_char(day,'YYYYMMDD') || '-';
  seq text;
  doc public.supplier_returns;
begin
  if coalesce(jsonb_array_length(lines),0)=0 or day is null
    or coalesce(p_input->>'status','') not in ('draft','diajukan')
  then raise exception 'Invalid return' using errcode='22023'; end if;

  -- Pertahankan pola RTR-YYYYMMDD-NNN meski dua pengajuan masuk bersamaan.
  perform pg_advisory_xact_lock(11001, day - date '2000-01-01');
  select (coalesce(max(substring(return_number from '[0-9]+$')::bigint),0)+1)::text into seq
    from public.supplier_returns where return_number like prefix || '%';
  insert into public.supplier_returns(id, return_number, supplier_id, return_date, resolution_type, notes)
    values (coalesce((p_input->>'submission_id')::uuid, gen_random_uuid()),
      prefix || lpad(seq,greatest(3,length(seq)),'0'), (p_input->>'supplier_id')::uuid,
      day, p_input->>'resolution_type', nullif(p_input->>'notes',''))
    returning * into doc;

  -- Kunci menurut ID sebelum menyimpan referensi dan memeriksa satuan.
  perform 1 from public.inventory_batches where id in (
    select (v->>'inventory_batch_id')::uuid from jsonb_array_elements(lines) v
  ) order by id for update;
  if exists (
    select 1 from jsonb_to_recordset(lines) r(
      item_category text, ingredient_id uuid, inventory_batch_id uuid, unit text, deduct_from_batch boolean
    )
    left join public.inventory_batches b on b.id=r.inventory_batch_id
    left join public.ingredients i on i.id=b.ingredient_id
    where (r.deduct_from_batch and r.inventory_batch_id is null)
      or (r.inventory_batch_id is not null and (b.id is null or r.item_category<>'bahan'
        or r.ingredient_id is distinct from b.ingredient_id or r.unit<>i.unit))
  ) then raise exception 'Batch mismatch' using errcode='P0001'; end if;

  insert into public.supplier_return_items(return_id, item_category, ingredient_id, inventory_batch_id,
    item_name, unit, quantity, unit_price, reason, condition_notes, deduct_on_submit)
  select doc.id, item_category, ingredient_id, inventory_batch_id, item_name, unit, quantity,
    unit_price, reason, nullif(condition_notes,''), deduct_from_batch
  from jsonb_to_recordset(lines) r(item_category text, ingredient_id uuid, inventory_batch_id uuid,
    item_name text, unit text, quantity numeric, unit_price numeric, reason text,
    condition_notes text, deduct_from_batch boolean);

  if p_input->>'status'='diajukan' then
    perform public.change_supplier_return(p_input || jsonb_build_object('id',doc.id));
  end if;
  return jsonb_build_object(
    'document', (select to_jsonb(d) from public.supplier_returns d where d.id=doc.id),
    'items', (select jsonb_agg(r) from public.supplier_return_items r where r.return_id=doc.id),
    'supplier', (select to_jsonb(s) from public.suppliers s where s.id=doc.supplier_id)
  );
end;
$$;

revoke all on function public.create_supplier_return(jsonb), public.change_supplier_return(jsonb)
  from public, anon, authenticated;
grant execute on function public.create_supplier_return(jsonb), public.change_supplier_return(jsonb)
  to service_role;
commit;
