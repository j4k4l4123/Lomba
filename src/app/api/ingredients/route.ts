import { z } from 'zod';
import { localIngredients, localQuery, localStockEnabled } from '@/lib/stock/local';
import { stockQuantity } from '@/lib/domain/stock';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const createIngredientSchema = z.object({
  name: z.string().trim().min(1, 'Nama bahan wajib diisi').max(120),
  unit: z.string().trim().min(1, 'Satuan wajib diisi').max(30),
  shelf_life_days: z.coerce
    .number()
    .int()
    .min(1, 'Masa simpan minimal 1 hari')
    .max(3650)
    .default(3),
  safety_stock: z.preprocess(value => typeof value === 'string' ? Number(value) : value, stockQuantity).default(0),
});

export async function GET() {
  if (localStockEnabled()) return apiOk(await localIngredients());
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  const { data, error } = await supabase
    .from('ingredients')
    .select('*')
    .order('name', { ascending: true });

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

  const parsed = createIngredientSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? 'Input tidak valid', 400);
  }

  if (!supabase) {
    const { name, unit, shelf_life_days, safety_stock } = parsed.data;
    const [item] = await localQuery(
      'insert into ingredients(name,unit,shelf_life_days,safety_stock) values ($1,$2,$3,$4) on conflict(name) do nothing returning to_jsonb(ingredients) as data',
      [name, unit, shelf_life_days, safety_stock],
    );
    return item ? apiOk(item, 201) : apiError('Nama bahan baku sudah terdaftar', 409);
  }
  const { data, error } = await supabase
    .from('ingredients')
    .insert(parsed.data)
    .select('*')
    .single();

  if (error) {
    const status = error.code === '23505' ? 409 : 500;
    return apiError(
      error.code === '23505'
        ? 'Nama bahan baku sudah terdaftar'
        : error.message,
      status,
    );
  }

  return apiOk(data, 201);
}
