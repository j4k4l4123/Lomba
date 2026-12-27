import { z } from 'zod';
import { getTodayIsoDate, round3 } from '@/lib/domain/inventory-audit';
import {
  enrichSupplierReturns,
  generateReturnNumber,
  summarizeSupplierReturns,
} from '@/lib/domain/supplier-returns';
import type {
  Supplier,
  SupplierReturn,
  SupplierReturnItem,
} from '@/lib/domain/types';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const returnItemSchema = z.object({
  item_category: z.enum(['bahan', 'barang', 'alat']),
  ingredient_id: z.string().uuid().optional().nullable(),
  inventory_batch_id: z.string().uuid().optional().nullable(),
  item_name: z.string().trim().min(1, 'Nama item retur wajib diisi').max(150),
  unit: z.string().trim().min(1, 'Satuan item wajib diisi').max(30),
  quantity: z.coerce
    .number()
    .positive('Jumlah item retur harus lebih dari 0'),
  unit_price: z.coerce
    .number()
    .min(0, 'Harga satuan tidak boleh negatif')
    .default(0),
  reason: z.enum([
    'rusak',
    'kedaluwarsa',
    'hampir_basi',
    'tidak_sesuai',
    'kelebihan_kirim',
    'cacat_produksi',
    'lainnya',
  ]),
  condition_notes: z.string().trim().max(250).optional().nullable(),
  deduct_from_batch: z.boolean().default(false),
});

const createReturnSchema = z.object({
  supplier_id: z.string().uuid('Supplier wajib dipilih'),
  return_date: z
    .string()
    .regex(isoDateRegex, 'Format tanggal retur harus YYYY-MM-DD')
    .optional(),
  status: z.enum(['draft', 'diajukan']).default('diajukan'),
  resolution_type: z
    .enum(['penggantian_barang', 'potong_tagihan', 'refund_dana'])
    .default('penggantian_barang'),
  notes: z.string().trim().max(400).optional().nullable(),
  items: z
    .array(returnItemSchema)
    .min(1, 'Minimal harus ada 1 item barang/bahan/alat yang diretur'),
});

export async function GET() {
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  const [returnsRes, itemsRes, suppliersRes] = await Promise.all([
    supabase
      .from('supplier_returns')
      .select('*')
      .order('return_date', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('supplier_return_items')
      .select('*')
      .order('created_at', { ascending: true }),
    supabase.from('suppliers').select('*').order('name', { ascending: true }),
  ]);

  if (returnsRes.error) return apiError(returnsRes.error.message, 500);
  if (itemsRes.error) return apiError(itemsRes.error.message, 500);
  if (suppliersRes.error) return apiError(suppliersRes.error.message, 500);

  const enriched = enrichSupplierReturns(
    (returnsRes.data ?? []) as SupplierReturn[],
    (itemsRes.data ?? []) as SupplierReturnItem[],
    (suppliersRes.data ?? []) as Supplier[],
  );

  return apiOk({
    items: enriched,
    summary: summarizeSupplierReturns(enriched),
  });
}

export async function POST(request: Request) {
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Payload JSON tidak valid', 400);
  }

  const parsed = createReturnSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Input retur tidak valid',
      400,
    );
  }

  const returnDate = parsed.data.return_date ?? getTodayIsoDate();

  // Validasi ketersediaan stok batch jika ada item yang mengurangi batch gudang
  const batchDeductions = new Map<string, number>();
  for (const item of parsed.data.items) {
    if (item.inventory_batch_id && item.deduct_from_batch) {
      const prev = batchDeductions.get(item.inventory_batch_id) ?? 0;
      batchDeductions.set(item.inventory_batch_id, round3(prev + item.quantity));
    }
  }

  const batchRecords = new Map<string, number>();
  if (batchDeductions.size > 0) {
    const batchIds = Array.from(batchDeductions.keys());
    const { data: batchesData, error: batchesError } = await supabase
      .from('inventory_batches')
      .select('id, quantity')
      .in('id', batchIds);

    if (batchesError) {
      return apiError(batchesError.message, 500);
    }

    for (const row of batchesData ?? []) {
      batchRecords.set(row.id as string, Number(row.quantity));
    }

    for (const [batchId, requestedQty] of batchDeductions.entries()) {
      const availableQty = batchRecords.get(batchId);
      if (availableQty === undefined) {
        return apiError(
          'Batch gudang yang dipilih sudah tidak tersedia.',
          404,
        );
      }
      if (requestedQty > availableQty) {
        return apiError(
          `Jumlah retur (${requestedQty}) melebihi stok batch gudang (${availableQty}).`,
          400,
        );
      }
    }
  }

  // Generate nomor retur berurutan untuk tanggal tersebut
  const dateCompact = returnDate.replaceAll('-', '');
  const { data: existingNums, error: numError } = await supabase
    .from('supplier_returns')
    .select('return_number')
    .like('return_number', `RTR-${dateCompact}-%`);

  if (numError) {
    return apiError(numError.message, 500);
  }

  const returnNumber = generateReturnNumber(
    returnDate,
    (existingNums ?? []).map((r) => String(r.return_number)),
  );

  const { data: createdReturn, error: returnError } = await supabase
    .from('supplier_returns')
    .insert({
      return_number: returnNumber,
      supplier_id: parsed.data.supplier_id,
      return_date: returnDate,
      status: parsed.data.status,
      resolution_type: parsed.data.resolution_type,
      notes: parsed.data.notes || null,
    })
    .select('*')
    .single();

  if (returnError) {
    return apiError(returnError.message, 500);
  }

  const itemsPayload = parsed.data.items.map((item) => ({
    return_id: createdReturn.id,
    item_category: item.item_category,
    ingredient_id: item.ingredient_id || null,
    inventory_batch_id: item.inventory_batch_id || null,
    item_name: item.item_name,
    unit: item.unit,
    quantity: item.quantity,
    unit_price: item.unit_price,
    reason: item.reason,
    condition_notes: item.condition_notes || null,
    deducted_from_batch: Boolean(
      item.inventory_batch_id && item.deduct_from_batch,
    ),
  }));

  const { data: createdItems, error: itemsError } = await supabase
    .from('supplier_return_items')
    .insert(itemsPayload)
    .select('*');

  if (itemsError) {
    await supabase
      .from('supplier_returns')
      .delete()
      .eq('id', createdReturn.id);
    return apiError(itemsError.message, 500);
  }

  // Kurangi stok batch gudang yang diretur
  for (const [batchId, deductQty] of batchDeductions.entries()) {
    const currentQty = batchRecords.get(batchId) ?? 0;
    const remaining = round3(currentQty - deductQty);

    if (remaining <= 0) {
      await supabase.from('inventory_batches').delete().eq('id', batchId);
    } else {
      await supabase
        .from('inventory_batches')
        .update({ quantity: remaining })
        .eq('id', batchId);
    }
  }

  const { data: supplierRow } = await supabase
    .from('suppliers')
    .select('*')
    .eq('id', parsed.data.supplier_id)
    .maybeSingle();

  const [enriched] = enrichSupplierReturns(
    [createdReturn as SupplierReturn],
    (createdItems ?? []) as SupplierReturnItem[],
    supplierRow ? [supplierRow as Supplier] : [],
  );

  return apiOk(enriched, 201);
}
