import { describe, expect, it } from 'vitest';
import { auditInventory, classifyBatchStatus } from '../inventory-audit';
import type { Ingredient, InventoryBatch } from '../types';

describe('classifyBatchStatus', () => {
  it('classifies expired, expiring_soon, and fresh accurately', () => {
    expect(classifyBatchStatus('2026-12-16', '2026-12-17')).toBe('expired');
    expect(classifyBatchStatus('2026-12-17', '2026-12-17')).toBe('expiring_soon');
    expect(classifyBatchStatus('2026-12-18', '2026-12-17')).toBe('expiring_soon');
    expect(classifyBatchStatus('2026-12-19', '2026-12-17')).toBe('fresh');
  });
});

describe('auditInventory', () => {
  it('handles empty ingredients and batches cleanly', () => {
    const result = auditInventory([], [], '2026-12-17');
    expect(result.items).toEqual([]);
    expect(result.summary).toEqual({
      referenceDate: '2026-12-17',
      totalIngredients: 0,
      usableBatchesCount: 0,
      expiringSoonBatchesCount: 0,
      expiredBatchesCount: 0,
      criticalIngredientsCount: 0,
    });
  });

  it('excludes expired batches from usableStock and flags safety stock breach', () => {
    const ingredients: Ingredient[] = [
      {
        id: 'ing-1',
        name: 'Dada Ayam Fillet',
        unit: 'kg',
        shelf_life_days: 3,
        safety_stock: 5,
      },
      {
        id: 'ing-2',
        name: 'Susu UHT',
        unit: 'liter',
        shelf_life_days: 5,
        safety_stock: 2,
      },
    ];

    const batches: InventoryBatch[] = [
      {
        id: 'b-1',
        ingredient_id: 'ing-1',
        quantity: 3.5,
        expires_at: '2026-12-16', // expired
        storage_location: 'Chiller A',
      },
      {
        id: 'b-2',
        ingredient_id: 'ing-1',
        quantity: 4,
        expires_at: '2026-12-18', // expiring_soon
        storage_location: 'Chiller A',
      },
      {
        id: 'b-3',
        ingredient_id: 'ing-2',
        quantity: 3,
        expires_at: '2026-12-20', // fresh
        storage_location: 'Kulkas B',
      },
    ];

    const { items, summary } = auditInventory(ingredients, batches, '2026-12-17');

    expect(items[0].usableStock).toBe(4);
    expect(items[0].expiringSoonStock).toBe(4);
    expect(items[0].expiredStock).toBe(3.5);
    expect(items[0].isBelowSafetyStock).toBe(true);
    expect(items[0].status).toBe('kritis');

    expect(items[1].usableStock).toBe(3);
    expect(items[1].isBelowSafetyStock).toBe(false);
    expect(items[1].status).toBe('aman');

    expect(summary.usableBatchesCount).toBe(2);
    expect(summary.expiringSoonBatchesCount).toBe(1);
    expect(summary.expiredBatchesCount).toBe(1);
    expect(summary.criticalIngredientsCount).toBe(1);
  });

  it('marks ingredient as kedaluwarsa when only expired stock exists', () => {
    const ingredients: Ingredient[] = [
      {
        id: 'ing-1',
        name: 'Selada Segar',
        unit: 'kg',
        shelf_life_days: 2,
        safety_stock: 1,
      },
    ];

    const batches: InventoryBatch[] = [
      {
        id: 'b-1',
        ingredient_id: 'ing-1',
        quantity: 2,
        expires_at: '2026-12-15',
        storage_location: 'Kulkas Sayur',
      },
    ];

    const { items } = auditInventory(ingredients, batches, '2026-12-17');
    expect(items[0].usableStock).toBe(0);
    expect(items[0].expiredStock).toBe(2);
    expect(items[0].status).toBe('kedaluwarsa');
  });
});
