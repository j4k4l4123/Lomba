import { z } from 'zod';
import { localBatches, localQuery, localStockEnabled } from '@/lib/stock/local';
import { stockQuantity } from '@/lib/domain/stock';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const createBatchSchema = z.object({
  ingredient_id: z.string().uuid('ID bahan tidak valid'),
  quantity: z.preprocess(value => typeof value === 'string' ? Number(value) : value,
    stockQuantity.positive('Jumlah stok harus lebih dari 0')),
  expires_at: z.iso.date('Tanggal kedaluwarsa tidak valid'),
  storage_location: z
    .string()
    .trim()
    .min(1, 'Lokasi penyimpanan wajib diisi')
    .max(100)
    .default('Kulkas Utama'),
  notes: z.string().trim().max(250).optional().nullable(),
});

export async function GET() {
  if (localStockEnabled()) return apiOk(await localBatches());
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
  if (!supabase && !localStockEnabled()) return apiSupabaseNotConfigured();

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

  if (!supabase) {
    const { ingredient_id, quantity, expires_at, storage_location, notes } = parsed.data;
    const [batch] = await localQuery(
      `insert into inventory_batches(ingredient_id,quantity,expires_at,storage_location,notes)
       select id,$2,$3,$4,$5 from ingredients where id=$1 returning to_jsonb(inventory_batches) as data`,
      [ingredient_id, quantity, expires_at, storage_location, notes || null],
    );
    return batch ? apiOk(batch, 201) : apiError('Bahan tidak ditemukan.', 404);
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
