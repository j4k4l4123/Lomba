import { z } from 'zod';
import { apiError } from '@/lib/supabase/server';
import { expectedBalances, writeReturn } from '@/lib/supabase/returns';

const status = z.enum(['draft', 'diajukan', 'disetujui', 'dikirim', 'selesai', 'ditolak']);
const updateReturnSchema = z.strictObject({
  status: status.optional(),
  expected_status: status.optional(),
  expected_balances: expectedBalances,
  resolution_type: z.enum(['penggantian_barang', 'potong_tagihan', 'refund_dana']).optional(),
  notes: z.string().trim().max(400).optional().nullable(),
}).refine(data => data.status || data.resolution_type || data.notes !== undefined,
  'Tidak ada perubahan yang dikirim');

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) return apiError('ID retur tidak valid', 400);
  const parsed = updateReturnSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError(parsed.error.issues[0].message, 400);
  return writeReturn('change', { id, ...parsed.data });
}

export async function DELETE(_request: Request, context: Context) {
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) return apiError('ID retur tidak valid', 400);
  return writeReturn('change', { id, action: 'delete' });
}
