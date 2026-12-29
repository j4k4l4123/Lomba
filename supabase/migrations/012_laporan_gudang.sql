-- Jalankan sesudah 011. NULL berarti harga belum diketahui, 0 berarti gratis.
begin;
alter table public.inventory_batches
  add column if not exists unit_cost numeric(14,2) check (unit_cost >= 0);
alter table public.stock_movements
  add column if not exists unit_cost numeric(14,2) check (unit_cost >= 0);
alter table public.stock_movements drop constraint if exists stock_movements_kind_check;
alter table public.stock_movements add constraint stock_movements_kind_check
  check (kind in ('opening','in','out','waste','count','delete','change'));
-- Tandai retur dari 011 hanya saat pemasangan pertama. Jangan menebak harga historis.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema='public'
      and table_name='stock_movements' and column_name='is_return') then
    alter table public.stock_movements add column is_return boolean not null default false;
    update public.stock_movements m set is_return=true
      from public.supplier_returns r
      where m.kind='out' and m.notes='Retur ' || r.return_number
        and exists (select 1 from public.supplier_return_items i where i.return_id=r.id
          and i.deducted_from_batch and (i.ingredient_id=m.ingredient_id or i.ingredient_id is null));
  end if;
end;
$$;
create index if not exists stock_usage_dates on public.stock_movements(created_at)
  where kind in ('out','waste') and not is_return;

-- Harga pada mutasi tetap tersedia meskipun batch sudah habis.
create or replace function public.record_stock_movement()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  b public.inventory_batches;
  label text;
  measure text;
  action text := nullif(current_setting('freshflow.stock_action', true), '');
  memo text := nullif(current_setting('freshflow.stock_notes', true), '');
begin
  if tg_op = 'UPDATE' and new.quantity = old.quantity then return null; end if;
  if tg_op = 'DELETE' then b := old; else b := new; end if;
  select name, unit into label, measure from public.ingredients where id=b.ingredient_id;
  if not found then
    -- ON DELETE CASCADE: nama bahan diambil dari mutasi sebelumnya.
    select ingredient_name, unit into label, measure from public.stock_movements
      where batch_id=b.id order by id desc limit 1;
  end if;
  if tg_op = 'INSERT' then
    action := 'in';
    memo := b.notes;
  elsif action is null then
    action := case when tg_op = 'DELETE' then 'delete' else 'change' end;
  end if;
  insert into public.stock_movements
    (ingredient_id, ingredient_name, unit, batch_id, storage_location, expires_at,
     kind, before_qty, after_qty, notes, unit_cost, is_return)
  values (b.ingredient_id, label, measure, b.id, b.storage_location, b.expires_at,
          case when action='used' then 'out' else action end,
          coalesce(old.quantity,0), coalesce(new.quantity,0), memo, b.unit_cost, action='out');
  return null;
end;
$$;

-- Kunci semua batch dalam urutan yang sama dan batalkan seluruh transaksi
-- bila satu saja saldo telah berubah sejak pratinjau.
create or replace function public.apply_stock_movement(
  p_ingredient uuid, p_kind text, p_changes jsonb, p_notes text
) returns void language plpgsql set search_path = '' as $$
declare
  c record;
  b public.inventory_batches;
begin
  if p_kind is null or p_kind not in ('out','count','waste') or p_changes is null
    or jsonb_array_length(p_changes) < 1
    or (p_kind in ('count','waste') and (jsonb_array_length(p_changes) <> 1 or coalesce(trim(p_notes),'')=''))
    or length(p_notes) > 250 then
    raise exception 'Mutasi tidak valid' using errcode='22023';
  end if;
  -- Layanan retur (011) memakai aksi internal 'out'. Tandai pemakaian
  -- secara eksplisit agar catatan bebas pengguna tidak menentukan jenis mutasi.
  perform set_config('freshflow.stock_action', case when p_kind='out' then 'used' else p_kind end, true);
  perform set_config('freshflow.stock_notes', coalesce(trim(p_notes),''), true);
  for c in
    select (v->>'batch_id')::uuid as batch_id, (v->>'before_qty')::numeric as before_qty,
      (v->>'after_qty')::numeric as after_qty, v ? 'unit_cost' as check_price,
      (v->>'unit_cost')::numeric as unit_cost
    from jsonb_array_elements(p_changes) v order by batch_id
  loop
    select * into b from public.inventory_batches
      where id=c.batch_id and ingredient_id=p_ingredient for update;
    if not found or b.quantity is distinct from c.before_qty
      or (c.check_price and b.unit_cost is distinct from c.unit_cost) then
      raise exception 'Stok berubah' using errcode='P0001';
    end if;
    if c.after_qty is null or c.after_qty < 0 or c.after_qty > 999999999.999
      or c.after_qty <> round(c.after_qty,3) or c.after_qty = b.quantity
      or (p_kind in ('out','waste') and c.after_qty > b.quantity)
      or (p_kind='out' and b.expires_at < (now() at time zone 'Asia/Jakarta')::date) then
      raise exception 'Jumlah atau tanggal batch tidak valid' using errcode='22023';
    end if;
    if c.after_qty=0 then
      delete from public.inventory_batches where id=b.id;
    else
      update public.inventory_batches set quantity=c.after_qty where id=b.id;
    end if;
  end loop;
  perform set_config('freshflow.stock_action', '', true);
  perform set_config('freshflow.stock_notes', '', true);
end;
$$;

-- Agregasi satu snapshot, tanpa batas 100 entri riwayat atau paginasi PostgREST.
-- Tanggal laporan hanya memfilter pemakaian dan bahan terbuang. Stok selalu saldo kini.
create or replace function public.warehouse_report(p_start date, p_end date)
returns jsonb language sql stable set search_path='' as $$
  with facts as (
    select i.id as ingredient_id, i.name, i.unit, b.storage_location as location,
      case when b.expires_at < (now() at time zone 'Asia/Jakarta')::date
        then 'expired' else 'usable' end as category,
      b.quantity, b.unit_cost
    from public.inventory_batches b join public.ingredients i on i.id=b.ingredient_id
    where b.quantity > 0
    union all
    select m.ingredient_id, m.ingredient_name, m.unit, m.storage_location,
      case when m.kind='waste' then 'waste' else 'used' end,
      m.before_qty-m.after_qty, m.unit_cost
    from public.stock_movements m
    where m.kind in ('out','waste') and not m.is_return and m.before_qty>m.after_qty
      and m.created_at >= (p_start::timestamp at time zone 'Asia/Jakarta')
      and m.created_at < ((p_end+1)::timestamp at time zone 'Asia/Jakarta')
  ), totals as (
    select ingredient_id, name, unit, location, category, sum(quantity) as quantity,
      coalesce(sum(quantity*unit_cost),0) as amount,
      count(*) filter (where unit_cost is null) as unpriced, count(*) as entries
    from facts group by ingredient_id, name, unit, location, category
  )
  select coalesce(jsonb_agg(t order by name, location, category), '[]'::jsonb) from totals t;
$$;
revoke all on function public.warehouse_report(date,date) from public;
grant execute on function public.warehouse_report(date,date) to anon, authenticated, service_role;
commit;
