import type {
  BatchStatus,
  ClassifiedBatch,
  Ingredient,
  IngredientAuditStatus,
  InventoryAuditItem,
  InventoryAuditSummary,
  InventoryBatch,
} from './types';

const MS_PER_DAY = 86_400_000;

export function round3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Menghitung selisih hari kalender antara expiresAt dan referenceDate (format YYYY-MM-DD)
 * menggunakan UTC agar bebas dari pergeseran zona waktu lokal.
 */
export function diffCalendarDays(expiresAt: string, referenceDate: string): number {
  const [expY, expM, expD] = expiresAt.slice(0, 10).split('-').map(Number);
  const [refY, refM, refD] = referenceDate.slice(0, 10).split('-').map(Number);

  const expUtc = Date.UTC(expY, expM - 1, expD);
  const refUtc = Date.UTC(refY, refM - 1, refD);

  return Math.round((expUtc - refUtc) / MS_PER_DAY);
}

/**
 * Klasifikasi status batch berdasarkan sisa hari menuju kedaluwarsa:
 * - < 0 hari  : 'expired'
 * - 0..1 hari : 'expiring_soon'
 * - >= 2 hari : 'fresh'
 */
export function classifyBatchStatus(expiresAt: string, referenceDate: string): BatchStatus {
  const days = diffCalendarDays(expiresAt, referenceDate);
  if (days < 0) return 'expired';
  if (days <= 1) return 'expiring_soon';
  return 'fresh';
}

function resolveIngredientAuditStatus(
  usableStock: number,
  expiringSoonStock: number,
  expiredStock: number,
  safetyStock: number,
): IngredientAuditStatus {
  if (usableStock <= 0 && expiredStock > 0) {
    return 'kedaluwarsa';
  }
  if (usableStock < safetyStock) {
    return 'kritis';
  }
  if (expiringSoonStock > 0) {
    return 'segera_kedaluwarsa';
  }
  return 'aman';
}

/**
 * Mengaudit seluruh batch gudang terhadap master bahan baku pada tanggal referensi tertentu.
 */
export function auditInventory(
  ingredients: readonly Ingredient[],
  batches: readonly InventoryBatch[],
  referenceDate: string = getTodayIsoDate(),
): { items: InventoryAuditItem[]; summary: InventoryAuditSummary } {
  const batchesByIngredient = new Map<string, ClassifiedBatch[]>();

  let usableBatchesCount = 0;
  let expiringSoonBatchesCount = 0;
  let expiredBatchesCount = 0;

  for (const batch of batches) {
    const daysUntilExpiry = diffCalendarDays(batch.expires_at, referenceDate);
    const status = classifyBatchStatus(batch.expires_at, referenceDate);
    const quantity = Number(batch.quantity);

    if (status === 'expired') {
      expiredBatchesCount += 1;
    } else {
      usableBatchesCount += 1;
      if (status === 'expiring_soon') {
        expiringSoonBatchesCount += 1;
      }
    }

    const classified: ClassifiedBatch = {
      ...batch,
      quantity,
      status,
      daysUntilExpiry,
    };

    const existing = batchesByIngredient.get(batch.ingredient_id) ?? [];
    batchesByIngredient.set(batch.ingredient_id, [...existing, classified]);
  }

  const items: InventoryAuditItem[] = ingredients.map((ingredient) => {
    const safetyStock = Number(ingredient.safety_stock);
    const normalizedIngredient: Ingredient = {
      ...ingredient,
      safety_stock: safetyStock,
    };

    const rawBatches = batchesByIngredient.get(ingredient.id) ?? [];
    const sortedBatches = [...rawBatches].sort((a, b) =>
      a.expires_at.localeCompare(b.expires_at),
    );

    let usableStock = 0;
    let expiringSoonStock = 0;
    let expiredStock = 0;

    for (const batch of sortedBatches) {
      if (batch.status === 'expired') {
        expiredStock += batch.quantity;
      } else {
        usableStock += batch.quantity;
        if (batch.status === 'expiring_soon') {
          expiringSoonStock += batch.quantity;
        }
      }
    }

    usableStock = round3(usableStock);
    expiringSoonStock = round3(expiringSoonStock);
    expiredStock = round3(expiredStock);
    const totalStock = round3(usableStock + expiredStock);
    const isBelowSafetyStock = usableStock < safetyStock;
    const status = resolveIngredientAuditStatus(
      usableStock,
      expiringSoonStock,
      expiredStock,
      safetyStock,
    );

    return {
      ingredient: normalizedIngredient,
      usableStock,
      expiringSoonStock,
      expiredStock,
      totalStock,
      isBelowSafetyStock,
      status,
      batches: sortedBatches,
    };
  });

  const criticalIngredientsCount = items.filter(
    (item) => item.status === 'kritis' || item.status === 'kedaluwarsa',
  ).length;

  return {
    items,
    summary: {
      referenceDate,
      totalIngredients: items.length,
      usableBatchesCount,
      expiringSoonBatchesCount,
      expiredBatchesCount,
      criticalIngredientsCount,
    },
  };
}
