import { z } from 'zod';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const uuidSchema = z.string().uuid('ID retur tidak valid');

const updateReturnSchema = z.object({
  status: z
    .enum(['draft', 'diajukan', 'disetujui', 'dikirim', 'selesai', 'ditolak'])
    .optional(),
  resolution_type: z
    .enum(['penggantian_barang', 'potong_tagihan', 'refund_dana'])
    .optional(),
  notes: z.string().trim().max(400).optional().nullable(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  const { id } = await context.params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return apiError('ID retur tidak valid', 400);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Payload JSON tidak valid', 400);
  }

  const parsed = updateReturnSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Input pembaruan tidak valid',
      400,
    );
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.status !== undefined) updates.status = parsed.data.status;
  if (parsed.data.resolution_type !== undefined) {
    updates.resolution_type = parsed.data.resolution_type;
  }
  if (parsed.data.notes !== undefined) updates.notes = parsed.data.notes || null;

  if (Object.keys(updates).length === 0) {
    return apiError('Tidak ada perubahan yang dikirim', 400);
  }

  const { data, error } = await supabase
    .from('supplier_returns')
    .update(updates)
    .eq('id', parsedId.data)
    .select('*')
    .single();

  if (error) {
    return apiError(error.message, 500);
  }

  return apiOk(data);
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  const { id } = await context.params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return apiError('ID retur tidak valid', 400);
  }

  const { error } = await supabase
    .from('supplier_returns')
    .delete()
    .eq('id', parsedId.data);

  if (error) {
    return apiError(error.message, 500);
  }

  return apiOk({ deletedId: parsedId.data });
}
