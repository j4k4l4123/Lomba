import { z } from 'zod';
import { localQuery, localStockEnabled } from '@/lib/stock/local';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const uuidSchema = z.string().uuid('ID menu tidak valid');

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = getSupabaseClient();

  const { id } = await context.params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return apiError('ID menu tidak valid', 400);
  }

  if (localStockEnabled()) {
    const [deletedId] = await localQuery('delete from menus where id=$1 returning id as data', [id]);
    return deletedId ? apiOk({ deletedId }) : apiError('Menu tidak ditemukan.', 404);
  }
  if (!supabase) return apiSupabaseNotConfigured();
  const { error } = await supabase
    .from('menus')
    .delete()
    .eq('id', parsedId.data);

  if (error) {
    return apiError(error.message, 500);
  }

  return apiOk({ deletedId: parsedId.data });
}
