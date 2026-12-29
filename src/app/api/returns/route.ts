import { z } from 'zod';
import { stockQuantity, todayWib } from '@/lib/domain/stock';
import { localQuery, localStockEnabled } from '@/lib/stock/local';
import { expectedBalances, writeReturn } from '@/lib/supabase/returns';
import { normalizeSupplierForReturns } from '@/lib/domain/supplier';
import {
  enrichSupplierReturns,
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

const returnItemSchema = z.object({
  item_category: z.enum(['bahan', 'barang', 'alat']),
  ingredient_id: z.string().uuid().optional().nullable(),
  inventory_batch_id: z.string().uuid().optional().nullable(),
  item_name: z.string().trim().min(1, 'Nama item retur wajib diisi').max(150),
  unit: z.string().trim().min(1, 'Satuan item wajib diisi').max(30),
  quantity: z.preprocess(value => typeof value === 'string' ? Number(value) : value,
    stockQuantity.positive('Jumlah item retur harus lebih dari 0')),
  unit_price: z.coerce
    .number()
    .min(0, 'Harga satuan tidak boleh negatif')
    .max(999999999999.99)
    .refine(value => Math.round(value * 100) / 100 === value, 'Harga maksimal dua angka desimal.')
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
}).refine(item => {
  if (item.item_category !== 'bahan' && (item.ingredient_id || item.inventory_batch_id)) return false;
  if (item.deduct_from_batch && !item.inventory_batch_id) return false;
  return !item.inventory_batch_id || !!item.ingredient_id;
}, 'Pilih bahan dan batch yang sesuai untuk mengurangi stok.');

const createReturnSchema = z.object({
  supplier_id: z.string().uuid('Supplier wajib dipilih'),
  submission_id: z.uuid().optional(),
  expected_balances: expectedBalances,
  return_date: z.iso.date('Tanggal retur tidak valid').optional(),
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
  if (localStockEnabled()) {
    const [docs, items, suppliers] = await Promise.all([
      localQuery<SupplierReturn>('select to_jsonb(d) as data from supplier_returns d order by return_date desc, created_at desc'),
      localQuery<SupplierReturnItem>('select to_jsonb(r) as data from supplier_return_items r order by created_at'),
      localQuery<Supplier>('select to_jsonb(s) as data from suppliers s'),
    ]);
    const enriched = enrichSupplierReturns(docs, items, suppliers.map(normalizeSupplierForReturns));
    return apiOk({ items: enriched, summary: summarizeSupplierReturns(enriched) });
  }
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

  const normalizedSuppliers = ((suppliersRes.data ?? []) as Supplier[]).map(
    (row) => normalizeSupplierForReturns(row),
  );

  const enriched = enrichSupplierReturns(
    (returnsRes.data ?? []) as SupplierReturn[],
    (itemsRes.data ?? []) as SupplierReturnItem[],
    normalizedSuppliers,
  );

  return apiOk({
    items: enriched,
    summary: summarizeSupplierReturns(enriched),
  });
}

export async function POST(request: Request) {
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

  return writeReturn('create', {
    ...parsed.data,
    return_date: parsed.data.return_date ?? todayWib(),
  });
}
