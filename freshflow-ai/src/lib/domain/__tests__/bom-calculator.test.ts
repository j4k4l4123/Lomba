import { describe, expect, it } from 'vitest';
import { calculateBomNeeds } from '../bom-calculator';
import { auditInventory } from '../inventory-audit';
import type { Ingredient, InventoryBatch, Menu, RecipeItem } from '../types';

describe('calculateBomNeeds', () => {
  const ingredients: Ingredient[] = [
    {
      id: 'ing-ayam',
      name: 'Dada Ayam Fillet',
      unit: 'kg',
      shelf_life_days: 3,
      safety_stock: 2,
    },
    {
      id: 'ing-cabai',
      name: 'Cabai Rawit',
      unit: 'kg',
      shelf_life_days: 4,
      safety_stock: 1,
    },
  ];

  const menus: Menu[] = [
    { id: 'menu-1', name: 'Ayam Geprek Original' },
    { id: 'menu-2', name: 'Ayam Geprek Keju' },
  ];

  const recipeItems: RecipeItem[] = [
    {
      id: 'r-1',
      menu_id: 'menu-1',
      ingredient_id: 'ing-ayam',
      quantity_per_portion: 0.15,
    },
    {
      id: 'r-2',
      menu_id: 'menu-1',
      ingredient_id: 'ing-cabai',
      quantity_per_portion: 0.025,
    },
    {
      id: 'r-3',
      menu_id: 'menu-2',
      ingredient_id: 'ing-ayam',
      quantity_per_portion: 0.15,
    },
  ];

  it('returns empty items when no portions are planned', () => {
    const { items: auditItems } = auditInventory(ingredients, [], '2026-12-17');
    const result = calculateBomNeeds([], menus, recipeItems, auditItems, '2026-12-17');
    expect(result.totalMenusPlanned).toBe(0);
    expect(result.totalPortionsPlanned).toBe(0);
    expect(result.items).toEqual([]);
  });

  it('aggregates multiple menus, ignores expired stock, and handles surplus', () => {
    const batches: InventoryBatch[] = [
      {
        id: 'b-ayam-fresh',
        ingredient_id: 'ing-ayam',
        quantity: 4,
        expires_at: '2026-12-19',
        storage_location: 'Chiller',
      },
      {
        id: 'b-ayam-expired',
        ingredient_id: 'ing-ayam',
        quantity: 10,
        expires_at: '2026-12-15',
        storage_location: 'Chiller',
      },
      {
        id: 'b-cabai-surplus',
        ingredient_id: 'ing-cabai',
        quantity: 5,
        expires_at: '2026-12-19',
        storage_location: 'Rak Kering',
      },
    ];

    const { items: auditItems } = auditInventory(ingredients, batches, '2026-12-17');
    const result = calculateBomNeeds(
      [
        { menuId: 'menu-1', portions: 100 },
        { menuId: 'menu-2', portions: 68 },
      ],
      menus,
      recipeItems,
      auditItems,
      '2026-12-17',
    );

    expect(result.totalMenusPlanned).toBe(2);
    expect(result.totalPortionsPlanned).toBe(168);

    const ayam = result.items.find((i) => i.ingredientId === 'ing-ayam');
    expect(ayam).toBeDefined();
    expect(ayam?.totalRequired).toBe(25.2); // 0.15 * 168
    expect(ayam?.usableStock).toBe(4);
    expect(ayam?.expiredStockIgnored).toBe(10);
    expect(ayam?.netPurchaseNeeded).toBe(21.2);
    expect(ayam?.projectedRemaining).toBe(0);
    expect(ayam?.contributions).toHaveLength(2);

    const cabai = result.items.find((i) => i.ingredientId === 'ing-cabai');
    expect(cabai).toBeDefined();
    expect(cabai?.totalRequired).toBe(2.5); // 0.025 * 100
    expect(cabai?.usableStock).toBe(5);
    expect(cabai?.netPurchaseNeeded).toBe(0);
    expect(cabai?.projectedRemaining).toBe(2.5);
  });
});
