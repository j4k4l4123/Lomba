import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { chatAccess } from '@/lib/chat/access';
import { previewChat } from '@/lib/chat/preview';
import { apiError, apiOk, getSupabaseClient } from '@/lib/supabase/server';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Context) {
  const { id } = await context.params;
  const { mode, admin, clientId } = chatAccess(request);
  if (mode === 'disabled') return apiError('Layanan chat belum dikonfigurasi.', 503);
  if (!admin && clientId !== id) return apiError('Akses percakapan ditolak.', 403);
  if (!z.uuid().safeParse(id).success) return apiError('ID percakapan tidak valid.');
  if (mode === 'local') {
    const row = previewChat().get(id);
    return row ? apiOk(row) : apiError('Sesi chat tidak ditemukan.', 404);
  }

  const supabase = getSupabaseClient()!;
  const { data: session, error } = await supabase.from('chat_sessions').select('*').eq('id', id).maybeSingle();
  if (error) return apiError('Gagal memuat percakapan.', 500);
  if (!session) return apiError('Sesi chat tidak ditemukan.', 404);

  const { data: messages, error: historyError } = await supabase
    .from('chat_messages').select('*').eq('session_id', id)
    .order('created_at', { ascending: false }).order('id', { ascending: false });
  if (historyError) return apiError('Gagal memuat riwayat pesan.', 500);
  return apiOk({ session, messages: messages.reverse() });
}

export async function PATCH(request: NextRequest, context: Context) {
  const { id } = await context.params;
  const { admin, mode } = chatAccess(request);
  if (mode === 'disabled') return apiError('Layanan chat belum dikonfigurasi.', 503);
  if (!admin) return apiError('Hanya admin yang dapat mengubah status.', 403);
  if (!z.uuid().safeParse(id).success) return apiError('ID percakapan tidak valid.');
  const parsed = z.object({ status: z.enum(['open', 'closed']) })
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError('Status tidak valid.');

  if (mode === 'local') {
    const row = previewChat().get(id);
    if (!row) return apiError('Sesi chat tidak ditemukan.', 404);
    row.session.status = parsed.data.status;
    return apiOk(row.session);
  }

  const { data, error } = await getSupabaseClient()!.from('chat_sessions')
    .update(parsed.data).eq('id', id).select('*').maybeSingle();
  if (error) return apiError('Gagal memperbarui status.', 500);
  return data ? apiOk(data) : apiError('Sesi chat tidak ditemukan.', 404);
}
