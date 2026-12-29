-- Jalankan sesudah 001. Riwayat tetap tersedia saat batch atau bahan dihapus.
begin;

create table if not exists public.stock_movements (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  ingredient_id uuid not null,
  ingredient_name text not null,
  unit text not null,
  batch_id uuid not null,
  storage_location text not null,
  expires_at date not null,
  kind text not null check (kind in ('opening','in','out','count','delete','change')),
  before_qty numeric(12,3) not null,
  after_qty numeric(12,3) not null,
  notes text
);
create index if not exists stock_movements_batch on public.stock_movements(batch_id, id desc);
alter table public.stock_movements enable row level security;
revoke all on public.stock_movements from public, anon, authenticated;
grant select on public.stock_movements to anon, authenticated, service_role;
drop policy if exists stock_history_read on public.stock_movements;
create policy stock_history_read on public.stock_movements for select using (true);

lock table public.inventory_batches in share row exclusive mode;

insert into public.stock_movements
  (ingredient_id, ingredient_name, unit, batch_id, storage_location, expires_at, kind, before_qty, after_qty)
select i.id, i.name, i.unit, b.id, b.storage_location, b.expires_at, 'opening', 0, b.quantity
from public.inventory_batches b join public.ingredients i on b.ingredient_id=i.id
where not exists (select 1 from public.stock_movements m where m.batch_id=b.id);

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
     kind, before_qty, after_qty, notes)
  values (b.ingredient_id, label, measure, b.id, b.storage_location, b.expires_at,
          action, coalesce(old.quantity,0), coalesce(new.quantity,0), memo);
  return null;
end;
$$;

drop trigger if exists record_stock on public.inventory_batches;
create trigger record_stock after insert or update of quantity or delete on public.inventory_batches
  for each row execute function public.record_stock_movement();

-- Kunci semua batch dalam urutan yang sama dan batalkan seluruh transaksi
-- bila satu saja saldo telah berubah sejak pratinjau.
create or replace function public.apply_stock_movement(
  p_ingredient uuid, p_kind text, p_changes jsonb, p_notes text
) returns void language plpgsql set search_path = '' as $$
declare
  c record;
  b public.inventory_batches;
begin
  if p_kind is null or p_kind not in ('out','count') or p_changes is null
    or jsonb_array_length(p_changes) < 1
    or (p_kind='count' and (jsonb_array_length(p_changes) <> 1 or coalesce(trim(p_notes),'')=''))
    or length(p_notes) > 250 then
    raise exception 'Mutasi tidak valid' using errcode='22023';
  end if;
  perform set_config('freshflow.stock_action', p_kind, true);
  perform set_config('freshflow.stock_notes', coalesce(trim(p_notes),''), true);
  for c in select * from jsonb_to_recordset(p_changes)
    as x(batch_id uuid, before_qty numeric, after_qty numeric) order by batch_id
  loop
    select * into b from public.inventory_batches
      where id=c.batch_id and ingredient_id=p_ingredient for update;
    if not found or b.quantity is distinct from c.before_qty then
      raise exception 'Stok berubah' using errcode='P0001';
    end if;
    if c.after_qty is null or c.after_qty < 0 or c.after_qty > 999999999.999
      or c.after_qty <> round(c.after_qty,3) or c.after_qty = b.quantity
      or (p_kind='out' and (c.after_qty > b.quantity or
        b.expires_at < (now() at time zone 'Asia/Jakarta')::date)) then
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

grant execute on function public.apply_stock_movement(uuid,text,jsonb,text) to anon, authenticated, service_role;
commit;
