'use client';

import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Filter,
  Plus,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Truck,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  detectPriceSpike,
  evaluateTieredReminders,
  resolveSupplierWithFallback,
  type BulkOrderFilterResult,
  type DraftPoStatus,
  type DraftPurchaseOrder,
  type IngredientPriceHistory,
  type PoReminderRecord,
  type PriceSpikeResult,
  type ReminderChannel,
  type SalesOrderType,
  type SalesTransaction,
  type Supplier,
  type SupplierApiStatus,
  type SupplierCatalogItem,
  type TieredReminderResult,
} from '@/lib/domain/safetyGuards';
import type { Ingredient, MenuWithRecipe } from '@/lib/domain/types';

type GuardSection = 'price' | 'fallback' | 'anomaly' | 'reminders';

interface EvaluatedCatalogPrice extends PriceSpikeResult {
  catalogItemId: string;
  supplierId: string;
  supplierName: string;
  isPrimary: boolean;
}

interface SafetyGuardsApiPayload {
  referenceDate: string;
  suppliers: Supplier[];
  catalogItems: SupplierCatalogItem[];
  priceHistory: IngredientPriceHistory[];
  salesTransactions: SalesTransaction[];
  draftPurchaseOrders: DraftPurchaseOrder[];
  poReminders: PoReminderRecord[];
  evaluations: {
    priceChecks: EvaluatedCatalogPrice[];
    spikeAlertCount: number;
    bulkOrderAnalysis: BulkOrderFilterResult;
    reminderEvaluation: TieredReminderResult;
  };
}

interface SafetyGuardsTabProps {
  supabaseConfigured: boolean;
  ingredients: Ingredient[];
  menus: MenuWithRecipe[];
  referenceDate: string;
  onSuppliersChanged?: () => Promise<void> | void;
  initialSection?: GuardSection;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatRupiah(amount: number): string {
  return `Rp${new Intl.NumberFormat('id-ID').format(Math.round(amount))}`;
}

export function SafetyGuardsTab({
  supabaseConfigured,
  ingredients,
  menus,
  referenceDate,
  onSuppliersChanged,
  initialSection = 'price',
}: SafetyGuardsTabProps) {
  const effectiveDate = referenceDate || getTodayIso();
  const [section, setSection] = useState<GuardSection>(initialSection);
  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [data, setData] = useState<SafetyGuardsApiPayload | null>(null);

  // 1. Price spike forms & simulator
  const [priceIngId, setPriceIngId] = useState('');
  const [priceSupId, setPriceSupId] = useState('');
  const [priceAmount, setPriceAmount] = useState('');
  const [priceDate, setPriceDate] = useState(effectiveDate);
  const [simPriceIngId, setSimPriceIngId] = useState('');
  const [simPriceValue, setSimPriceValue] = useState('');

  // 2. Suppliers & catalog forms & fallback simulator
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supDelivery, setSupDelivery] = useState('');
  const [supPriority, setSupPriority] = useState('1');
  const [supApiStatus, setSupApiStatus] = useState<SupplierApiStatus>('online');

  const [catSupId, setCatSupId] = useState('');
  const [catIngId, setCatIngId] = useState('');
  const [catPrice, setCatPrice] = useState('');
  const [catStock, setCatStock] = useState('');
  const [catPrimary, setCatPrimary] = useState(true);
  const [catAvailable, setCatAvailable] = useState(true);

  const [fbIngId, setFbIngId] = useState('');
  const [fbQty, setFbQty] = useState('');

  // 3. Sales anomaly form
  const [txDate, setTxDate] = useState(effectiveDate);
  const [txMenuId, setTxMenuId] = useState('');
  const [txPortions, setTxPortions] = useState('');
  const [txType, setTxType] = useState<SalesOrderType>('regular');
  const [txLabel, setTxLabel] = useState('');
  const [txIsAnomaly, setTxIsAnomaly] = useState(false);
  const [txReason, setTxReason] = useState('');

  // 4. Draft PO & tiered reminder controls
  const [poRef, setPoRef] = useState('');
  const [poAmount, setPoAmount] = useState('');
  const [poTargetDate, setPoTargetDate] = useState(effectiveDate);
  const [poNotes, setPoNotes] = useState('');
  const [simTimeWib, setSimTimeWib] = useState('');
  const [reminderChannel, setReminderChannel] =
    useState<ReminderChannel>('dashboard');

  const ingredientMap = useMemo(
    () => new Map(ingredients.map((item) => [item.id, item])),
    [ingredients],
  );

  const supplierMap = useMemo(
    () => new Map((data?.suppliers ?? []).map((item) => [item.id, item])),
    [data?.suppliers],
  );

  const menuMap = useMemo(
    () => new Map(menus.map((item) => [item.id, item])),
    [menus],
  );

  const fetchSafetyData = useCallback(
    async (dateValue: string, simTime: string): Promise<SafetyGuardsApiPayload> => {
      const params = new URLSearchParams({ date: dateValue });
      if (simTime.trim()) {
        params.set('simulatedTimeWib', simTime.trim());
      }
      const res = await fetch(`/api/safety-guards?${params.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? 'Gagal memuat data fitur pengaman.');
      }
      return json.data as SafetyGuardsApiPayload;
    },
    [],
  );

  const validSimTimeWib = /^([01]?\d|2[0-3]):[0-5]\d$/.test(simTimeWib.trim())
    ? simTimeWib.trim()
    : '';

  const reloadData = useCallback(async () => {
    if (!supabaseConfigured) {
      setData(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const next = await fetchSafetyData(effectiveDate, validSimTimeWib);
      setData(next);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat data fitur pengaman.',
      );
    } finally {
      setLoading(false);
    }
  }, [effectiveDate, fetchSafetyData, validSimTimeWib, supabaseConfigured]);

  useEffect(() => {
    if (!supabaseConfigured) return;
    let cancelled = false;

    fetchSafetyData(effectiveDate, validSimTimeWib)
      .then((next) => {
        if (cancelled) return;
        setData(next);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Gagal memuat data fitur pengaman.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [effectiveDate, fetchSafetyData, validSimTimeWib, supabaseConfigured]);

  async function postAction(
    payload: Record<string, unknown>,
    successMsg: string,
  ): Promise<boolean> {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/safety-guards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? 'Gagal menyimpan perubahan.');
      }
      setNotice(successMsg);
      await reloadData();
      await onSuppliersChanged?.();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan.');
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecordPrice(e: FormEvent) {
    e.preventDefault();
    if (!priceIngId || !priceAmount) return;
    const ok = await postAction(
      {
        action: 'record_price_history',
        ingredient_id: priceIngId,
        supplier_id: priceSupId || null,
        unit_price: Number(priceAmount),
        recorded_at: priceDate || effectiveDate,
      },
      'Riwayat harga bahan baku berhasil dicatat.',
    );
    if (ok) {
      setPriceAmount('');
    }
  }

  async function handleCreateSupplier(e: FormEvent) {
    e.preventDefault();
    if (!supName.trim()) return;
    const ok = await postAction(
      {
        action: 'create_supplier',
        name: supName,
        contact_phone: supPhone || null,
        estimated_delivery_time: supDelivery || null,
        priority_rank: Number(supPriority) || 1,
        api_status: supApiStatus,
        is_active: true,
      },
      'Pemasok baru berhasil ditambahkan.',
    );
    if (ok) {
      setSupName('');
      setSupPhone('');
      setSupDelivery('');
      setSupPriority('1');
      setSupApiStatus('online');
    }
  }

  async function handleUpsertCatalog(e: FormEvent) {
    e.preventDefault();
    if (!catSupId || !catIngId || !catPrice || !catStock) return;
    const ok = await postAction(
      {
        action: 'upsert_catalog_item',
        supplier_id: catSupId,
        ingredient_id: catIngId,
        unit_price: Number(catPrice),
        available_stock: Number(catStock),
        is_primary: catPrimary,
        is_available: catAvailable,
      },
      'Katalog harga & stok pemasok berhasil disimpan.',
    );
    if (ok) {
      setCatPrice('');
      setCatStock('');
    }
  }

  async function handleCreateTransaction(e: FormEvent) {
    e.preventDefault();
    if (!txPortions) return;
    const ok = await postAction(
      {
        action: 'create_sales_transaction',
        menu_id: txMenuId || null,
        order_date: txDate || effectiveDate,
        portions: Number(txPortions),
        order_type: txType,
        customer_label: txLabel || null,
        is_anomaly: txIsAnomaly,
        anomaly_reason: txReason || null,
      },
      'Transaksi penjualan berhasil ditambahkan.',
    );
    if (ok) {
      setTxPortions('');
      setTxLabel('');
      setTxIsAnomaly(false);
      setTxReason('');
    }
  }

  async function handleCreateDraftPo(e: FormEvent) {
    e.preventDefault();
    if (!poRef.trim() || !poAmount) return;
    const ok = await postAction(
      {
        action: 'create_draft_po',
        po_reference: poRef,
        total_estimated_amount: Number(poAmount),
        target_date: poTargetDate || effectiveDate,
        notes: poNotes || null,
      },
      'Draf PO berhasil dibuat dengan status Menunggu Persetujuan.',
    );
    if (ok) {
      setPoRef('');
      setPoAmount('');
      setPoNotes('');
    }
  }

  async function handleTriggerReminders() {
    if (simTimeWib.trim() && !validSimTimeWib) {
      setError('Format jam simulasi WIB harus HH:MM (contoh: 21:15 atau 22:05).');
      return;
    }
    const payload: Record<string, unknown> = {
      action: 'trigger_reminders',
      channel: reminderChannel,
    };
    if (validSimTimeWib) {
      payload.simulatedTimeWib = validSimTimeWib;
    }
    await postAction(
      payload,
      'Evaluasi & pengiriman pengingat bertingkat selesai diproses.',
    );
  }

  async function handleSupplierStatusChange(
    supplierId: string,
    apiStatus: SupplierApiStatus,
  ) {
    await postAction(
      {
        action: 'update_supplier_status',
        supplier_id: supplierId,
        api_status: apiStatus,
      },
      `Status API pemasok diperbarui ke ${apiStatus}.`,
    );
  }

  async function handleDraftPoStatus(id: string, status: DraftPoStatus) {
    await postAction(
      {
        action: 'update_draft_po_status',
        id,
        status,
      },
      `Status draf PO diperbarui ke ${status}.`,
    );
  }

  // Client-side instant simulations (using pure domain logic)
  const simulatedPriceResult = useMemo(() => {
    const ing = ingredientMap.get(simPriceIngId);
    const val = Number(simPriceValue);
    if (!ing || !simPriceValue || !Number.isFinite(val) || val < 0) return null;
    return detectPriceSpike({
      ingredientId: ing.id,
      ingredientName: ing.name,
      unit: ing.unit,
      currentUnitPrice: val,
      priceHistory: data?.priceHistory ?? [],
      referenceDate: effectiveDate,
    });
  }, [data?.priceHistory, effectiveDate, ingredientMap, simPriceIngId, simPriceValue]);

  const fallbackResult = useMemo(() => {
    const ing = ingredientMap.get(fbIngId);
    const qty = Number(fbQty);
    if (!ing || !fbQty || !Number.isFinite(qty) || qty <= 0) return null;
    return resolveSupplierWithFallback({
      ingredientId: ing.id,
      ingredientName: ing.name,
      unit: ing.unit,
      requiredQuantity: qty,
      suppliers: data?.suppliers ?? [],
      catalogItems: data?.catalogItems ?? [],
    });
  }, [data?.catalogItems, data?.suppliers, fbIngId, fbQty, ingredientMap]);

  const liveReminderPreview = useMemo(() => {
    return evaluateTieredReminders({
      draftPurchaseOrders: data?.draftPurchaseOrders ?? [],
      existingReminders: data?.poReminders ?? [],
      simulatedTimeWib: simTimeWib.trim() || undefined,
      channel: reminderChannel,
    });
  }, [data?.draftPurchaseOrders, data?.poReminders, reminderChannel, simTimeWib]);

  const spikeCount = data?.evaluations.spikeAlertCount ?? 0;
  const fallbackAvailableCount = (data?.suppliers ?? []).filter(
    (s) => s.is_active && s.api_status === 'online',
  ).length;
  const excludedCount =
    data?.evaluations.bulkOrderAnalysis.excludedAnomalies.length ?? 0;
  const dueReminderCount = liveReminderPreview.actions.length;

  return (
    <div className="space-y-6">
      {!supabaseConfigured && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          Hubungkan Supabase dan jalankan migrasi{' '}
          <code>supabase/migrations/003_fitur_pengaman.sql</code> terlebih
          dahulu untuk menyimpan dan memuat data Fitur Pengaman.
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {notice && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      <div role="group" aria-label="Bagian pengadaan" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {([
          ['price', 'Harga bahan', TrendingUp, `${spikeCount} lonjakan harga`],
          ['fallback', 'Pemasok', Truck, `${fallbackAvailableCount} pemasok online`],
          ['anomaly', 'Pesanan besar', Filter, `${excludedCount} dikecualikan`],
          ['reminders', 'Pengingat PO', Bell, `${dueReminderCount} siap dikirim`],
        ] as const).map(([key, label, Icon, detail]) => (
          <button key={key} type="button" onClick={() => setSection(key)} aria-pressed={section === key}
            className="flex flex-col items-start gap-1 rounded-xl border border-slate-200 bg-white p-3 text-left text-slate-700 transition-colors hover:border-emerald-700 aria-pressed:border-emerald-700 aria-pressed:bg-emerald-700 aria-pressed:text-white sm:p-4">
            <span className="flex items-center gap-2 text-xs font-semibold sm:text-base">
              <Icon className="hidden sm:block" size={18} aria-hidden="true" /> {label}
            </span>
            <span className="text-xs tabular-nums">{data ? detail : loading ? 'Memuat…' : 'Belum tersedia'}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {{ price: 'Pantau kenaikan harga', fallback: 'Kelola pemasok dan katalog',
            anomaly: 'Filter pesanan besar', reminders: 'Persetujuan pesanan pembelian (PO)' }[section]}
        </h2>
        <button type="button" onClick={() => void reloadData()}
          disabled={loading || !supabaseConfigured} className="toolbar-button disabled:opacity-50">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          Perbarui pengadaan
        </button>
      </div>

      {/* ==================== 1. PRICE SPIKE ALERT ==================== */}
      {section === 'price' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-base font-semibold text-slate-900">
              Catat harga bahan
            </h3>
            <form onSubmit={handleRecordPrice} className="space-y-3">
              <div>
                <label htmlFor="field-priceIngId" className="text-xs font-medium text-slate-600">
                  Bahan Baku
                </label>
                <select id="field-priceIngId"
                  value={priceIngId}
                  onChange={(e) => setPriceIngId(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="">-- Pilih bahan baku --</option>
                  {ingredients.map((ing) => (
                    <option key={ing.id} value={ing.id}>
                      {ing.name} ({ing.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="field-priceAmount" className="text-xs font-medium text-slate-600">
                    Harga Satuan (Rp)
                  </label>
                  <input id="field-priceAmount"
                    type="number"
                    min="0"
                    step="any"
                    value={priceAmount}
                    onChange={(e) => setPriceAmount(e.target.value)}
                    required
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="field-priceDate" className="text-xs font-medium text-slate-600">
                    Tanggal Catat
                  </label>
                  <input id="field-priceDate"
                    type="date"
                    value={priceDate}
                    onChange={(e) => setPriceDate(e.target.value)}
                    required
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="field-priceSupId" className="text-xs font-medium text-slate-600">
                  Pemasok (Opsional)
                </label>
                <select id="field-priceSupId"
                  value={priceSupId}
                  onChange={(e) => setPriceSupId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="">-- Tanpa pemasok spesifik --</option>
                  {(data?.suppliers ?? []).map((sup) => (
                    <option key={sup.id} value={sup.id}>
                      {sup.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={submitting || !supabaseConfigured}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Simpan Riwayat Harga
              </button>
            </form>

            <div className="border-t border-slate-100 pt-4">
              <h4 className="text-xs font-semibold text-slate-700">
                Simulasi harga tanpa menyimpan
              </h4>
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                  Bahan
                  <select
                    value={simPriceIngId}
                    onChange={(e) => setSimPriceIngId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="">-- Pilih bahan --</option>
                    {ingredients.map((ing) => (
                      <option key={ing.id} value={ing.id}>
                        {ing.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                  Harga uji (Rp)
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={simPriceValue}
                    onChange={(e) => setSimPriceValue(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </label>
              </div>
              {simulatedPriceResult && (
                <div
                  className={`mt-3 rounded-lg border p-3 text-xs ${
                    simulatedPriceResult.isPriceSpike
                      ? 'border-rose-200 bg-rose-50 text-rose-800'
                      : simulatedPriceResult.status === 'no_history'
                        ? 'border-slate-200 bg-slate-50 text-slate-700'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  {simulatedPriceResult.message}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-base font-semibold text-slate-900">
              Harga katalog dan rata-rata 7 hari
            </h3>
            {(data?.evaluations.priceChecks ?? []).length === 0 ? (
              <p className="text-xs text-slate-500">
                Tambahkan produk ke katalog untuk mendeteksi kenaikan harga di atas 15%.{' '}
                <button type="button" onClick={() => setSection('fallback')} className="font-semibold text-emerald-700 underline">
                  Buka pemasok
                </button>
              </p>
            ) : (
              <div className="space-y-2">
                {data?.evaluations.priceChecks.map((item) => (
                  <div
                    key={item.catalogItemId}
                    className={`rounded-lg border p-3 text-xs ${
                      item.isPriceSpike
                        ? 'border-rose-200 bg-rose-50'
                        : 'border-slate-200 bg-slate-50/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {item.ingredientName} — {item.supplierName}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-medium ${
                          item.isPriceSpike
                            ? 'bg-rose-100 text-rose-700'
                            : item.status === 'no_history'
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {item.isPriceSpike
                          ? `+${item.changePercent}% SPIKE`
                          : item.status === 'no_history'
                            ? 'Belum Ada Acuan'
                            : `${item.changePercent >= 0 ? '+' : ''}${item.changePercent}% Normal`}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600">{item.message}</p>
                  </div>
                ))}
              </div>
            )}

            <div className="border-t border-slate-100 pt-4">
              <h4 className="text-xs font-semibold text-slate-700">
                Riwayat Harga Tercatat ({data?.priceHistory.length ?? 0})
              </h4>
              <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto text-xs">
                {(data?.priceHistory ?? []).map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between rounded border border-slate-100 px-2.5 py-1.5"
                  >
                    <span>
                      {ingredientMap.get(row.ingredient_id)?.name ??
                        row.ingredient_id}{' '}
                      • {row.recorded_at}
                    </span>
                    <span className="font-medium text-slate-900">
                      {formatRupiah(row.unit_price)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 2. FALLBACK SUPPLIER ==================== */}
      {section === 'fallback' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-base font-semibold text-slate-900">
                Tambah Pemasok
              </h3>
              <form onSubmit={handleCreateSupplier} className="mt-3 space-y-3">
                <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                  Nama pemasok
                  <input
                    type="text"
                    value={supName}
                    onChange={(e) => setSupName(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </label>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                    Kontak (opsional)
                    <input
                      type="text"
                      value={supPhone}
                      onChange={(e) => setSupPhone(e.target.value)}
                      placeholder="Kontak / WA (opsional)"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                    Jam kirim
                    <input
                      type="text"
                      value={supDelivery}
                      onChange={(e) => setSupDelivery(e.target.value)}
                      placeholder="Jam kirim (mis. 05:00 WIB)"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                    Prioritas (1 tertinggi)
                    <input
                      type="number"
                      min="1"
                      value={supPriority}
                      onChange={(e) => setSupPriority(e.target.value)}
                      placeholder="Prioritas (1 = tertinggi)"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                    Status koneksi
                    <select
                      value={supApiStatus}
                      onChange={(e) =>
                        setSupApiStatus(e.target.value as SupplierApiStatus)
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    >
                      <option value="online">API Online</option>
                      <option value="offline">API Offline</option>
                      <option value="degraded">API Degraded</option>
                    </select>
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={submitting || !supabaseConfigured}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Simpan Pemasok
                </button>
              </form>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-base font-semibold text-slate-900">
                Tambah / Perbarui Katalog Harga &amp; Stok
              </h3>
              <form onSubmit={handleUpsertCatalog} className="mt-3 space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                    Pemasok
                    <select
                      value={catSupId}
                      onChange={(e) => setCatSupId(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    >
                      <option value="">-- Pemasok --</option>
                      {(data?.suppliers ?? []).map((sup) => (
                        <option key={sup.id} value={sup.id}>
                          {sup.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                    Bahan baku
                    <select
                      value={catIngId}
                      onChange={(e) => setCatIngId(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    >
                      <option value="">-- Bahan baku --</option>
                      {ingredients.map((ing) => (
                        <option key={ing.id} value={ing.id}>
                          {ing.name} ({ing.unit})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                    Harga satuan (Rp)
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={catPrice}
                      onChange={(e) => setCatPrice(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                    Stok tersedia
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={catStock}
                      onChange={(e) => setCatStock(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={catPrimary}
                      onChange={(e) => setCatPrimary(e.target.checked)}
                    />
                    Pemasok Utama
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={catAvailable}
                      onChange={(e) => setCatAvailable(e.target.checked)}
                    />
                    Produk Tersedia
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={submitting || !supabaseConfigured}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Simpan Katalog
                </button>
              </form>
            </div>
          </div>

          {/* Simulator Pemilihan Pemasok Cadangan */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-base font-semibold text-slate-900">
              Simulasi pemilihan pemasok cadangan
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                Bahan baku
                <select
                  value={fbIngId}
                  onChange={(e) => setFbIngId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="">-- Pilih bahan baku --</option>
                  {ingredients.map((ing) => (
                    <option key={ing.id} value={ing.id}>
                      {ing.name} ({ing.unit})
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                Jumlah yang dibutuhkan
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={fbQty}
                  onChange={(e) => setFbQty(e.target.value)}
                  placeholder="Jumlah kebutuhan bersih"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
            </div>

            {fallbackResult && (
              <div
                className={`mt-4 rounded-lg border p-4 text-xs ${
                  fallbackResult.status === 'fallback_selected'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : fallbackResult.status === 'no_supplier_available'
                      ? 'border-rose-200 bg-rose-50 text-rose-900'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold">
                  {fallbackResult.status === 'fallback_selected' ? (
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                  ) : fallbackResult.status === 'no_supplier_available' ? (
                    <ShieldAlert className="h-4 w-4 text-rose-600" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  )}
                  <span>{fallbackResult.reason}</span>
                </div>
                {fallbackResult.selectedSupplier && (
                  <p className="mt-2">
                    Terpilih:{' '}
                    <strong>
                      {fallbackResult.selectedSupplier.supplierName}
                    </strong>{' '}
                    ({formatRupiah(fallbackResult.selectedSupplier.unitPrice)}/
                    {fallbackResult.unit}) • Estimasi total:{' '}
                    <strong>
                      {formatRupiah(
                        fallbackResult.selectedSupplier.estimatedTotalCost,
                      )}
                    </strong>
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Daftar Pemasok & Tombol Toggle API */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-base font-semibold text-slate-900">
              Daftar Pemasok ({data?.suppliers.length ?? 0})
            </h3>
            {(data?.suppliers ?? []).length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                Belum ada pemasok terdaftar.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {data?.suppliers.map((sup) => (
                  <div
                    key={sup.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {sup.name} (Prioritas #{sup.priority_rank})
                      </p>
                      <p className="text-slate-500">
                        {sup.estimated_delivery_time || 'Jam kirim belum diisi'} •{' '}
                        {sup.contact_phone || 'Kontak belum diisi'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {(['online', 'offline', 'degraded'] as const).map(
                        (st) => (
                          <button
                            key={st}
                            type="button"
                            disabled={submitting || sup.api_status === st}
                            onClick={() =>
                              void handleSupplierStatusChange(sup.id, st)
                            }
                            className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                              sup.api_status === st
                                ? st === 'online'
                                  ? 'bg-emerald-600 text-white'
                                  : st === 'offline'
                                    ? 'bg-rose-600 text-white'
                                    : 'bg-amber-500 text-white'
                                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {st}
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {(data?.catalogItems ?? []).length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <h4 className="text-xs font-semibold text-slate-700">
                  Isi Katalog ({data?.catalogItems.length})
                </h4>
                <div className="mt-2 space-y-1.5 text-xs">
                  {data?.catalogItems.map((cat) => (
                    <div
                      key={cat.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-100 px-2.5 py-1.5"
                    >
                      <span>
                        <strong>
                          {supplierMap.get(cat.supplier_id)?.name ??
                            cat.supplier_id}
                        </strong>{' '}
                        —{' '}
                        {ingredientMap.get(cat.ingredient_id)?.name ??
                          cat.ingredient_id}{' '}
                        {cat.is_primary ? '(Utama)' : '(Cadangan)'}
                      </span>
                      <span>
                        {formatRupiah(cat.unit_price)} • Stok:{' '}
                        {cat.available_stock}{' '}
                        {ingredientMap.get(cat.ingredient_id)?.unit ?? ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== 3. FILTER ANOMALI PESANAN ==================== */}
      {section === 'anomaly' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-base font-semibold text-slate-900">
              Catat Transaksi Penjualan
            </h3>
            <form onSubmit={handleCreateTransaction} className="mt-3 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                  Tanggal penjualan
                  <input
                    type="date"
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </label>
                <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                  Jumlah porsi
                  <input
                    type="number"
                    min="1"
                    value={txPortions}
                    onChange={(e) => setTxPortions(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                  Menu
                  <select
                    value={txMenuId}
                    onChange={(e) => setTxMenuId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="">-- Menu (opsional) --</option>
                    {menus.map((menu) => (
                      <option key={menu.id} value={menu.id}>
                        {menu.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                  Jenis pesanan
                  <select
                    value={txType}
                    onChange={(e) => setTxType(e.target.value as SalesOrderType)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="regular">Regular</option>
                    <option value="catering">Katering</option>
                    <option value="event">Acara / Event</option>
                    <option value="bulk">Pesanan Besar (Bulk)</option>
                  </select>
                </label>
              </div>
              <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                Pelanggan atau acara (opsional)
                <input
                  type="text"
                  value={txLabel}
                  onChange={(e) => setTxLabel(e.target.value)}
                  placeholder="Label pelanggan/acara (opsional)"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={txIsAnomaly}
                  onChange={(e) => setTxIsAnomaly(e.target.checked)}
                />
                Tandai manual sebagai anomali
              </label>
              <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                Alasan pengecualian (opsional)
                <input
                  type="text"
                  value={txReason}
                  onChange={(e) => setTxReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <button
                type="submit"
                disabled={submitting || !supabaseConfigured}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Simpan Transaksi
              </button>
            </form>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-base font-semibold text-slate-900">
              Hasil Filter Anomali Pesanan Besar
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-slate-500">Rata-rata Kotor (Semua)</p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {data?.evaluations.bulkOrderAnalysis.averageRawPortions ?? 0}{' '}
                  porsi
                </p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                <p className="text-emerald-700">Rata-rata Bersih (Reguler)</p>
                <p className="mt-1 text-lg font-bold text-emerald-900">
                  {data?.evaluations.bulkOrderAnalysis.averageCleanPortions ?? 0}{' '}
                  porsi
                </p>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <h4 className="font-semibold text-rose-700">
                Dikecualikan dari Prediksi (
                {data?.evaluations.bulkOrderAnalysis.excludedAnomalies.length ??
                  0}
                )
              </h4>
              {(
                data?.evaluations.bulkOrderAnalysis.excludedAnomalies ?? []
              ).map((tx) => (
                <div
                  key={tx.id}
                  className="rounded-lg border border-rose-200 bg-rose-50 p-2.5"
                >
                  <div className="flex justify-between font-semibold text-rose-900">
                    <span>
                      {tx.order_date} • {tx.order_type}
                      {tx.menu_id && menuMap.get(tx.menu_id)
                        ? ` (${menuMap.get(tx.menu_id)?.name})`
                        : ''}
                    </span>
                    <span>{tx.portions} porsi</span>
                  </div>
                  <p className="mt-0.5 text-rose-700">{tx.exclusionReason}</p>
                </div>
              ))}
            </div>

            <div className="space-y-2 text-xs">
              <h4 className="font-semibold text-emerald-700">
                Masuk Prediksi Harian (
                {data?.evaluations.bulkOrderAnalysis.regularOrders.length ?? 0})
              </h4>
              {(data?.evaluations.bulkOrderAnalysis.regularOrders ?? []).map(
                (tx) => (
                  <div
                    key={tx.id}
                    className="flex justify-between rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2"
                  >
                    <span>
                      {tx.order_date}
                      {tx.customer_label ? ` • ${tx.customer_label}` : ''}
                    </span>
                    <span className="font-semibold">{tx.portions} porsi</span>
                  </div>
                ),
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 4. TIERED REMINDERS ==================== */}
      {section === 'reminders' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Buat Draf Purchase Order (PO)
              </h3>
              <form onSubmit={handleCreateDraftPo} className="mt-3 space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                    Nomor pesanan
                    <input
                      type="text"
                      value={poRef}
                      onChange={(e) => setPoRef(e.target.value)}
                      placeholder="No. referensi PO"
                      required
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                    Estimasi total (Rp)
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={poAmount}
                      onChange={(e) => setPoAmount(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </label>
                </div>
                <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                  Tanggal target
                  <input
                    type="date"
                    value={poTargetDate}
                    onChange={(e) => setPoTargetDate(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </label>
                <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                  Catatan (opsional)
                  <input
                    type="text"
                    value={poNotes}
                    onChange={(e) => setPoNotes(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </label>
                <button
                  type="submit"
                  disabled={submitting || !supabaseConfigured}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Buat Draf PO
                </button>
              </form>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Clock className="h-4 w-4 text-amber-600" />
                Kontrol Evaluasi Pengingat (21.00 &amp; 22.00 WIB)
              </h3>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                  Waktu simulasi (WIB)
                  <input
                    type="text"
                    value={simTimeWib}
                    onChange={(e) => setSimTimeWib(e.target.value)}
                    placeholder="Simulasi HH:mm (mis. 21:00)"
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                  />
                </label>
                {(['20:59', '21:00', '22:00'] as const).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setSimTimeWib(preset)}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
                  >
                    {preset} WIB
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setSimTimeWib('')}
                  className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-500 hover:bg-slate-50"
                >
                  Jam Aktual
                </button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <label className="flex min-w-0 flex-col justify-between gap-1 text-xs font-medium text-slate-700">
                  Kirim melalui
                  <select
                    value={reminderChannel}
                    onChange={(e) =>
                      setReminderChannel(e.target.value as ReminderChannel)
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                  >
                    <option value="dashboard">Channel: Dashboard</option>
                    <option value="whatsapp">Channel: WhatsApp</option>
                  </select>
                </label>
                <button
                  type="button"
                  disabled={submitting || !supabaseConfigured}
                  onClick={() => void handleTriggerReminders()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  <Bell className="h-3.5 w-3.5" />
                  Kirim &amp; Simpan Pengingat ({liveReminderPreview.actions.length})
                </button>
              </div>

              {liveReminderPreview.actions.length > 0 && (
                <div className="mt-3 space-y-2">
                  {liveReminderPreview.actions.map((action) => (
                    <div
                      key={`${action.draftPoId}-${action.stage}`}
                      className={`rounded-lg border p-2.5 text-xs ${
                        action.urgency === 'urgent'
                          ? 'border-rose-200 bg-rose-50 text-rose-800'
                          : 'border-amber-200 bg-amber-50 text-amber-800'
                      }`}
                    >
                      {action.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-base font-semibold text-slate-900">
              Daftar Draf PO ({data?.draftPurchaseOrders.length ?? 0})
            </h3>
            <div className="space-y-2">
              {(data?.draftPurchaseOrders ?? []).map((po) => (
                <div
                  key={po.id}
                  className="rounded-lg border border-slate-200 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {po.po_reference} — {formatRupiah(po.total_estimated_amount)}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                      {po.status} • Tahap {po.reminder_stage}/2
                    </span>
                  </div>
                  <p className="mt-1 text-slate-500">
                    Target: {po.target_date}
                    {po.notes ? ` • ${po.notes}` : ''}
                  </p>
                  {po.status === 'pending_approval' && (
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleDraftPoStatus(po.id, 'approved')}
                        className="rounded bg-emerald-600 px-2.5 py-1 text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        Setujui
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleDraftPoStatus(po.id, 'revised')}
                        className="rounded bg-amber-500 px-2.5 py-1 text-white hover:bg-amber-600 disabled:opacity-50"
                      >
                        Revisi
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleDraftPoStatus(po.id, 'rejected')}
                        className="rounded bg-rose-600 px-2.5 py-1 text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        Tolak
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="border-t border-slate-100 pt-4">
              <h4 className="text-xs font-semibold text-slate-700">
                Log Pengingat Terkirim ({data?.poReminders.length ?? 0})
              </h4>
              <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto text-xs">
                {(data?.poReminders ?? []).map((rem, idx) => (
                  <div
                    key={rem.id ?? `${rem.draft_po_id}-${rem.stage}-${idx}`}
                    className="rounded border border-slate-100 bg-slate-50 p-2"
                  >
                    <p className="font-medium text-slate-800">
                      Tahap {rem.stage} ({rem.scheduled_label}) • {rem.channel}
                    </p>
                    <p className="text-slate-600">{rem.message}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
