import { timingSafeEqual } from 'node:crypto';
import { connection } from 'next/server';
import { z } from 'zod';
import type { AutomationStatus } from '@/lib/domain/automation';
import { localQuery, localStockEnabled } from '@/lib/stock/local';
import { apiError, apiOk, getSupabaseClient } from '@/lib/supabase/server';

const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('check') }),
  z.strictObject({
    action: z.literal('configure'),
    daily_enabled: z.boolean(),
    daily_at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    events_enabled: z.boolean(),
  }),
]);

function unavailable(error: unknown) {
  const code = (error as {code?: string})?.code;
  if (code === 'PGRST202' || code === 'PGRST205' || code === '42883' || code === '42P01') {
    return apiError('Jalankan migrasi 007_otomasi_gudang.sql untuk mengaktifkan pemicu.', 503);
  }
  return apiError('Otomasi gudang tidak dapat diakses. Periksa koneksi database.', 503);
}

async function processAutomation(input?: z.infer<typeof command>) {
  const local = localStockEnabled();
  try {
    if (local) {
      if (input?.action === 'configure') {
        await localQuery(
          'update stock_automation_settings set daily_enabled=$1, daily_at=$2, events_enabled=$3 where singleton',
          [input.daily_enabled, input.daily_at, input.events_enabled],
        );
      } else if (input?.action === 'check') {
        await localQuery('select run_stock_check(true) as data');
      }
      const [status] = await localQuery<AutomationStatus>('select stock_automation_overview() as data');
      return apiOk({ ...status, local });
    }

    const db = getSupabaseClient();
    if (!db || !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
      return apiError('Lengkapi URL Supabase dan SUPABASE_SERVICE_ROLE_KEY di server.', 503);
    }
    if (input?.action === 'configure') {
      const { daily_at, daily_enabled, events_enabled } = input;
      const { error } = await db.from('stock_automation_settings')
        .update({ daily_at, daily_enabled, events_enabled }).eq('singleton', true);
      if (error) return unavailable(error);
    } else if (input?.action === 'check') {
      const { error } = await db.rpc('run_stock_check', { p_manual: true });
      if (error) return unavailable(error);
    }
    const { data, error } = await db.rpc('stock_automation_overview');
    if (error || !data) return unavailable(error);
    return apiOk({ ...data, local });
  } catch (error) {
    return unavailable(error);
  }
}

export async function GET() {
  await connection();
  const response = await processAutomation();
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export async function POST(request: Request) {
  if (!localStockEnabled()) {
    const secret = Buffer.from(process.env.AUTOMATION_ADMIN_KEY?.trim() ?? '');
    if (!secret.length) return apiError('Atur AUTOMATION_ADMIN_KEY di server untuk mengelola pemicu.', 503);
    const key = Buffer.from(request.headers.get('x-automation-key') ?? '');
    if (secret.length !== key.length || !timingSafeEqual(secret, key)) {
      return apiError('Kunci admin otomasi tidak sesuai.', 403);
    }
  }
  const parsed = command.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError('Pilih tindakan yang valid dan jam dalam format HH:mm WIB.', 400);
  return processAutomation(parsed.data);
}
