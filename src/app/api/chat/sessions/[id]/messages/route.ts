import { z } from 'zod';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const createMessageSchema = z.object({
  sender_role: z.enum(['client', 'admin']),
  sender_name: z.string().trim().min(1, 'Nama pengirim wajib diisi').max(100),
  content: z
    .string()
    .trim()
    .min(1, 'Pesan tidak boleh kosong')
    .max(2000, 'Pesan maksimal 2000 karakter'),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  const { id: sessionId } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Payload JSON tidak valid', 400);
  }

  const parsed = createMessageSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? 'Input tidak valid', 400);
  }

  const { data: session, error: sessionError } = await supabase
    .from('chat_sessions')
    .select('id, status')
    .eq('id', sessionId)
    .maybeSingle();

  if (sessionError) {
    return apiError(sessionError.message, 500);
  }
  if (!session) {
    return apiError('Sesi chat tidak ditemukan', 404);
  }
  if (session.status === 'closed') {
    return apiError(
      'Sesi chat sudah ditutup. Buka kembali sesi untuk mengirim pesan.',
      409,
    );
  }

  const { data: message, error: msgError } = await supabase
    .from('chat_messages')
    .insert({
      session_id: sessionId,
      sender_role: parsed.data.sender_role,
      sender_name: parsed.data.sender_name,
      content: parsed.data.content,
    })
    .select('*')
    .single();

  if (msgError) {
    return apiError(msgError.message, 500);
  }

  return apiOk(message, 201);
}
