import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { chatAccess } from '@/lib/chat/access';
import { previewChat } from '@/lib/chat/preview';
import { apiError, apiOk, getSupabaseClient } from '@/lib/supabase/server';

const messageSchema = z.object({
  sender_role: z.enum(['client', 'admin']),
  sender_name: z.string().trim().min(1).max(100).optional(),
  content: z.string().trim().min(1, 'Pesan tidak boleh kosong').max(2000, 'Pesan maksimal 2000 karakter'),
});

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const { mode, admin, clientId } = chatAccess(request);
  if (mode === 'disabled') return apiError('Layanan chat belum dikonfigurasi.', 503);
  const parsed = messageSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError(parsed.error.issues[0].message);

  const { sender_role, sender_name, content } = parsed.data;
  if (sender_role === 'admin' ? !admin : clientId !== id) {
    return apiError('Anda tidak dapat mengirim pesan di sesi ini.', 403);
  }
  if (!z.uuid().safeParse(id).success) return apiError('ID percakapan tidak valid.');

  const supabase = mode === 'supabase' ? getSupabaseClient() : null;
  const row = mode === 'local' ? previewChat().get(id) : null;
  const { data: session, error } = supabase
    ? await supabase.from('chat_sessions').select('client_name, status').eq('id', id).maybeSingle()
    : { data: row?.session, error: null };
  if (error) return apiError('Gagal memeriksa sesi chat.', 500);
  if (!session) return apiError('Sesi chat tidak ditemukan.', 404);
  if (session.status === 'closed') return apiError('Sesi chat sudah ditutup.', 409);

  const message = {
    sender_role, content,
    sender_name: sender_role === 'client' ? session.client_name : sender_name || 'Tim FreshFlow',
  };
  if (row) return apiOk(previewChat().send(row, message), 201);
  const result = await supabase!.from('chat_messages')
    .insert({ session_id: id, ...message }).select('*').single();
  if (result.error?.code === 'P0001') return apiError('Sesi chat sudah ditutup.', 409);
  if (result.error) return apiError('Gagal mengirim pesan.', 500);
  return apiOk(result.data, 201);
}
