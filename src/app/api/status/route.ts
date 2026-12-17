import { apiOk, isSupabaseConfigured } from '@/lib/supabase/server';

export async function GET() {
  return apiOk({
    configured: isSupabaseConfigured(),
  });
}
