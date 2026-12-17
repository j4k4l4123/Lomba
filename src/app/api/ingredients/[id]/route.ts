import { z } from 'zod';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const uuidSchema = z.string().uuid('ID bahan tidak valid');

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  const { id } = await context.params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return apiError('ID bahan tidak valid', 400);
  }

  const { error } = await supabase
    .from('ingredients')
    .delete()
    .eq('id', parsedId.data);

  if (error) {
    return apiError(error.message, 500);
  }

  return apiOk({ deletedId: parsedId.data });
}
