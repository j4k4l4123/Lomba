import { connection } from 'next/server';
import { forecastDemand, historyStart } from '@/lib/domain/forecast';
import type { SalesTransaction } from '@/lib/domain/safetyGuards';
import { todayWib } from '@/lib/domain/stock';
import { localQuery, localStockEnabled } from '@/lib/stock/local';
import { apiError, apiOk, apiSupabaseNotConfigured, getSupabaseClient } from '@/lib/supabase/server';

export async function GET() {
  await connection();
  const today = todayWib();
  const from = historyStart(today);
  const sales: SalesTransaction[] = [];
  try {
    if (localStockEnabled()) {
      const rows = await localQuery<SalesTransaction>(
        `select to_jsonb(s) as data from (
          select id,menu_id,order_date,portions,order_type,is_anomaly from sales_transactions
          where order_date >= $1 and order_date < $2
        ) s`, [from, today],
      );
      sales.push(...rows);
    } else {
      const db = getSupabaseClient();
      if (!db) return apiSupabaseNotConfigured();
      // Page by unique ID so high-volume days aren't truncated by the API row limit.
      for (;;) {
        let query = db.from('sales_transactions')
          .select('id,menu_id,order_date,portions,order_type,is_anomaly')
          .gte('order_date', from).lt('order_date', today)
          .order('id').limit(500);
        if (sales.length) query = query.gt('id', sales[sales.length - 1].id);
        const { data, error } = await query;
        if (error) throw error;
        if (!data.length) break;
        sales.push(...data);
      }
    }
    const response = apiOk(forecastDemand(sales, today));
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  } catch {
    return apiError('Riwayat penjualan gagal dimuat. Periksa koneksi dan migrasi 003.', 503);
  }
}
