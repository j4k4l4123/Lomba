import { z } from 'zod';
import { stockQuantity } from '@/lib/domain/stock';
import { enrichSupplierReturns } from '@/lib/domain/supplier-returns';
import { normalizeSupplierForReturns } from '@/lib/domain/supplier';
import type { Supplier, SupplierReturn, SupplierReturnItem } from '@/lib/domain/types';
import { localQuery, localStockEnabled } from '@/lib/stock/local';
import { apiError, apiOk, getSupabaseClient } from './server';

interface CreatedReturn {
  document: SupplierReturn;
  items: SupplierReturnItem[];
  supplier: Supplier;
}

export const expectedBalances = z.record(z.uuid(), stockQuantity).optional();

function failure(error: unknown) {
  const code = (error as { code?: string })?.code;
  if (code === 'P0001') return apiError('Periksa bahan, satuan, dan sisa stok batch. Muat ulang data sebelum mencoba lagi.', 409);
  if (code === 'P0002') return apiError('Dokumen retur tidak ditemukan.', 404);
  if (code === 'P0003') return apiError('Status retur berubah atau tidak sesuai urutan. Muat ulang daftar retur.', 409);
  if (code === 'P0004') return apiError('Hanya draf yang belum mengurangi stok yang bisa dihapus.', 409);
  if (code === '23503') return apiError('Pemasok, bahan, atau batch sudah tidak tersedia. Muat ulang data.', 409);
  if (code === '23505') return apiError('Nomor retur sudah tersimpan. Periksa daftar retur.', 409);
  if (['22003','22023','23514'].includes(code ?? '')) return apiError('Periksa jumlah, harga, dan rincian retur.', 400);
  return apiError('Gagal menyimpan retur. Periksa koneksi dan migrasi 011_retur_stok.sql.', 503);
}

export async function writeReturn(action: 'create' | 'change', input: Record<string, unknown>) {
  const rpc = action === 'create' ? 'create_supplier_return' : 'change_supplier_return';
  try {
    let data: unknown;
    if (localStockEnabled()) {
      [data] = await localQuery(`select public.${rpc}($1::jsonb) as data`, [JSON.stringify(input)]);
    } else {
      const db = getSupabaseClient();
      if (!db || !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
        return apiError('Atur URL Supabase dan SUPABASE_SERVICE_ROLE_KEY di server untuk menyimpan retur.', 503);
      }
      const result = await db.rpc(rpc, { p_input: input });
      if (result.error) return failure(result.error);
      data = result.data;
    }
    if (action === 'change') return apiOk(data);
    const { document, items, supplier } = data as CreatedReturn;
    const [created] = enrichSupplierReturns([document], items, [normalizeSupplierForReturns(supplier)]);
    return apiOk(created, 201);
  } catch (error) {
    return failure(error);
  }
}
