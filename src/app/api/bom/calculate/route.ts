import { z } from 'zod';
import { localBatches, localIngredients, localMenus, localStockEnabled } from '@/lib/stock/local';
import { calculateBomNeeds } from '@/lib/domain/bom-calculator';
import { auditInventory, getTodayIsoDate } from '@/lib/domain/inventory-audit';
import type {
  Ingredient,
  InventoryBatch,
  Menu,
  RecipeItem,
} from '@/lib/domain/types';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const calculateBomSchema = z.object({
  portions: z
    .array(
      z.object({
        menuId: z.string().uuid('ID menu tidak valid'),
        portions: z.coerce.number().min(0, 'Jumlah porsi minimal 0'),
      }),
    )
    .default([]),
  referenceDate: z
    .string()
    .regex(isoDateRegex, 'Format tanggal harus YYYY-MM-DD')
    .optional(),
});

export async function POST(request: Request) {
  const supabase = getSupabaseClient();
  if (!supabase && !localStockEnabled()) return apiSupabaseNotConfigured();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Payload JSON tidak valid', 400);
  }

  const parsed = calculateBomSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? 'Input tidak valid', 400);
  }

  const referenceDate = parsed.data.referenceDate ?? getTodayIsoDate();

  if (!supabase) {
    const menus = await localMenus();
    const audit = auditInventory(await localIngredients(), await localBatches(), referenceDate);
    return apiOk(calculateBomNeeds(
      parsed.data.portions, menus, menus.flatMap(menu => menu.recipe_items), audit.items, referenceDate,
    ));
  }

  const [ingredientsRes, batchesRes, menusRes, recipeItemsRes] =
    await Promise.all([
      supabase.from('ingredients').select('*'),
      supabase.from('inventory_batches').select('*'),
      supabase.from('menus').select('*'),
      supabase.from('recipe_items').select('*'),
    ]);

  if (ingredientsRes.error) return apiError(ingredientsRes.error.message, 500);
  if (batchesRes.error) return apiError(batchesRes.error.message, 500);
  if (menusRes.error) return apiError(menusRes.error.message, 500);
  if (recipeItemsRes.error) return apiError(recipeItemsRes.error.message, 500);

  const { items: auditItems } = auditInventory(
    (ingredientsRes.data ?? []) as Ingredient[],
    (batchesRes.data ?? []) as InventoryBatch[],
    referenceDate,
  );

  const bomResult = calculateBomNeeds(
    parsed.data.portions,
    (menusRes.data ?? []) as Menu[],
    (recipeItemsRes.data ?? []) as RecipeItem[],
    auditItems,
    referenceDate,
  );

  return apiOk(bomResult);
}
