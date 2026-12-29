import { auditInventory, getTodayIsoDate } from '@/lib/domain/inventory-audit';
import type { Ingredient, InventoryBatch } from '@/lib/domain/types';
import { localBatches, localIngredients, localStockEnabled } from '@/lib/stock/local';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  const supabase = getSupabaseClient();

  const { searchParams } = new URL(request.url);
  const dateParam = searchParams.get('date');
  const referenceDate =
    dateParam && isoDateRegex.test(dateParam) ? dateParam : getTodayIsoDate();

  if (localStockEnabled()) {
    return apiOk(auditInventory(await localIngredients(), await localBatches(), referenceDate));
  }
  if (!supabase) return apiSupabaseNotConfigured();

  const [ingredientsRes, batchesRes] = await Promise.all([
    supabase.from('ingredients').select('*').order('name', { ascending: true }),
    supabase
      .from('inventory_batches')
      .select('*')
      .order('expires_at', { ascending: true }),
  ]);

  if (ingredientsRes.error) {
    return apiError(ingredientsRes.error.message, 500);
  }
  if (batchesRes.error) {
    return apiError(batchesRes.error.message, 500);
  }

  const result = auditInventory(
    (ingredientsRes.data ?? []) as Ingredient[],
    (batchesRes.data ?? []) as InventoryBatch[],
    referenceDate,
  );

  return apiOk(result);
}
