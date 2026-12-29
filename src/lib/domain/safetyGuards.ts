import { diffCalendarDays, getTodayIsoDate, round3 } from './inventory-audit';

export const DEFAULT_PRICE_SPIKE_THRESHOLD_PERCENT = 15;
export const DEFAULT_PRICE_HISTORY_WINDOW_DAYS = 7;
export const DEFAULT_ANOMALY_MULTIPLIER = 3;
export const DEFAULT_MIN_SAMPLES_FOR_AUTO_ANOMALY = 3;
export const FIRST_REMINDER_MINUTES_WIB = 21 * 60; // 21:00 WIB
export const SECOND_REMINDER_MINUTES_WIB = 22 * 60; // 22:00 WIB
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export type SupplierApiStatus = 'online' | 'offline' | 'degraded';
export type SalesOrderType = 'regular' | 'catering' | 'event' | 'bulk';
export type DraftPoStatus =
  | 'pending_approval'
  | 'approved'
  | 'revised'
  | 'rejected'
  | 'expired';
export type ReminderStage = 0 | 1 | 2;
export type TriggeredReminderStage = 1 | 2;
export type ReminderChannel = 'dashboard' | 'whatsapp';

export interface Supplier {
  id: string;
  name: string;
  contact_phone?: string | null;
  estimated_delivery_time?: string | null;
  priority_rank: number;
  api_status: SupplierApiStatus;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface SupplierCatalogItem {
  id: string;
  supplier_id: string;
  ingredient_id: string;
  unit_price: number;
  available_stock: number;
  is_primary: boolean;
  is_available: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface IngredientPriceHistory {
  id: string;
  ingredient_id: string;
  supplier_id?: string | null;
  unit_price: number;
  recorded_at: string; // YYYY-MM-DD
  created_at?: string;
}

export interface SalesTransaction {
  id: string;
  menu_id?: string | null;
  order_date: string; // YYYY-MM-DD
  portions: number;
  order_type: SalesOrderType;
  customer_label?: string | null;
  is_anomaly: boolean;
  anomaly_reason?: string | null;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface DraftPurchaseOrder {
  id: string;
  po_reference: string;
  status: DraftPoStatus;
  total_estimated_amount: number;
  target_date: string; // YYYY-MM-DD
  reminder_stage: ReminderStage;
  supplier_id?: string | null;
  supplier_name?: string | null;
  supplier_phone?: string | null;
  requested_by?: string | null;
  reviewed_by?: string | null;
  review_note?: string | null;
  review_alerts?: string[];
  reviewed_at?: string | null;
  revision_of?: string | null;
  items?: {
    ingredient_id: string;
    name: string;
    unit: string;
    quantity: number;
    unit_price: number;
    subtotal: number;
  }[];
  notes?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface PoReminderRecord {
  id?: string;
  draft_po_id: string;
  stage: TriggeredReminderStage;
  scheduled_label: string;
  channel: ReminderChannel;
  message: string;
  triggered_at?: string;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatRupiah(amount: number): string {
  return `Rp${new Intl.NumberFormat('id-ID').format(Math.round(amount))}`;
}

// ============================================================
// 1. Peringatan Lonjakan Harga (Price Spike Alert > 15%)
// ============================================================

export interface PriceSpikeInput {
  ingredientId: string;
  ingredientName: string;
  unit: string;
  currentUnitPrice: number;
  priceHistory: readonly IngredientPriceHistory[];
  referenceDate?: string;
  windowDays?: number;
  thresholdPercent?: number;
}

export type PriceSpikeStatus = 'no_history' | 'normal' | 'spike_alert';

export interface PriceSpikeResult {
  ingredientId: string;
  ingredientName: string;
  unit: string;
  currentUnitPrice: number;
  weeklyAveragePrice: number | null;
  historyCount: number;
  priceDifference: number;
  changePercent: number;
  thresholdPercent: number;
  isPriceSpike: boolean;
  status: PriceSpikeStatus;
  message: string;
}

export function detectPriceSpike(input: PriceSpikeInput): PriceSpikeResult {
  const referenceDate = input.referenceDate ?? getTodayIsoDate();
  const windowDays = input.windowDays ?? DEFAULT_PRICE_HISTORY_WINDOW_DAYS;
  const thresholdPercent =
    input.thresholdPercent ?? DEFAULT_PRICE_SPIKE_THRESHOLD_PERCENT;
  const currentUnitPrice = Number(input.currentUnitPrice);

  const relevantPrices = input.priceHistory
    .filter((entry) => {
      if (entry.ingredient_id !== input.ingredientId) return false;
      const daysAgo = diffCalendarDays(referenceDate, entry.recorded_at);
      return daysAgo >= 1 && daysAgo <= windowDays;
    })
    .map((entry) => Number(entry.unit_price))
    .filter((price) => Number.isFinite(price) && price >= 0);

  if (relevantPrices.length === 0) {
    return {
      ingredientId: input.ingredientId,
      ingredientName: input.ingredientName,
      unit: input.unit,
      currentUnitPrice,
      weeklyAveragePrice: null,
      historyCount: 0,
      priceDifference: 0,
      changePercent: 0,
      thresholdPercent,
      isPriceSpike: false,
      status: 'no_history',
      message: `Belum ada riwayat harga ${windowDays} hari terakhir untuk ${input.ingredientName}.`,
    };
  }

  const sum = relevantPrices.reduce((acc, price) => acc + price, 0);
  const weeklyAveragePrice = round2(sum / relevantPrices.length);

  if (weeklyAveragePrice <= 0) {
    return {
      ingredientId: input.ingredientId,
      ingredientName: input.ingredientName,
      unit: input.unit,
      currentUnitPrice,
      weeklyAveragePrice,
      historyCount: relevantPrices.length,
      priceDifference: round2(currentUnitPrice),
      changePercent: 0,
      thresholdPercent,
      isPriceSpike: false,
      status: 'no_history',
      message: `Rata-rata harga acuan ${input.ingredientName} bernilai 0 sehingga persentase kenaikan tidak dapat dihitung.`,
    };
  }

  const priceDifference = round2(currentUnitPrice - weeklyAveragePrice);
  const changePercent = round2(
    ((currentUnitPrice - weeklyAveragePrice) / weeklyAveragePrice) * 100,
  );
  const isPriceSpike = currentUnitPrice * 100 > weeklyAveragePrice * (100 + thresholdPercent);

  const sign = changePercent > 0 ? '+' : '';
  const message = isPriceSpike
    ? `Peringatan lonjakan harga ${input.ingredientName}: ${formatRupiah(currentUnitPrice)}/${input.unit} vs rata-rata ${windowDays} hari ${formatRupiah(weeklyAveragePrice)}/${input.unit} (${sign}${changePercent}%, melewati batas ${thresholdPercent}%).`
    : `Harga ${input.ingredientName} normal: ${formatRupiah(currentUnitPrice)}/${input.unit} vs rata-rata ${windowDays} hari ${formatRupiah(weeklyAveragePrice)}/${input.unit} (${sign}${changePercent}%).`;

  return {
    ingredientId: input.ingredientId,
    ingredientName: input.ingredientName,
    unit: input.unit,
    currentUnitPrice,
    weeklyAveragePrice,
    historyCount: relevantPrices.length,
    priceDifference,
    changePercent,
    thresholdPercent,
    isPriceSpike,
    status: isPriceSpike ? 'spike_alert' : 'normal',
    message,
  };
}

// ============================================================
// 2. Pemasok Cadangan Otomatis (Fallback Supplier Switching)
// ============================================================

export interface FallbackSupplierInput {
  ingredientId: string;
  ingredientName: string;
  unit: string;
  requiredQuantity: number;
  suppliers: readonly Supplier[];
  catalogItems: readonly SupplierCatalogItem[];
}

export interface SkippedSupplierDetail {
  supplierId: string;
  supplierName: string;
  isPrimary: boolean;
  reason: string;
}

export interface SelectedSupplierDetail {
  supplierId: string;
  supplierName: string;
  isPrimary: boolean;
  unitPrice: number;
  availableStock: number;
  estimatedTotalCost: number;
  estimatedDeliveryTime: string | null;
}

export type FallbackResolutionStatus =
  | 'not_needed'
  | 'primary_selected'
  | 'fallback_selected'
  | 'no_supplier_available';

export interface FallbackSupplierResult {
  ingredientId: string;
  ingredientName: string;
  unit: string;
  requiredQuantity: number;
  status: FallbackResolutionStatus;
  didFallback: boolean;
  selectedSupplier: SelectedSupplierDetail | null;
  skippedSuppliers: SkippedSupplierDetail[];
  reason: string;
}

export function resolveSupplierWithFallback(
  input: FallbackSupplierInput,
): FallbackSupplierResult {
  const requiredQuantity = round3(Number(input.requiredQuantity));

  if (requiredQuantity <= 0) {
    return {
      ingredientId: input.ingredientId,
      ingredientName: input.ingredientName,
      unit: input.unit,
      requiredQuantity: 0,
      status: 'not_needed',
      didFallback: false,
      selectedSupplier: null,
      skippedSuppliers: [],
      reason: `Tidak perlu pembelian ${input.ingredientName} (kebutuhan bersih 0 ${input.unit}).`,
    };
  }

  const supplierMap = new Map<string, Supplier>(
    input.suppliers.map((s) => [s.id, s]),
  );

  const candidates = input.catalogItems
    .filter((item) => item.ingredient_id === input.ingredientId)
    .map((item) => ({
      item,
      supplier: supplierMap.get(item.supplier_id),
    }))
    .filter(
      (entry): entry is { item: SupplierCatalogItem; supplier: Supplier } =>
        Boolean(entry.supplier),
    )
    .sort((a, b) => {
      if (a.item.is_primary !== b.item.is_primary) {
        return a.item.is_primary ? -1 : 1;
      }
      if (a.supplier.priority_rank !== b.supplier.priority_rank) {
        return a.supplier.priority_rank - b.supplier.priority_rank;
      }
      return Number(a.item.unit_price) - Number(b.item.unit_price);
    });

  const skippedSuppliers: SkippedSupplierDetail[] = [];

  for (const { item, supplier } of candidates) {
    const availableStock = round3(Number(item.available_stock));
    const unitPrice = round2(Number(item.unit_price));

    if (!supplier.is_active) {
      skippedSuppliers.push({
        supplierId: supplier.id,
        supplierName: supplier.name,
        isPrimary: item.is_primary,
        reason: 'Pemasok sedang tidak aktif',
      });
      continue;
    }

    if (supplier.api_status !== 'online') {
      skippedSuppliers.push({
        supplierId: supplier.id,
        supplierName: supplier.name,
        isPrimary: item.is_primary,
        reason: `API pemasok sedang ${supplier.api_status}`,
      });
      continue;
    }

    if (!item.is_available) {
      skippedSuppliers.push({
        supplierId: supplier.id,
        supplierName: supplier.name,
        isPrimary: item.is_primary,
        reason: 'Produk ditandai tidak tersedia di katalog',
      });
      continue;
    }

    if (availableStock <= 0) {
      skippedSuppliers.push({
        supplierId: supplier.id,
        supplierName: supplier.name,
        isPrimary: item.is_primary,
        reason: `Stok kosong (0 ${input.unit})`,
      });
      continue;
    }

    if (availableStock < requiredQuantity) {
      skippedSuppliers.push({
        supplierId: supplier.id,
        supplierName: supplier.name,
        isPrimary: item.is_primary,
        reason: `Stok tidak mencukupi (tersedia ${availableStock} ${input.unit}, butuh ${requiredQuantity} ${input.unit})`,
      });
      continue;
    }

    const didFallback = skippedSuppliers.length > 0;
    const selectedSupplier: SelectedSupplierDetail = {
      supplierId: supplier.id,
      supplierName: supplier.name,
      isPrimary: item.is_primary,
      unitPrice,
      availableStock,
      estimatedTotalCost: round2(requiredQuantity * unitPrice),
      estimatedDeliveryTime: supplier.estimated_delivery_time ?? null,
    };

    const skippedSummary = skippedSuppliers
      .map((s) => `${s.supplierName} (${s.reason})`)
      .join('; ');

    return {
      ingredientId: input.ingredientId,
      ingredientName: input.ingredientName,
      unit: input.unit,
      requiredQuantity,
      status: didFallback ? 'fallback_selected' : 'primary_selected',
      didFallback,
      selectedSupplier,
      skippedSuppliers,
      reason: didFallback
        ? `Dialihkan ke pemasok cadangan ${supplier.name} karena ${skippedSummary}.`
        : `Pemasok utama ${supplier.name} dipilih (stok ${availableStock} ${input.unit}).`,
    };
  }

  return {
    ingredientId: input.ingredientId,
    ingredientName: input.ingredientName,
    unit: input.unit,
    requiredQuantity,
    status: 'no_supplier_available',
    didFallback: false,
    selectedSupplier: null,
    skippedSuppliers,
    reason:
      candidates.length === 0
        ? `Belum ada pemasok terdaftar untuk ${input.ingredientName}.`
        : `Tidak ada pemasok yang memenuhi kebutuhan ${requiredQuantity} ${input.unit} ${input.ingredientName}.`,
  };
}

// ============================================================
// 3. Filter Anomali Pesanan Besar (Katering / Acara / Bulk)
// ============================================================

export interface ClassifiedSalesTransaction extends SalesTransaction {
  isExcluded: boolean;
  exclusionReason: string | null;
}

export interface BulkOrderFilterOptions {
  anomalyMultiplier?: number;
  minSamplesForAutoDetect?: number;
}

export interface BulkOrderFilterResult {
  regularOrders: ClassifiedSalesTransaction[];
  excludedAnomalies: ClassifiedSalesTransaction[];
  medianRegularPortions: number;
  autoThresholdPortions: number | null;
  totalRawPortions: number;
  totalCleanPortions: number;
  excludedPortions: number;
  averageRawPortions: number;
  averageCleanPortions: number;
}

function calculateMedian(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return round3((sorted[mid - 1] + sorted[mid]) / 2);
}

export function filterBulkOrderAnomalies(
  transactions: readonly SalesTransaction[],
  options: BulkOrderFilterOptions = {},
): BulkOrderFilterResult {
  const anomalyMultiplier =
    options.anomalyMultiplier ?? DEFAULT_ANOMALY_MULTIPLIER;
  const minSamplesForAutoDetect =
    options.minSamplesForAutoDetect ?? DEFAULT_MIN_SAMPLES_FOR_AUTO_ANOMALY;

  const excludedAnomalies: ClassifiedSalesTransaction[] = [];
  const candidateRegulars: SalesTransaction[] = [];

  for (const tx of transactions) {
    const normalized: SalesTransaction = {
      ...tx,
      portions: Number(tx.portions),
    };

    if (normalized.order_type !== 'regular') {
      excludedAnomalies.push({
        ...normalized,
        isExcluded: true,
        exclusionReason:
          normalized.anomaly_reason?.trim() ||
          `Jenis pesanan "${normalized.order_type}" dikecualikan dari rata-rata harian.`,
      });
      continue;
    }

    if (normalized.is_anomaly) {
      excludedAnomalies.push({
        ...normalized,
        isExcluded: true,
        exclusionReason:
          normalized.anomaly_reason?.trim() ||
          'Ditandai manual sebagai transaksi anomali.',
      });
      continue;
    }

    candidateRegulars.push(normalized);
  }

  const medianRegularPortions = calculateMedian(
    candidateRegulars.map((tx) => tx.portions),
  );
  const canAutoDetect =
    candidateRegulars.length >= minSamplesForAutoDetect &&
    medianRegularPortions > 0;
  const autoThresholdPortions = canAutoDetect
    ? round3(medianRegularPortions * anomalyMultiplier)
    : null;

  const regularOrders: ClassifiedSalesTransaction[] = [];

  for (const tx of candidateRegulars) {
    if (autoThresholdPortions !== null && tx.portions > autoThresholdPortions) {
      excludedAnomalies.push({
        ...tx,
        isExcluded: true,
        exclusionReason: `Anomali otomatis: ${tx.portions} porsi melebihi ${anomalyMultiplier}× median reguler (${medianRegularPortions} porsi, batas ${autoThresholdPortions} porsi).`,
      });
    } else {
      regularOrders.push({
        ...tx,
        isExcluded: false,
        exclusionReason: null,
      });
    }
  }

  const totalRawPortions = round3(
    transactions.reduce((sum, tx) => sum + Number(tx.portions), 0),
  );
  const totalCleanPortions = round3(
    regularOrders.reduce((sum, tx) => sum + tx.portions, 0),
  );
  const excludedPortions = round3(totalRawPortions - totalCleanPortions);

  return {
    regularOrders,
    excludedAnomalies,
    medianRegularPortions,
    autoThresholdPortions,
    totalRawPortions,
    totalCleanPortions,
    excludedPortions,
    averageRawPortions:
      transactions.length > 0
        ? round3(totalRawPortions / transactions.length)
        : 0,
    averageCleanPortions:
      regularOrders.length > 0
        ? round3(totalCleanPortions / regularOrders.length)
        : 0,
  };
}

// ============================================================
// 4. Pengingat Persetujuan Bertingkat (21.00 & 22.00 WIB)
// ============================================================

export interface WibTimeParts {
  hour: number;
  minute: number;
  totalMinutes: number;
  formatted: string;
}

export function getWibTimeParts(date: Date): WibTimeParts {
  const shifted = new Date(date.getTime() + WIB_OFFSET_MS);
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  return {
    hour,
    minute,
    totalMinutes: hour * 60 + minute,
    formatted: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} WIB`,
  };
}

function parseSimulatedTimeWib(value: string): WibTimeParts | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return {
    hour,
    minute,
    totalMinutes: hour * 60 + minute,
    formatted: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} WIB`,
  };
}

export interface TieredReminderInput {
  draftPurchaseOrders: readonly DraftPurchaseOrder[];
  existingReminders?: readonly Pick<PoReminderRecord, 'draft_po_id' | 'stage'>[];
  referenceTimestamp?: Date | string;
  simulatedTimeWib?: string; // opsional untuk demo juri, misal '21:00' atau '22:00'
  channel?: ReminderChannel;
}

export interface PendingReminderAction {
  draftPoId: string;
  poReference: string;
  stage: TriggeredReminderStage;
  scheduledLabel: '21:00 WIB' | '22:00 WIB';
  urgency: 'reminder' | 'urgent';
  channel: ReminderChannel;
  message: string;
}

export interface TieredReminderResult {
  evaluatedTimeWib: string;
  dueStage: ReminderStage;
  pendingApprovalCount: number;
  actions: PendingReminderAction[];
}

export function evaluateTieredReminders(
  input: TieredReminderInput,
): TieredReminderResult {
  const channel: ReminderChannel = input.channel ?? 'dashboard';
  const refDate =
    input.referenceTimestamp instanceof Date
      ? input.referenceTimestamp
      : input.referenceTimestamp
        ? new Date(input.referenceTimestamp)
        : new Date();

  const wibTime =
    (input.simulatedTimeWib
      ? parseSimulatedTimeWib(input.simulatedTimeWib)
      : null) ?? getWibTimeParts(refDate);

  let dueStage: ReminderStage = 0;
  if (wibTime.totalMinutes >= SECOND_REMINDER_MINUTES_WIB) {
    dueStage = 2;
  } else if (wibTime.totalMinutes >= FIRST_REMINDER_MINUTES_WIB) {
    dueStage = 1;
  }

  const sentKeys = new Set<string>(
    (input.existingReminders ?? []).map((r) => `${r.draft_po_id}:${r.stage}`),
  );

  const pendingOrders = input.draftPurchaseOrders.filter(
    (po) => po.status === 'pending_approval',
  );

  const actions: PendingReminderAction[] = [];

  if (dueStage === 1 || dueStage === 2) {
    for (const po of pendingOrders) {
      if (po.reminder_stage >= dueStage) continue;
      const key = `${po.id}:${dueStage}`;
      if (sentKeys.has(key)) continue;

      const scheduledLabel = dueStage === 2 ? '22:00 WIB' : '21:00 WIB';
      const urgency = dueStage === 2 ? 'urgent' : 'reminder';
      const amountLabel = formatRupiah(Number(po.total_estimated_amount));

      const message =
        dueStage === 2
          ? `[PENGINGAT TERAKHIR ${scheduledLabel}] Draf PO ${po.po_reference} (${amountLabel}) untuk ${po.target_date} belum disetujui. Segera proses agar batas kirim pagi pemasok tidak terlewat.`
          : `[Pengingat ${scheduledLabel}] Draf PO ${po.po_reference} (${amountLabel}) untuk ${po.target_date} masih menunggu persetujuan Anda.`;

      actions.push({
        draftPoId: po.id,
        poReference: po.po_reference,
        stage: dueStage,
        scheduledLabel,
        urgency,
        channel,
        message,
      });
    }
  }

  return {
    evaluatedTimeWib: wibTime.formatted,
    dueStage,
    pendingApprovalCount: pendingOrders.length,
    actions,
  };
}
