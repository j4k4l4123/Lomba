import { z } from 'zod';
import { localQuery, localStockEnabled } from '@/lib/stock/local';
import { getTodayIsoDate } from '@/lib/domain/inventory-audit';
import {
  detectPriceSpike,
  evaluateTieredReminders,
  filterBulkOrderAnomalies,
  resolveSupplierWithFallback,
} from '@/lib/domain/safetyGuards';
import { normalizeSupplierForSafety } from '@/lib/domain/supplier';
import type { Ingredient } from '@/lib/domain/types';
import {
  SafetyGuardStorageError,
  createDraftPurchaseOrder,
  createSalesTransaction,
  createSupplier,
  dispatchTriggeredReminders,
  listDraftPurchaseOrders,
  listPoReminders,
  listPriceHistory,
  listSalesTransactions,
  listSupplierCatalog,
  listSuppliers,
  recordPriceHistory,
  updateDraftPoStatus,
  upsertSupplierCatalogItem,
} from '@/lib/supabase/safetyGuards';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const timeWibRegex = /^([01]?\d|2[0-3]):[0-5]\d$/;

const safetyGuardActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create_supplier'),
    name: z.string().trim().min(1, 'Nama pemasok wajib diisi').max(150),
    contact_phone: z.string().trim().max(40).nullable().optional(),
    estimated_delivery_time: z.string().trim().max(120).nullable().optional(),
    priority_rank: z.coerce.number().int().min(1, 'Prioritas minimal 1').default(1),
    api_status: z.enum(['online', 'offline', 'degraded']).default('online'),
    is_active: z.boolean().default(true),
  }),
  z.object({
    action: z.literal('update_supplier_status'),
    supplier_id: z.string().uuid('ID pemasok tidak valid'),
    api_status: z.enum(['online', 'offline', 'degraded']),
    is_active: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('upsert_catalog_item'),
    supplier_id: z.string().uuid('ID pemasok tidak valid'),
    ingredient_id: z.string().uuid('ID bahan baku tidak valid'),
    unit_price: z.coerce.number().min(0, 'Harga satuan minimal 0'),
    available_stock: z.coerce.number().min(0, 'Stok tersedia minimal 0'),
    is_primary: z.boolean().default(false),
    is_available: z.boolean().default(true),
  }),
  z.object({
    action: z.literal('record_price_history'),
    ingredient_id: z.string().uuid('ID bahan baku tidak valid'),
    supplier_id: z.string().uuid('ID pemasok tidak valid').nullable().optional(),
    unit_price: z.coerce.number().min(0, 'Harga satuan minimal 0'),
    recorded_at: z.string().regex(isoDateRegex, 'Format tanggal harus YYYY-MM-DD'),
  }),
  z.object({
    action: z.literal('create_sales_transaction'),
    menu_id: z.string().uuid('ID menu tidak valid').nullable().optional(),
    order_date: z.iso.date('Tanggal transaksi tidak valid'),
    portions: z.coerce.number().int().min(1, 'Jumlah porsi minimal 1').max(2147483647),
    order_type: z.enum(['regular', 'catering', 'event', 'bulk']).default('regular'),
    customer_label: z.string().trim().nullable().optional(),
    is_anomaly: z.boolean().default(false),
    anomaly_reason: z.string().trim().nullable().optional(),
    notes: z.string().trim().nullable().optional(),
  }),
  z.object({
    action: z.literal('create_draft_po'),
    po_reference: z.string().trim().min(1, 'Nomor referensi PO wajib diisi'),
    total_estimated_amount: z.coerce.number().min(0, 'Estimasi total minimal 0'),
    target_date: z.string().regex(isoDateRegex, 'Format tanggal harus YYYY-MM-DD'),
    notes: z.string().trim().nullable().optional(),
  }),
  z.object({
    action: z.literal('update_draft_po_status'),
    id: z.string().uuid('ID draf PO tidak valid'),
    status: z.enum([
      'pending_approval',
      'approved',
      'revised',
      'rejected',
      'expired',
    ]),
  }),
  z.object({
    action: z.literal('trigger_reminders'),
    simulatedTimeWib: z
      .string()
      .regex(timeWibRegex, 'Format jam WIB harus HH:mm')
      .optional(),
    channel: z.enum(['dashboard', 'whatsapp']).default('dashboard'),
  }),
  z.object({
    action: z.literal('resolve_fallback'),
    ingredient_id: z.string().uuid('ID bahan baku tidak valid'),
    required_quantity: z.coerce.number().min(0, 'Jumlah kebutuhan minimal 0'),
  }),
]);

export async function GET(request: Request) {
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  const { searchParams } = new URL(request.url);
  const dateParam = searchParams.get('date');
  const referenceDate =
    dateParam && isoDateRegex.test(dateParam) ? dateParam : getTodayIsoDate();

  const timeParam = searchParams.get('simulatedTimeWib')?.trim() ?? '';
  const simulatedTimeWib =
    timeParam && timeWibRegex.test(timeParam) ? timeParam : undefined;

  try {
    const [
      ingredientsRes,
      suppliers,
      catalogItems,
      priceHistory,
      salesTransactions,
      draftPurchaseOrders,
      poReminders,
    ] = await Promise.all([
      supabase.from('ingredients').select('*').order('name', { ascending: true }),
      listSuppliers(supabase),
      listSupplierCatalog(supabase),
      listPriceHistory(supabase),
      listSalesTransactions(supabase),
      listDraftPurchaseOrders(supabase),
      listPoReminders(supabase),
    ]);

    if (ingredientsRes.error) {
      return apiError(ingredientsRes.error.message, 500);
    }

    const ingredients = (ingredientsRes.data ?? []) as Ingredient[];
    const ingredientMap = new Map(ingredients.map((ing) => [ing.id, ing]));
    const supplierMap = new Map(suppliers.map((sup) => [sup.id, sup]));

    const priceChecks = catalogItems
      .map((item) => {
        const ingredient = ingredientMap.get(item.ingredient_id);
        if (!ingredient) return null;
        const supplier = supplierMap.get(item.supplier_id);
        const result = detectPriceSpike({
          ingredientId: ingredient.id,
          ingredientName: ingredient.name,
          unit: ingredient.unit,
          currentUnitPrice: item.unit_price,
          priceHistory,
          referenceDate,
        });
        return {
          catalogItemId: item.id,
          supplierId: item.supplier_id,
          supplierName: supplier?.name ?? 'Pemasok tidak ditemukan',
          isPrimary: item.is_primary,
          ...result,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

    const bulkOrderAnalysis = filterBulkOrderAnomalies(salesTransactions);

    const reminderEvaluation = evaluateTieredReminders({
      draftPurchaseOrders,
      existingReminders: poReminders,
      simulatedTimeWib,
    });

    return apiOk({
      referenceDate,
      suppliers,
      catalogItems,
      priceHistory,
      salesTransactions,
      draftPurchaseOrders,
      poReminders,
      evaluations: {
        priceChecks,
        spikeAlertCount: priceChecks.filter((p) => p.isPriceSpike).length,
        bulkOrderAnalysis,
        reminderEvaluation,
      },
    });
  } catch (err) {
    return apiError(
      err instanceof Error ? err.message : 'Gagal memuat data fitur pengaman.',
      500,
    );
  }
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

  const parsed = safetyGuardActionSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? 'Input tidak valid', 400);
  }

  const payload = parsed.data;

  if (!supabase) {
    if (payload.action !== 'create_sales_transaction') return apiSupabaseNotConfigured();
    try {
      const [sale] = await localQuery(
        `insert into sales_transactions(menu_id,order_date,portions,order_type,is_anomaly,customer_label,anomaly_reason,notes)
         values($1,$2,$3,$4,$5,$6,$7,$8) returning to_jsonb(sales_transactions) as data`,
        [payload.menu_id ?? null, payload.order_date, payload.portions, payload.order_type, payload.is_anomaly,
          payload.customer_label || null, payload.anomaly_reason || null, payload.notes || null],
      );
      return apiOk(sale, 201);
    } catch {
      return apiError('Penjualan gagal disimpan. Periksa menu dan jumlah porsi.', 400);
    }
  }

  try {
    switch (payload.action) {
      case 'create_supplier': {
        const created = await createSupplier(supabase, payload);
        return apiOk(created, 201);
      }

      case 'update_supplier_status': {
        const updateFields: { api_status: string; is_active?: boolean } = {
          api_status: payload.api_status,
        };
        if (typeof payload.is_active === 'boolean') {
          updateFields.is_active = payload.is_active;
        }
        const { data, error } = await supabase
          .from('suppliers')
          .update(updateFields)
          .eq('id', payload.supplier_id)
          .select('*')
          .single();
        if (error) return apiError(error.message, 500);
        return apiOk(
          normalizeSupplierForSafety(data as Record<string, unknown>),
        );
      }

      case 'upsert_catalog_item': {
        const saved = await upsertSupplierCatalogItem(supabase, payload);
        return apiOk(saved, 201);
      }

      case 'record_price_history': {
        const created = await recordPriceHistory(supabase, payload);
        return apiOk(created, 201);
      }

      case 'create_sales_transaction': {
        const created = await createSalesTransaction(supabase, payload);
        return apiOk(created, 201);
      }

      case 'create_draft_po': {
        const created = await createDraftPurchaseOrder(supabase, payload);
        return apiOk(created, 201);
      }

      case 'update_draft_po_status': {
        const updated = await updateDraftPoStatus(
          supabase,
          payload.id,
          payload.status,
        );
        return apiOk(updated);
      }

      case 'trigger_reminders': {
        const [draftPurchaseOrders, poReminders] = await Promise.all([
          listDraftPurchaseOrders(supabase),
          listPoReminders(supabase),
        ]);
        const evaluation = evaluateTieredReminders({
          draftPurchaseOrders,
          existingReminders: poReminders,
          simulatedTimeWib: payload.simulatedTimeWib,
          channel: payload.channel,
        });
        const saved = await dispatchTriggeredReminders(
          supabase,
          evaluation.actions,
        );
        return apiOk({
          evaluation,
          savedCount: saved.length,
          saved,
        });
      }

      case 'resolve_fallback': {
        const [ingredientRes, suppliers, catalogItems] = await Promise.all([
          supabase
            .from('ingredients')
            .select('*')
            .eq('id', payload.ingredient_id)
            .single(),
          listSuppliers(supabase),
          listSupplierCatalog(supabase),
        ]);
        if (ingredientRes.error || !ingredientRes.data) {
          return apiError('Bahan baku tidak ditemukan.', 404);
        }
        const ingredient = ingredientRes.data as Ingredient;
        const result = resolveSupplierWithFallback({
          ingredientId: ingredient.id,
          ingredientName: ingredient.name,
          unit: ingredient.unit,
          requiredQuantity: payload.required_quantity,
          suppliers,
          catalogItems,
        });
        return apiOk(result);
      }
    }
  } catch (err) {
    if (err instanceof SafetyGuardStorageError) {
      return apiError(err.message, err.status);
    }
    return apiError(
      err instanceof Error ? err.message : 'Gagal memproses aksi fitur pengaman.',
      500,
    );
  }
}
