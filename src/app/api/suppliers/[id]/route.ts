import { z } from 'zod';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const uuidSchema = z.string().uuid('ID supplier tidak valid');

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  const { id } = await context.params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return apiError('ID supplier tidak valid', 400);
  }

  const { error } = await supabase
    .from('suppliers')
    .delete()
    .eq('id', parsedId.data);

  if (error) {
    if (error.code === '23503') {
      return apiError(
        'Supplier masih memiliki dokumen retur dan tidak dapat dihapus.',
        409,
      );
    }
    return apiError(error.message, 500);
  }

  return apiOk({ deletedId: parsedId.data });
}
