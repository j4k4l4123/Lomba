import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { stockQuantity, todayWib } from '@/lib/domain/stock';
import { localQuery, localStockEnabled } from '@/lib/stock/local';
import { apiError, apiOk, getSupabaseClient } from '@/lib/supabase/server';

const name = z.string().trim().min(1).max(100);
const note = z.string().trim().max(500).default('');
const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('submit'),
    submission_id: z.uuid(),
    revision_of: z.uuid().nullable().optional(),
    requested_by: name,
    notes: note,
    target_date: z.iso.date().refine(value => value >= todayWib()),
    items: z.array(z.strictObject({
      supplier_id: z.uuid(), ingredient_id: z.uuid(), quantity: stockQuantity.positive(),
      unit_price: z.number().nonnegative().max(999999999999.99),
    })).min(1).max(100),
  }),
  z.strictObject({
    action: z.literal('review'),
    confirmed: z.literal(true),
    id: z.uuid(),
    reviewed_by: name,
    review_note: note,
    acknowledged_alerts: z.array(z.string()).optional(),
    status: z.enum(['approved','revised','rejected']),
  }),
]);

function failure(error: unknown) {
  const code = (error as {code?: string})?.code;
  if (code === '23505') return apiError('Pengajuan ini sudah tersimpan. Muat ulang daftar pesanan.', 409);
  if (code === 'P0002') return apiError('Draf sudah diputuskan atau tidak ditemukan. Muat ulang daftar.', 409);
  if (code === 'P0003') return apiError('Perbarui pengadaan, periksa peringatan terbaru dan tulis alasan persetujuan.', 409);
  if (code === 'P0001') return apiError('Periksa kembali harga, stok pemasok, tanggal, dan rincian draf. Ajukan revisi bila perlu.', 409);
  if (code === '22023' || code === '22003') return apiError('Periksa jumlah, total, tanggal, dan bahan yang berulang.', 400);
  return apiError('Pesanan gagal diproses. Periksa koneksi dan migrasi hingga 010.', 503);
}

export async function POST(request: Request) {
  const parsed = command.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError('Periksa nama, tanggal, jumlah, dan rincian pesanan.', 400);
  const input = parsed.data;
  const local = localStockEnabled();
  const review = input.action === 'review';
  if (review) {
    const secret = Buffer.from(process.env.PO_APPROVAL_KEY?.trim() ?? '');
    if (!local && !secret.length) return apiError('Atur PO_APPROVAL_KEY di server untuk memberi keputusan.', 503);
    const provided = Buffer.from(request.headers.get('x-po-key') ?? '');
    if (secret.length && (provided.length !== secret.length || !timingSafeEqual(provided, secret))) {
      return apiError('Kunci persetujuan tidak sesuai.', 403);
    }
    if (input.status !== 'approved' && !input.review_note) return apiError('Tuliskan alasan revisi atau penolakan.', 400);
  } else {
    if (new Set(input.items.map(line => line.ingredient_id)).size !== input.items.length) {
      return apiError('Gabungkan bahan yang sama dalam satu baris.', 400);
    }
    if (input.revision_of && new Set(input.items.map(line => line.supplier_id)).size !== 1) {
      return apiError('Gunakan satu pemasok untuk memperbaiki satu PO.', 400);
    }
  }

  const action = review ? 'review_purchase_guarded' : 'create_purchase_drafts';
  const status = review ? 200 : 201;
  try {
    if (local) {
      const [data] = await localQuery(`select public.${action}($1::jsonb) as data`, [JSON.stringify(input)]);
      return apiOk(data, status);
    }
    const db = getSupabaseClient();
    if (!db || !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
      return apiError('Konfigurasikan URL Supabase dan SUPABASE_SERVICE_ROLE_KEY di server.', 503);
    }
    const { data, error } = await db.rpc(action, { p_input: input });
    return error ? failure(error) : apiOk(data, status);
  } catch (error) {
    return failure(error);
  }
}
