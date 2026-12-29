import { z } from 'zod';
import { localQuery, localStockEnabled } from '@/lib/stock/local';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const uuidSchema = z.string().uuid('ID supplier tidak valid');
const supplierInUse = () => apiError('Pemasok masih dipakai di pengadaan atau retur dan tidak dapat dihapus.', 409);

function isMissingTableError(error: { code?: string; message?: string }): boolean {
  if (error.code === '42P01' || error.code === 'PGRST205') return true;
  const lower = (error.message ?? '').toLowerCase();
  return (
    lower.includes('does not exist') ||
    lower.includes('could not find the table') ||
    lower.includes('schema cache')
  );
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = getSupabaseClient();
  if (!supabase && !localStockEnabled()) return apiSupabaseNotConfigured();

  const { id } = await context.params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return apiError('ID supplier tidak valid', 400);
  }

  if (!supabase) {
    try {
      const [deletedId] = await localQuery<string>('delete from suppliers where id=$1 returning id as data', [id]);
      return deletedId ? apiOk({ deletedId }) : apiError('Pemasok tidak ditemukan.', 404);
    } catch (error) {
      if ((error as { code?: string })?.code === '23503') return supplierInUse();
      return apiError('Gagal menghapus pemasok.', 500);
    }
  }

  // Lindungi data Fitur Pengaman agar tidak terhapus diam-diam oleh ON DELETE CASCADE
  const { count: catalogCount, error: catalogError } = await supabase
    .from('supplier_catalog')
    .select('id', { count: 'exact', head: true })
    .eq('supplier_id', parsedId.data);

  if (catalogError && !isMissingTableError(catalogError)) {
    return apiError(catalogError.message, 500);
  }

  if ((catalogCount ?? 0) > 0) {
    return apiError(
      'Supplier masih terhubung dengan katalog di Fitur Pengaman dan tidak dapat dihapus.',
      409,
    );
  }

  const { error, data } = await supabase
    .from('suppliers')
    .delete()
    .eq('id', parsedId.data)
    .select('id')
    .maybeSingle();

  if (error) {
    if (error.code === '23503') return supplierInUse();
    return apiError(error.message, 500);
  }

  return data ? apiOk({ deletedId: data.id }) : apiError('Pemasok tidak ditemukan.', 404);
}
