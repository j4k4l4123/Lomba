import { movementSchema, type StockHistory } from '@/lib/domain/stock';
import { localQuery, localStockEnabled } from '@/lib/stock/local';
import { apiError, apiOk, apiSupabaseNotConfigured, getSupabaseClient } from '@/lib/supabase/server';

function stockError(error: unknown) {
  const code = (error as { code?: string })?.code;
  if (code === 'P0001') return apiError('Saldo atau harga batch berubah. Muat ulang data sebelum mencoba lagi.', 409);
  if (code === '22023') return apiError('Periksa jumlah dan tanggal kedaluwarsa batch.', 400);
  if (['PGRST202', 'PGRST205', '42P01', '42883'].includes(code ?? '')) {
    return apiError('Jalankan migrasi hingga 012_laporan_gudang.sql untuk mengaktifkan mutasi stok.', 503);
  }
  return apiError('Gagal memproses mutasi stok. Periksa koneksi database.', 500);
}

export async function GET() {
  try {
    if (localStockEnabled()) {
      return apiOk(await localQuery<StockHistory>(
        'select to_jsonb(m) as data from stock_movements m order by id desc limit 100',
      ));
    }
    const db = getSupabaseClient();
    if (!db) return apiSupabaseNotConfigured();
    const { data, error } = await db.from('stock_movements').select('*').order('id', { ascending: false }).limit(100);
    return error ? stockError(error) : apiOk(data);
  } catch (error) {
    return stockError(error);
  }
}

export async function POST(request: Request) {
  const result = movementSchema.safeParse(await request.json().catch(() => null));
  if (!result.success) return apiError('Periksa bahan, jumlah, batch, dan alasan koreksi atau pembuangan.', 400);
  const { ingredient_id, kind, changes, notes } = result.data;
  try {
    if (localStockEnabled()) {
      await localQuery('select apply_stock_movement($1,$2,$3,$4) as data',
        [ingredient_id, kind, JSON.stringify(changes), notes]);
    } else {
      const db = getSupabaseClient();
      if (!db) return apiSupabaseNotConfigured();
      const { error } = await db.rpc('apply_stock_movement', {
        p_ingredient: ingredient_id, p_kind: kind, p_changes: changes, p_notes: notes,
      });
      if (error) return stockError(error);
    }
    return apiOk({ changed: changes.length });
  } catch (error) {
    return stockError(error);
  }
}
