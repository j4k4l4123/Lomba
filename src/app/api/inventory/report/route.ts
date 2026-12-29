import { z } from 'zod';
import { todayWib } from '@/lib/domain/stock';
import { localQuery, localStockEnabled } from '@/lib/stock/local';
import { apiError, apiOk, apiSupabaseNotConfigured, getSupabaseClient } from '@/lib/supabase/server';
import type { WarehouseRow } from '@/lib/domain/warehouse-report';

const range = z.object({ start: z.iso.date(), end: z.iso.date() })
  .refine(({ start, end }) => start >= '0001-01-01' && start <= end && end <= todayWib());

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const dates = range.safeParse({ start: params.get('start'), end: params.get('end') });
  if (!dates.success) return apiError('Periksa rentang tanggal laporan hingga hari ini (WIB).', 400);
  const { start, end } = dates.data;
  try {
    let rows: WarehouseRow[];
    if (localStockEnabled()) {
      [rows] = await localQuery<WarehouseRow[]>('select public.warehouse_report($1,$2) as data', [start, end]);
    } else {
      const db = getSupabaseClient();
      if (!db) return apiSupabaseNotConfigured();
      const { data, error } = await db.rpc('warehouse_report', { p_start: start, p_end: end });
      if (error) throw error;
      rows = data;
    }
    return apiOk({ rows, start, end, today: todayWib() });
  } catch {
    return apiError('Gagal memuat laporan. Periksa koneksi dan migrasi 012_laporan_gudang.sql.', 503);
  }
}
