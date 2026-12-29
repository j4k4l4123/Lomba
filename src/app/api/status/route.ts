import { apiOk, isSupabaseConfigured } from '@/lib/supabase/server';
import { localStockEnabled } from '@/lib/stock/local';

export async function GET() {
  return apiOk({
    configured: isSupabaseConfigured(),
    localStock: localStockEnabled(),
  });
}
