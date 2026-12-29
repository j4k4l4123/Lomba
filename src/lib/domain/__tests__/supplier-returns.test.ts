import { describe, expect, it } from 'vitest';
import {
  buildSupplierReturnMessage,
  enrichSupplierReturns,
  extractReturnCandidateBatches,
  generateReturnNumber,
  previewReturnDeductions,
  summarizeSupplierReturns,
} from '../supplier-returns';
import type {
  InventoryAuditItem,
  Supplier,
  SupplierReturn,
  SupplierReturnItem,
} from '../types';

describe('generateReturnNumber', () => {
  it('generates sequential return numbers for the same date', () => {
    expect(generateReturnNumber('2026-12-17', [])).toBe('RTR-20261217-001');
    expect(
      generateReturnNumber('2026-12-17', [
        'RTR-20261217-001',
        'RTR-20261217-004',
        'RTR-20261216-009',
      ]),
    ).toBe('RTR-20261217-005');
  });
});

describe('previewReturnDeductions', () => {
  it('menjumlahkan pecahan dalam satu batch dan menandai saldo kurang atau batch hilang', () => {
    const batch = {
      id: 'b', ingredient_id: 'i', quantity: 0.3, storage_location: 'Kulkas',
      status: 'expired' as const, expires_at: '2026-12-20', daysUntilExpiry: -1,
    };
    const batches = new Map([[batch.id, batch]]);
    const row = { item_name: 'Susu', unit: 'L', inventory_batch_id: 'b', quantity: '0.1' };
    expect(previewReturnDeductions([row, { ...row, quantity: 0.2 }], batches))
      .toEqual([expect.objectContaining({ before: 0.3, after: 0, valid: true })]);
    expect(previewReturnDeductions([{ ...row, quantity: 0.301 }], batches)[0].valid).toBe(false);
    expect(previewReturnDeductions([{ ...row, inventory_batch_id: null }], batches)[0].valid).toBe(false);
  });
});

describe('extractReturnCandidateBatches', () => {
  it('extracts only positive-quantity expired and expiring_soon batches sorted by urgency', () => {
    const auditItems: InventoryAuditItem[] = [
      {
        ingredient: {
          id: 'ing-1',
          name: 'Susu UHT',
          unit: 'liter',
          shelf_life_days: 5,
          safety_stock: 2,
        },
        usableStock: 4,
        expiringSoonStock: 2,
        expiredStock: 3,
        totalStock: 7,
        isBelowSafetyStock: false,
        status: 'segera_kedaluwarsa',
        batches: [
          {
            id: 'b-fresh',
            ingredient_id: 'ing-1',
            quantity: 2,
            expires_at: '2026-12-22',
            storage_location: 'Kulkas A',
            status: 'fresh',
            daysUntilExpiry: 5,
          },
          {
            id: 'b-soon',
            ingredient_id: 'ing-1',
            quantity: 2,
            expires_at: '2026-12-18',
            storage_location: 'Kulkas A',
            status: 'expiring_soon',
            daysUntilExpiry: 1,
          },
          {
            id: 'b-exp',
            ingredient_id: 'ing-1',
            quantity: 3,
            expires_at: '2026-12-15',
            storage_location: 'Kulkas A',
            status: 'expired',
            daysUntilExpiry: -2,
          },
          {
            id: 'b-zero',
            ingredient_id: 'ing-1',
            quantity: 0,
            expires_at: '2026-12-14',
            storage_location: 'Kulkas A',
            status: 'expired',
            daysUntilExpiry: -3,
          },
        ],
      },
    ];

    const candidates = extractReturnCandidateBatches(auditItems);
    expect(candidates).toHaveLength(2);
    expect(candidates[0].batchId).toBe('b-exp');
    expect(candidates[0].suggestedReason).toBe('kedaluwarsa');
    expect(candidates[1].batchId).toBe('b-soon');
    expect(candidates[1].suggestedReason).toBe('hampir_basi');
  });
});

describe('enrichSupplierReturns & summarizeSupplierReturns', () => {
  const suppliers: Supplier[] = [
    {
      id: 'sup-1',
      name: 'PT Segar Jaya',
      contact_name: 'Pak Budi',
      phone: '08123456789',
    },
  ];

  const returns: SupplierReturn[] = [
    {
      id: 'ret-1',
      return_number: 'RTR-20261217-001',
      supplier_id: 'sup-1',
      return_date: '2026-12-17',
      status: 'diajukan',
      resolution_type: 'penggantian_barang',
      notes: 'Jemput pagi',
    },
    {
      id: 'ret-2',
      return_number: 'RTR-20261217-002',
      supplier_id: 'sup-1',
      return_date: '2026-12-17',
      status: 'ditolak',
      resolution_type: 'refund_dana',
    },
  ];

  const items: SupplierReturnItem[] = [
    {
      id: 'ri-1',
      return_id: 'ret-1',
      item_category: 'bahan',
      ingredient_id: 'ing-1',
      item_name: 'Susu UHT',
      unit: 'liter',
      quantity: 3,
      unit_price: 18000,
      reason: 'kedaluwarsa',
      deducted_from_batch: true,
    },
    {
      id: 'ri-2',
      return_id: 'ret-1',
      item_category: 'alat',
      item_name: 'Timbangan Digital 5kg',
      unit: 'unit',
      quantity: 1,
      unit_price: 150000,
      reason: 'cacat_produksi',
      condition_notes: 'Layar error',
      deducted_from_batch: false,
    },
    {
      id: 'ri-3',
      return_id: 'ret-2',
      item_category: 'barang',
      item_name: 'Cup Plastik 16oz',
      unit: 'pack',
      quantity: 2,
      unit_price: 25000,
      reason: 'rusak',
      deducted_from_batch: false,
    },
  ];

  it('computes item values, category counts, and excludes rejected returns from claim value', () => {
    const enriched = enrichSupplierReturns(returns, items, suppliers);
    expect(enriched[0].totalEstimatedValue).toBe(204000);
    expect(enriched[0].totalItemsCount).toBe(2);
    expect(enriched[0].supplier?.name).toBe('PT Segar Jaya');

    const summary = summarizeSupplierReturns(enriched);
    expect(summary.totalReturns).toBe(2);
    expect(summary.activeReturnsCount).toBe(1);
    expect(summary.completedReturnsCount).toBe(0);
    expect(summary.totalEstimatedClaimValue).toBe(204000);
    expect(summary.categoryCounts).toEqual({ bahan: 1, barang: 1, alat: 1 });
  });

  it('builds readable WhatsApp/Email return draft message', () => {
    const enriched = enrichSupplierReturns(returns, items, suppliers);
    const msg = buildSupplierReturnMessage(enriched[0]);
    expect(msg).toContain('Halo Pak Budi (PT Segar Jaya)');
    expect(msg).toContain('RTR-20261217-001');
    expect(msg).toContain('[Bahan Baku] Susu UHT');
    expect(msg).toContain('[Alat / Peralatan] Timbangan Digital 5kg');
    expect(msg).toContain('Layar error');
  });
});
