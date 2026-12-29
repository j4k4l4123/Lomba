import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { todayWib } from '@/lib/domain/stock';
import { localQuery, localStockEnabled } from '@/lib/stock/local';
import { apiError, apiOk, getSupabaseClient } from '@/lib/supabase/server';

const details = {
  source_id: z.uuid(),
  posted_on: z.iso.date().refine(date => date <= todayWib()),
  document: z.string().trim().min(1).max(100),
  recorded_by: z.string().trim().min(1).max(100),
  confirmed: z.literal(true),
};
const entry = z.discriminatedUnion('kind', [
  z.strictObject({ ...details, kind: z.literal('invoice') }),
  z.strictObject({ ...details, kind: z.literal('payment') }),
  z.strictObject({ ...details, kind: z.literal('sale'), amount: z.number().positive()
    .max(999999999999.99).refine(n => Math.round(n * 100) / 100 === n) }),
]);

function authorize(request: Request) {
  const key = Buffer.from(process.env.BOOKKEEPING_KEY?.trim() ?? '');
  if (!key.length) return localStockEnabled() ? null : apiError('Atur BOOKKEEPING_KEY di server.', 503);
  const input = Buffer.from(request.headers.get('x-books-key') ?? '');
  if (input.length !== key.length || !timingSafeEqual(key, input)) return apiError('Masukkan kunci pembukuan yang sesuai.', 403);
  return null;
}

async function run(args: { p_month: string } | { p_input: z.infer<typeof entry> }) {
  const reading = 'p_month' in args;
  const method = reading ? 'book_overview' : 'post_book_entry';
  try {
    let result;
    if (localStockEnabled()) {
      [result] = reading
        ? await localQuery('select book_overview($1::date) as data', [args.p_month])
        : await localQuery('select post_book_entry($1::jsonb) as data', [JSON.stringify(args.p_input)]);
    } else {
      const db = getSupabaseClient();
      if (!db || !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
        return apiError('Periksa URL Supabase dan SUPABASE_SERVICE_ROLE_KEY di server.', 503);
      }
      const { data, error } = await db.rpc(method, args);
      if (error) throw error;
      result = data;
    }
    return apiOk(result, reading ? 200 : 201);
  } catch (err) {
    const code = (err as {code?: string}).code;
    if (code === '23505') return apiError('Transaksi ini sudah dibukukan. Muat ulang jurnal.', 409);
    if (code === 'P0001') return apiError('Transaksi sumber belum tersedia, belum disetujui, atau belum memiliki faktur.', 409);
    if (code === '22023') return apiError('Periksa tanggal dan nilai transaksi.', 400);
    return apiError('Pembukuan tidak dapat diakses. Periksa koneksi dan migrasi 009.', 503);
  }
}

export async function GET(request: Request) {
  const denied = authorize(request);
  if (denied) return denied;
  const month = new URL(request.url).searchParams.get('month') ?? todayWib().slice(0,7);
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) return apiError('Bulan tidak valid.', 400);
  const response = await run({ p_month: month + '-01' });
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export async function POST(request: Request) {
  const denied = authorize(request);
  if (denied) return denied;
  const parsed = entry.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError('Periksa bukti, tanggal, nominal, nama dan konfirmasi.', 400);
  return run({ p_input: parsed.data });
}
