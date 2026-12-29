import { z } from 'zod';
import { localMenus, localQuery, localStockEnabled } from '@/lib/stock/local';
import type { Ingredient, Menu, MenuWithRecipe, RecipeItem } from '@/lib/domain/types';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const createMenuSchema = z.object({
  name: z.string().trim().min(1, 'Nama menu wajib diisi').max(120),
  description: z.string().trim().max(250).optional().nullable(),
  recipe_items: z
    .array(
      z.object({
        ingredient_id: z.string().uuid('ID bahan baku tidak valid'),
        quantity_per_portion: z.coerce
          .number()
          .positive('Takaran per porsi harus lebih dari 0'),
      }),
    )
    .min(1, 'Minimal harus ada 1 bahan baku dalam resep menu'),
});

export async function GET() {
  if (localStockEnabled()) return apiOk(await localMenus());
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  const [menusRes, recipeItemsRes, ingredientsRes] = await Promise.all([
    supabase.from('menus').select('*').order('name', { ascending: true }),
    supabase.from('recipe_items').select('*'),
    supabase.from('ingredients').select('*'),
  ]);

  if (menusRes.error) return apiError(menusRes.error.message, 500);
  if (recipeItemsRes.error) return apiError(recipeItemsRes.error.message, 500);
  if (ingredientsRes.error) return apiError(ingredientsRes.error.message, 500);

  const ingredientMap = new Map<string, Ingredient>(
    ((ingredientsRes.data ?? []) as Ingredient[]).map((ing) => [ing.id, ing]),
  );

  const allRecipeItems = (recipeItemsRes.data ?? []) as RecipeItem[];

  const menusWithRecipes: MenuWithRecipe[] = (
    (menusRes.data ?? []) as Menu[]
  ).map((menu) => ({
    ...menu,
    recipe_items: allRecipeItems
      .filter((ri) => ri.menu_id === menu.id)
      .map((ri) => ({
        ...ri,
        quantity_per_portion: Number(ri.quantity_per_portion),
        ingredient: ingredientMap.get(ri.ingredient_id),
      })),
  }));

  return apiOk(menusWithRecipes);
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

  const parsed = createMenuSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? 'Input tidak valid', 400);
  }

  // Deduplikasi ingredient_id jika ada duplikat di input
  const uniqueRecipeMap = new Map<string, number>();
  for (const item of parsed.data.recipe_items) {
    uniqueRecipeMap.set(item.ingredient_id, item.quantity_per_portion);
  }

  if (!supabase) {
    try {
      const [menu] = await localQuery(`
        with m as (
          insert into menus(name,description) values($1,$2) returning *
        ), items as (
          insert into recipe_items(menu_id,ingredient_id,quantity_per_portion)
          select m.id, key::uuid, value::numeric from m, jsonb_each_text($3::jsonb) returning *
        )
        select to_jsonb(m) || jsonb_build_object('recipe_items', (select jsonb_agg(items) from items)) as data from m`,
        [parsed.data.name, parsed.data.description || null, JSON.stringify(Object.fromEntries(uniqueRecipeMap))],
      );
      return apiOk(menu, 201);
    } catch (error) {
      if ((error as {code?: string}).code === '23505') return apiError('Nama menu sudah terdaftar', 409);
      return apiError('Menu gagal disimpan. Periksa bahan dan takaran resep.', 400);
    }
  }

  const { data: menuData, error: menuError } = await supabase
    .from('menus')
    .insert({
      name: parsed.data.name,
      description: parsed.data.description || null,
    })
    .select('*')
    .single();

  if (menuError) {
    const status = menuError.code === '23505' ? 409 : 500;
    return apiError(
      menuError.code === '23505'
        ? 'Nama menu sudah terdaftar'
        : menuError.message,
      status,
    );
  }

  const recipeRows = Array.from(uniqueRecipeMap.entries()).map(
    ([ingredient_id, quantity_per_portion]) => ({
      menu_id: menuData.id,
      ingredient_id,
      quantity_per_portion,
    }),
  );

  const { data: insertedRecipes, error: recipeError } = await supabase
    .from('recipe_items')
    .insert(recipeRows)
    .select('*');

  if (recipeError) {
    // Rollback menu jika insert recipe_items gagal
    await supabase.from('menus').delete().eq('id', menuData.id);
    return apiError(recipeError.message, 500);
  }

  return apiOk(
    {
      ...menuData,
      recipe_items: insertedRecipes ?? [],
    },
    201,
  );
}
