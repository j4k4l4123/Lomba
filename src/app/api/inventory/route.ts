import { z } from 'zod';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const createBatchSchema = z.object({
  ingredient_id: z.string().uuid('ID bahan tidak valid'),
  quantity: z.coerce
    .number()
    .positive('Jumlah stok harus lebih dari 0'),
  expires_at: z
    .string()
    .regex(isoDateRegex, 'Format tanggal kedaluwarsa harus YYYY-MM-DD'),
  storage_location: z
    .string()
    .trim()
    .min(1, 'Lokasi penyimpanan wajib diisi')
    .max(100)
    .default('Kulkas Utama'),
  notes: z.string().trim().max(250).optional().nullable(),
});

export async function GET() {
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  const { data, error } = await supabase
    .from('inventory_batches')
    .select('*')
    .order('expires_at', { ascending: true });

  if (error) {
    return apiError(error.message, 500);
  }

  return apiOk(data ?? []);
}

export async function POST(request: Request) {
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Payload JSON tidak valid', 400);
  }

  const parsed = createBatchSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? 'Input tidak valid', 400);
  }

  const { data, error } = await supabase
    .from('inventory_batches')
    .insert({
      ...parsed.data,
      notes: parsed.data.notes || null,
    })
    .select('*')
    .single();

  if (error) {
    return apiError(error.message, 500);
  }

  return apiOk(data, 201);
}
