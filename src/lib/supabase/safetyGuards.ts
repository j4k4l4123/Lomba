import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  DraftPoStatus,
  DraftPurchaseOrder,
  IngredientPriceHistory,
  PendingReminderAction,
  PoReminderRecord,
  ReminderStage,
  SalesOrderType,
  SalesTransaction,
  Supplier,
  SupplierApiStatus,
  SupplierCatalogItem,
  TriggeredReminderStage,
} from '@/lib/domain/safetyGuards';
import { normalizeSupplierForSafety } from '@/lib/domain/supplier';

export class SafetyGuardStorageError extends Error {
  readonly status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = 'SafetyGuardStorageError';
    this.status = status;
  }
}

function toNumber(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

// ---------- Suppliers ----------

export async function listSuppliers(
  supabase: SupabaseClient,
): Promise<Supplier[]> {
  const { data, error } = await supabase
    .from('suppliers')
    .select('*')
    .order('priority_rank', { ascending: true })
    .order('name', { ascending: true });

  if (error) throw new Error(`Gagal memuat daftar pemasok: ${error.message}`);

  return (data ?? []).map((row) =>
    normalizeSupplierForSafety(row as Record<string, unknown>),
  );
}

export async function createSupplier(
  supabase: SupabaseClient,
  input: {
    name: string;
    contact_phone?: string | null;
    estimated_delivery_time?: string | null;
    priority_rank?: number;
    api_status?: SupplierApiStatus;
    is_active?: boolean;
  },
): Promise<Supplier> {
  const normalizedPhone = input.contact_phone?.trim() || null;

  const { data, error } = await supabase
    .from('suppliers')
    .insert({
      name: input.name.trim(),
      contact_phone: normalizedPhone,
      phone: normalizedPhone,
      estimated_delivery_time: input.estimated_delivery_time?.trim() || null,
      priority_rank: input.priority_rank ?? 1,
      api_status: input.api_status ?? 'online',
      is_active: input.is_active ?? true,
    })
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new SafetyGuardStorageError('Nama pemasok sudah terdaftar.', 409);
    }
    throw new SafetyGuardStorageError(
      `Gagal menambah pemasok: ${error.message}`,
      500,
    );
  }
  return normalizeSupplierForSafety(data as Record<string, unknown>);
}

// ---------- Supplier Catalog ----------

export async function listSupplierCatalog(
  supabase: SupabaseClient,
): Promise<SupplierCatalogItem[]> {
  const { data, error } = await supabase
    .from('supplier_catalog')
    .select('*')
    .order('is_primary', { ascending: false });

  if (error) throw new Error(`Gagal memuat katalog pemasok: ${error.message}`);

  return (data ?? []).map((row) => ({
    ...row,
    unit_price: toNumber(row.unit_price),
    available_stock: toNumber(row.available_stock),
  })) as SupplierCatalogItem[];
}

export async function upsertSupplierCatalogItem(
  supabase: SupabaseClient,
  input: {
    supplier_id: string;
    ingredient_id: string;
    unit_price: number;
    available_stock: number;
    is_primary?: boolean;
    is_available?: boolean;
  },
): Promise<SupplierCatalogItem> {
  const { data, error } = await supabase
    .from('supplier_catalog')
    .upsert(
      {
        supplier_id: input.supplier_id,
        ingredient_id: input.ingredient_id,
        unit_price: input.unit_price,
        available_stock: input.available_stock,
        is_primary: input.is_primary ?? false,
        is_available: input.is_available ?? true,
      },
      { onConflict: 'supplier_id,ingredient_id' },
    )
    .select('*')
    .single();

  if (error) throw new Error(`Gagal menyimpan katalog pemasok: ${error.message}`);

  return {
    ...data,
    unit_price: toNumber(data.unit_price),
    available_stock: toNumber(data.available_stock),
  } as SupplierCatalogItem;
}

// ---------- Ingredient Price History ----------

export async function listPriceHistory(
  supabase: SupabaseClient,
  ingredientId?: string,
): Promise<IngredientPriceHistory[]> {
  let query = supabase
    .from('ingredient_price_history')
    .select('*')
    .order('recorded_at', { ascending: false });

  if (ingredientId) {
    query = query.eq('ingredient_id', ingredientId);
  }

  const { data, error } = await query;
  if (error) throw new Error(`Gagal memuat riwayat harga: ${error.message}`);

  return (data ?? []).map((row) => ({
    ...row,
    unit_price: toNumber(row.unit_price),
  })) as IngredientPriceHistory[];
}

export async function recordPriceHistory(
  supabase: SupabaseClient,
  input: {
    ingredient_id: string;
    supplier_id?: string | null;
    unit_price: number;
    recorded_at: string;
  },
): Promise<IngredientPriceHistory> {
  const { data, error } = await supabase
    .from('ingredient_price_history')
    .insert({
      ingredient_id: input.ingredient_id,
      supplier_id: input.supplier_id ?? null,
      unit_price: input.unit_price,
      recorded_at: input.recorded_at,
    })
    .select('*')
    .single();

  if (error) throw new Error(`Gagal mencatat riwayat harga: ${error.message}`);

  return {
    ...data,
    unit_price: toNumber(data.unit_price),
  } as IngredientPriceHistory;
}

// ---------- Sales Transactions ----------

export async function listSalesTransactions(
  supabase: SupabaseClient,
): Promise<SalesTransaction[]> {
  const { data, error } = await supabase
    .from('sales_transactions')
    .select('*')
    .order('order_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) throw new Error(`Gagal memuat transaksi penjualan: ${error.message}`);

  return (data ?? []).map((row) => ({
    ...row,
    portions: toNumber(row.portions),
  })) as SalesTransaction[];
}

export async function createSalesTransaction(
  supabase: SupabaseClient,
  input: {
    menu_id?: string | null;
    order_date: string;
    portions: number;
    order_type?: SalesOrderType;
    customer_label?: string | null;
    is_anomaly?: boolean;
    anomaly_reason?: string | null;
    notes?: string | null;
  },
): Promise<SalesTransaction> {
  const { data, error } = await supabase
    .from('sales_transactions')
    .insert({
      menu_id: input.menu_id ?? null,
      order_date: input.order_date,
      portions: input.portions,
      order_type: input.order_type ?? 'regular',
      customer_label: input.customer_label?.trim() || null,
      is_anomaly: input.is_anomaly ?? false,
      anomaly_reason: input.anomaly_reason?.trim() || null,
      notes: input.notes?.trim() || null,
    })
    .select('*')
    .single();

  if (error) throw new Error(`Gagal menambah transaksi penjualan: ${error.message}`);

  return {
    ...data,
    portions: toNumber(data.portions),
  } as SalesTransaction;
}

// ---------- Draft Purchase Orders & Reminders ----------

export async function listDraftPurchaseOrders(
  supabase: SupabaseClient,
): Promise<DraftPurchaseOrder[]> {
  const { data, error } = await supabase
    .from('draft_purchase_orders')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw new Error(`Gagal memuat draf PO: ${error.message}`);

  return (data ?? []).map((row) => ({
    ...row,
    total_estimated_amount: toNumber(row.total_estimated_amount),
    reminder_stage: toNumber(row.reminder_stage) as ReminderStage,
  })) as DraftPurchaseOrder[];
}

export async function createDraftPurchaseOrder(
  supabase: SupabaseClient,
  input: {
    po_reference: string;
    total_estimated_amount: number;
    target_date: string;
    notes?: string | null;
  },
): Promise<DraftPurchaseOrder> {
  const { data, error } = await supabase
    .from('draft_purchase_orders')
    .insert({
      po_reference: input.po_reference.trim(),
      status: 'pending_approval',
      total_estimated_amount: input.total_estimated_amount,
      target_date: input.target_date,
      reminder_stage: 0,
      notes: input.notes?.trim() || null,
    })
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new SafetyGuardStorageError(
        'Nomor referensi draf PO sudah terdaftar.',
        409,
      );
    }
    throw new SafetyGuardStorageError(
      `Gagal membuat draf PO: ${error.message}`,
      500,
    );
  }

  return {
    ...data,
    total_estimated_amount: toNumber(data.total_estimated_amount),
    reminder_stage: toNumber(data.reminder_stage) as ReminderStage,
  } as DraftPurchaseOrder;
}

export async function updateDraftPoStatus(
  supabase: SupabaseClient,
  id: string,
  status: DraftPoStatus,
): Promise<DraftPurchaseOrder> {
  const { data, error } = await supabase
    .from('draft_purchase_orders')
    .update({ status })
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw new Error(`Gagal memperbarui status PO: ${error.message}`);

  return {
    ...data,
    total_estimated_amount: toNumber(data.total_estimated_amount),
    reminder_stage: toNumber(data.reminder_stage) as ReminderStage,
  } as DraftPurchaseOrder;
}

export async function listPoReminders(
  supabase: SupabaseClient,
): Promise<PoReminderRecord[]> {
  const { data, error } = await supabase
    .from('po_reminders')
    .select('*')
    .order('triggered_at', { ascending: false });

  if (error) throw new Error(`Gagal memuat log pengingat PO: ${error.message}`);

  return (data ?? []).map((row) => ({
    ...row,
    stage: toNumber(row.stage) as TriggeredReminderStage,
  })) as PoReminderRecord[];
}

export async function dispatchTriggeredReminders(
  supabase: SupabaseClient,
  actions: readonly PendingReminderAction[],
): Promise<PoReminderRecord[]> {
  const saved: PoReminderRecord[] = [];

  for (const action of actions) {
    const { data, error } = await supabase
      .from('po_reminders')
      .upsert(
        {
          draft_po_id: action.draftPoId,
          stage: action.stage,
          scheduled_label: action.scheduledLabel,
          channel: action.channel,
          message: action.message,
        },
        { onConflict: 'draft_po_id,stage', ignoreDuplicates: true },
      )
      .select('*');

    if (error) {
      throw new Error(
        `Gagal menyimpan pengingat untuk ${action.poReference}: ${error.message}`,
      );
    }

    const { error: updateErr } = await supabase
      .from('draft_purchase_orders')
      .update({ reminder_stage: action.stage })
      .eq('id', action.draftPoId)
      .lt('reminder_stage', action.stage);

    if (updateErr) {
      throw new Error(
        `Gagal memperbarui tahap pengingat PO ${action.poReference}: ${updateErr.message}`,
      );
    }

    if (data && data.length > 0) {
      saved.push({
        ...data[0],
        stage: toNumber(data[0].stage) as TriggeredReminderStage,
      } as PoReminderRecord);
    }
  }

  return saved;
}
