import { describe, expect, it } from 'vitest';
import {
  detectPriceSpike,
  evaluateTieredReminders,
  filterBulkOrderAnomalies,
  resolveSupplierWithFallback,
  type DraftPurchaseOrder,
  type IngredientPriceHistory,
  type SalesTransaction,
  type Supplier,
  type SupplierCatalogItem,
} from './safetyGuards';

describe('detectPriceSpike (>15%)', () => {
  const baseHistory: IngredientPriceHistory[] = [
    {
      id: 'h1',
      ingredient_id: 'ing-cabai',
      unit_price: 50000,
      recorded_at: '2026-12-11',
    },
    {
      id: 'h2',
      ingredient_id: 'ing-cabai',
      unit_price: 50000,
      recorded_at: '2026-12-14',
    },
    {
      id: 'h3',
      ingredient_id: 'ing-cabai',
      unit_price: 50000,
      recorded_at: '2026-12-16',
    },
  ];

  it('memicu peringatan jika kenaikan harga melewati 15%', () => {
    const result = detectPriceSpike({
      ingredientId: 'ing-cabai',
      ingredientName: 'Cabai Rawit',
      unit: 'kg',
      currentUnitPrice: 62500,
      priceHistory: baseHistory,
      referenceDate: '2026-12-17',
    });

    expect(result.isPriceSpike).toBe(true);
    expect(result.status).toBe('spike_alert');
    expect(result.weeklyAveragePrice).toBe(50000);
    expect(result.changePercent).toBe(25);
  });

  it('tidak memicu peringatan pada batas tepat 15%', () => {
    const result = detectPriceSpike({
      ingredientId: 'ing-cabai',
      ingredientName: 'Cabai Rawit',
      unit: 'kg',
      currentUnitPrice: 57500,
      priceHistory: baseHistory,
      referenceDate: '2026-12-17',
    });

    expect(result.isPriceSpike).toBe(false);
    expect(result.status).toBe('normal');
    expect(result.changePercent).toBe(15);
  });

  it('memicu peringatan jika kenaikan 15.01%', () => {
    const result = detectPriceSpike({
      ingredientId: 'ing-cabai',
      ingredientName: 'Cabai Rawit',
      unit: 'kg',
      currentUnitPrice: 11501,
      priceHistory: [
        {
          id: 'h-x',
          ingredient_id: 'ing-cabai',
          unit_price: 10000,
          recorded_at: '2026-12-15',
        },
      ],
      referenceDate: '2026-12-17',
    });

    expect(result.isPriceSpike).toBe(true);
    expect(result.changePercent).toBe(15.01);
  });

  it('mengabaikan riwayat di luar jendela 7 hari terakhir', () => {
    const result = detectPriceSpike({
      ingredientId: 'ing-cabai',
      ingredientName: 'Cabai Rawit',
      unit: 'kg',
      currentUnitPrice: 55000,
      priceHistory: [
        ...baseHistory,
        {
          id: 'h-old',
          ingredient_id: 'ing-cabai',
          unit_price: 20000,
          recorded_at: '2026-12-01',
        },
      ],
      referenceDate: '2026-12-17',
    });

    expect(result.historyCount).toBe(3);
    expect(result.weeklyAveragePrice).toBe(50000);
    expect(result.changePercent).toBe(10);
    expect(result.isPriceSpike).toBe(false);
  });

  it('mengembalikan status no_history jika belum ada data acuan', () => {
    const result = detectPriceSpike({
      ingredientId: 'ing-bawang',
      ingredientName: 'Bawang Putih',
      unit: 'kg',
      currentUnitPrice: 40000,
      priceHistory: baseHistory,
      referenceDate: '2026-12-17',
    });

    expect(result.status).toBe('no_history');
    expect(result.isPriceSpike).toBe(false);
    expect(result.weeklyAveragePrice).toBeNull();
  });
});

describe('resolveSupplierWithFallback', () => {
  const suppliers: Supplier[] = [
    {
      id: 'sup-1',
      name: 'Pasar Segar Utama',
      priority_rank: 1,
      api_status: 'online',
      is_active: true,
      estimated_delivery_time: '05:00 WIB',
    },
    {
      id: 'sup-2',
      name: 'Mitra Unggas Cadangan',
      priority_rank: 2,
      api_status: 'online',
      is_active: true,
      estimated_delivery_time: '06:00 WIB',
    },
  ];

  it('memilih pemasok utama jika stok mencukupi', () => {
    const catalog: SupplierCatalogItem[] = [
      {
        id: 'c1',
        supplier_id: 'sup-1',
        ingredient_id: 'ing-ayam',
        unit_price: 38000,
        available_stock: 20,
        is_primary: true,
        is_available: true,
      },
      {
        id: 'c2',
        supplier_id: 'sup-2',
        ingredient_id: 'ing-ayam',
        unit_price: 40000,
        available_stock: 30,
        is_primary: false,
        is_available: true,
      },
    ];

    const result = resolveSupplierWithFallback({
      ingredientId: 'ing-ayam',
      ingredientName: 'Dada Ayam',
      unit: 'kg',
      requiredQuantity: 10,
      suppliers,
      catalogItems: catalog,
    });

    expect(result.status).toBe('primary_selected');
    expect(result.didFallback).toBe(false);
    expect(result.selectedSupplier?.supplierId).toBe('sup-1');
    expect(result.selectedSupplier?.estimatedTotalCost).toBe(380000);
  });

  it('beralih ke pemasok cadangan saat stok utama kosong', () => {
    const catalog: SupplierCatalogItem[] = [
      {
        id: 'c1',
        supplier_id: 'sup-1',
        ingredient_id: 'ing-ayam',
        unit_price: 38000,
        available_stock: 0,
        is_primary: true,
        is_available: true,
      },
      {
        id: 'c2',
        supplier_id: 'sup-2',
        ingredient_id: 'ing-ayam',
        unit_price: 40000,
        available_stock: 30,
        is_primary: false,
        is_available: true,
      },
    ];

    const result = resolveSupplierWithFallback({
      ingredientId: 'ing-ayam',
      ingredientName: 'Dada Ayam',
      unit: 'kg',
      requiredQuantity: 10,
      suppliers,
      catalogItems: catalog,
    });

    expect(result.status).toBe('fallback_selected');
    expect(result.didFallback).toBe(true);
    expect(result.selectedSupplier?.supplierId).toBe('sup-2');
    expect(result.selectedSupplier?.estimatedTotalCost).toBe(400000);
    expect(result.skippedSuppliers).toHaveLength(1);
    expect(result.skippedSuppliers[0].reason).toContain('Stok kosong');
  });

  it('beralih ke cadangan saat API pemasok utama offline', () => {
    const offlineSuppliers: Supplier[] = [
      { ...suppliers[0], api_status: 'offline' },
      suppliers[1],
    ];
    const catalog: SupplierCatalogItem[] = [
      {
        id: 'c1',
        supplier_id: 'sup-1',
        ingredient_id: 'ing-ayam',
        unit_price: 38000,
        available_stock: 50,
        is_primary: true,
        is_available: true,
      },
      {
        id: 'c2',
        supplier_id: 'sup-2',
        ingredient_id: 'ing-ayam',
        unit_price: 40000,
        available_stock: 15,
        is_primary: false,
        is_available: true,
      },
    ];

    const result = resolveSupplierWithFallback({
      ingredientId: 'ing-ayam',
      ingredientName: 'Dada Ayam',
      unit: 'kg',
      requiredQuantity: 10,
      suppliers: offlineSuppliers,
      catalogItems: catalog,
    });

    expect(result.status).toBe('fallback_selected');
    expect(result.selectedSupplier?.supplierId).toBe('sup-2');
    expect(result.skippedSuppliers[0].reason).toContain('offline');
  });

  it('mengembalikan no_supplier_available jika semua stok tidak mencukupi', () => {
    const catalog: SupplierCatalogItem[] = [
      {
        id: 'c1',
        supplier_id: 'sup-1',
        ingredient_id: 'ing-ayam',
        unit_price: 38000,
        available_stock: 5,
        is_primary: true,
        is_available: true,
      },
      {
        id: 'c2',
        supplier_id: 'sup-2',
        ingredient_id: 'ing-ayam',
        unit_price: 40000,
        available_stock: 8,
        is_primary: false,
        is_available: true,
      },
    ];

    const result = resolveSupplierWithFallback({
      ingredientId: 'ing-ayam',
      ingredientName: 'Dada Ayam',
      unit: 'kg',
      requiredQuantity: 10,
      suppliers,
      catalogItems: catalog,
    });

    expect(result.status).toBe('no_supplier_available');
    expect(result.selectedSupplier).toBeNull();
    expect(result.skippedSuppliers).toHaveLength(2);
  });
});

describe('filterBulkOrderAnomalies', () => {
  it('mengecualikan pesanan berlabel katering dan acara dari rata-rata harian', () => {
    const txs: SalesTransaction[] = [
      { id: 't1', order_date: '2026-12-14', portions: 120, order_type: 'regular', is_anomaly: false },
      { id: 't2', order_date: '2026-12-15', portions: 125, order_type: 'regular', is_anomaly: false },
      { id: 't3', order_date: '2026-12-16', portions: 130, order_type: 'regular', is_anomaly: false },
      { id: 't4', order_date: '2026-12-16', portions: 200, order_type: 'catering', is_anomaly: false },
      { id: 't5', order_date: '2026-12-17', portions: 150, order_type: 'event', is_anomaly: false },
    ];

    const result = filterBulkOrderAnomalies(txs);

    expect(result.regularOrders).toHaveLength(3);
    expect(result.excludedAnomalies).toHaveLength(2);
    expect(result.totalCleanPortions).toBe(375);
    expect(result.totalRawPortions).toBe(725);
    expect(result.averageCleanPortions).toBe(125);
    expect(result.averageRawPortions).toBe(145);
  });

  it('mendeteksi outlier otomatis (>3× median) pada transaksi reguler tanpa label', () => {
    const txs: SalesTransaction[] = [
      { id: 't1', order_date: '2026-12-14', portions: 10, order_type: 'regular', is_anomaly: false },
      { id: 't2', order_date: '2026-12-15', portions: 12, order_type: 'regular', is_anomaly: false },
      { id: 't3', order_date: '2026-12-16', portions: 11, order_type: 'regular', is_anomaly: false },
      { id: 't4', order_date: '2026-12-17', portions: 80, order_type: 'regular', is_anomaly: false },
    ];

    const result = filterBulkOrderAnomalies(txs);

    expect(result.medianRegularPortions).toBe(11.5);
    expect(result.regularOrders).toHaveLength(3);
    expect(result.excludedAnomalies).toHaveLength(1);
    expect(result.excludedAnomalies[0].id).toBe('t4');
    expect(result.averageCleanPortions).toBe(11);
  });

  it('tidak memicu deteksi outlier otomatis jika sampel kurang dari 3', () => {
    const txs: SalesTransaction[] = [
      { id: 't1', order_date: '2026-12-16', portions: 10, order_type: 'regular', is_anomaly: false },
      { id: 't2', order_date: '2026-12-17', portions: 100, order_type: 'regular', is_anomaly: false },
    ];

    const result = filterBulkOrderAnomalies(txs);

    expect(result.excludedAnomalies).toHaveLength(0);
    expect(result.regularOrders).toHaveLength(2);
  });
});

describe('evaluateTieredReminders (21.00 & 22.00 WIB)', () => {
  const orders: DraftPurchaseOrder[] = [
    {
      id: 'po-1',
      po_reference: 'PO-20261218-001',
      status: 'pending_approval',
      total_estimated_amount: 1250000,
      target_date: '2026-12-18',
      reminder_stage: 0,
    },
    {
      id: 'po-2',
      po_reference: 'PO-20261218-002',
      status: 'pending_approval',
      total_estimated_amount: 600000,
      target_date: '2026-12-18',
      reminder_stage: 1,
    },
    {
      id: 'po-3',
      po_reference: 'PO-20261218-003',
      status: 'approved',
      total_estimated_amount: 800000,
      target_date: '2026-12-18',
      reminder_stage: 0,
    },
  ];

  it('tidak mengirim pengingat sebelum pukul 21.00 WIB', () => {
    const result = evaluateTieredReminders({
      draftPurchaseOrders: orders,
      referenceTimestamp: '2026-12-17T13:59:00.000Z', // 20:59 WIB
    });

    expect(result.evaluatedTimeWib).toBe('20:59 WIB');
    expect(result.dueStage).toBe(0);
    expect(result.actions).toHaveLength(0);
  });

  it('mengirim pengingat tahap 1 pada 21.00 WIB hanya untuk PO pending yang belum diingatkan', () => {
    const result = evaluateTieredReminders({
      draftPurchaseOrders: orders,
      referenceTimestamp: '2026-12-17T14:00:00.000Z', // 21:00 WIB
    });

    expect(result.evaluatedTimeWib).toBe('21:00 WIB');
    expect(result.dueStage).toBe(1);
    expect(result.actions).toHaveLength(1);
    expect(result.actions[0].draftPoId).toBe('po-1');
    expect(result.actions[0].scheduledLabel).toBe('21:00 WIB');
    expect(result.actions[0].urgency).toBe('reminder');
  });

  it('mengirim pengingat tahap 2 (mendesak) pada 22.00 WIB termasuk PO yang masih stage 0', () => {
    const result = evaluateTieredReminders({
      draftPurchaseOrders: orders,
      referenceTimestamp: '2026-12-17T15:00:00.000Z', // 22:00 WIB
    });

    expect(result.evaluatedTimeWib).toBe('22:00 WIB');
    expect(result.dueStage).toBe(2);
    expect(result.actions).toHaveLength(2);
    expect(result.actions.every((a) => a.urgency === 'urgent')).toBe(true);
    expect(result.actions.every((a) => a.scheduledLabel === '22:00 WIB')).toBe(true);
  });

  it('mencegah duplikasi pengingat jika sudah tercatat di log reminder', () => {
    const result = evaluateTieredReminders({
      draftPurchaseOrders: orders,
      existingReminders: [{ draft_po_id: 'po-1', stage: 1 }],
      referenceTimestamp: '2026-12-17T14:05:00.000Z', // 21:05 WIB
    });

    expect(result.actions).toHaveLength(0);
  });

  it('mendukung simulasi waktu WIB untuk demo juri', () => {
    const result = evaluateTieredReminders({
      draftPurchaseOrders: orders,
      simulatedTimeWib: '22:15',
    });

    expect(result.evaluatedTimeWib).toBe('22:15 WIB');
    expect(result.dueStage).toBe(2);
    expect(result.actions).toHaveLength(2);
  });
});
