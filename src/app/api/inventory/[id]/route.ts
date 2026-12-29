import { z } from 'zod';
import { unitCost } from '@/lib/domain/stock';
import { localQuery, localStockEnabled } from '@/lib/stock/local';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const uuidSchema = z.string().uuid('ID batch tidak valid');

const priceSchema = z.strictObject({ unit_cost: unitCost, previous_cost: unitCost.nullable() });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const parsed = priceSchema.safeParse(await request.json().catch(() => null));
  if (!uuidSchema.safeParse(id).success || !parsed.success) {
    return apiError('Periksa batch dan harga beli. Gunakan maksimal dua angka desimal.', 400);
  }
  const { unit_cost, previous_cost } = parsed.data;
  const conflict = () => apiError('Batch atau harganya berubah. Muat ulang stok terlebih dahulu.', 409);
  try {
    if (localStockEnabled()) {
      const [batch] = await localQuery(`update inventory_batches set unit_cost=$2
        where id=$1 and unit_cost is not distinct from $3 returning to_jsonb(inventory_batches) as data`,
        [id, unit_cost, previous_cost]);
      return batch ? apiOk(batch) : conflict();
    }
    const db = getSupabaseClient();
    if (!db) return apiSupabaseNotConfigured();
    const query = db.from('inventory_batches').update({ unit_cost }).eq('id', id);
    const matched = previous_cost === null ? query.is('unit_cost', null) : query.eq('unit_cost', previous_cost);
    const { data, error } = await matched.select('*').maybeSingle();
    if (error) throw error;
    return data ? apiOk(data) : conflict();
  } catch {
    return apiError('Harga gagal disimpan. Periksa koneksi dan migrasi 012_laporan_gudang.sql.', 503);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = getSupabaseClient();

  const { id } = await context.params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return apiError('ID batch tidak valid', 400);
  }

  if (localStockEnabled()) {
    const [deletedId] = await localQuery('delete from inventory_batches where id=$1 returning id as data', [id]);
    return deletedId ? apiOk({ deletedId }) : apiError('Data tidak ditemukan.', 404);
  }
  if (!supabase) return apiSupabaseNotConfigured();
  const { error } = await supabase
    .from('inventory_batches')
    .delete()
    .eq('id', parsedId.data);

  if (error) {
    return apiError(error.message, 500);
  }

  return apiOk({ deletedId: parsedId.data });
}
