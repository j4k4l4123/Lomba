import { getTodayIsoDate, round3 } from './inventory-audit';
import type {
  BomCalculationResult,
  BomIngredientBreakdown,
  BomMenuContribution,
  InventoryAuditItem,
  Menu,
  PortionPlanInput,
  RecipeItem,
} from './types';

/**
 * Memecah rencana porsi menu menjadi kebutuhan bahan baku bersih (Bill of Materials)
 * dengan hanya memperhitungkan stok gudang yang masih layak pakai (usableStock).
 */
export function calculateBomNeeds(
  portionPlans: readonly PortionPlanInput[],
  menus: readonly Menu[],
  recipeItems: readonly RecipeItem[],
  auditItems: readonly InventoryAuditItem[],
  referenceDate: string = getTodayIsoDate(),
): BomCalculationResult {
  const menuMap = new Map<string, Menu>(menus.map((m) => [m.id, m]));
  const auditMap = new Map<string, InventoryAuditItem>(
    auditItems.map((item) => [item.ingredient.id, item]),
  );

  const activePlans = portionPlans.filter((plan) => plan.portions > 0);
  const totalPortionsPlanned = activePlans.reduce(
    (sum, plan) => sum + plan.portions,
    0,
  );

  const aggregated = new Map<
    string,
    {
      totalRequired: number;
      contributions: BomMenuContribution[];
    }
  >();

  for (const plan of activePlans) {
    const menu = menuMap.get(plan.menuId);
    if (!menu) continue;

    const menuRecipes = recipeItems.filter((item) => item.menu_id === menu.id);
    for (const recipe of menuRecipes) {
      const qtyPerPortion = Number(recipe.quantity_per_portion);
      const subtotalRequired = round3(qtyPerPortion * plan.portions);

      const current = aggregated.get(recipe.ingredient_id) ?? {
        totalRequired: 0,
        contributions: [],
      };

      aggregated.set(recipe.ingredient_id, {
        totalRequired: round3(current.totalRequired + subtotalRequired),
        contributions: [
          ...current.contributions,
          {
            menuId: menu.id,
            menuName: menu.name,
            portions: plan.portions,
            quantityPerPortion: qtyPerPortion,
            subtotalRequired,
          },
        ],
      });
    }
  }

  const items: BomIngredientBreakdown[] = [];

  for (const [ingredientId, entry] of aggregated.entries()) {
    const audit = auditMap.get(ingredientId);
    if (!audit) continue;

    const usableStock = audit.usableStock;
    const expiredStockIgnored = audit.expiredStock;
    const netPurchaseNeeded = Math.max(
      0,
      round3(entry.totalRequired - usableStock),
    );
    const projectedRemaining = Math.max(
      0,
      round3(usableStock - entry.totalRequired),
    );

    items.push({
      ingredientId,
      ingredientName: audit.ingredient.name,
      unit: audit.ingredient.unit,
      totalRequired: entry.totalRequired,
      usableStock,
      expiredStockIgnored,
      netPurchaseNeeded,
      projectedRemaining,
      safetyStock: audit.ingredient.safety_stock,
      contributions: entry.contributions,
    });
  }

  items.sort((a, b) => b.netPurchaseNeeded - a.netPurchaseNeeded);

  return {
    referenceDate,
    totalMenusPlanned: activePlans.length,
    totalPortionsPlanned,
    items,
  };
}
