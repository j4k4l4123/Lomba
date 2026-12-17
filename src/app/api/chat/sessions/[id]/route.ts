import { z } from 'zod';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const updateSessionSchema = z.object({
  status: z.enum(['open', 'closed']),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  const { id } = await context.params;

  const { data: session, error: sessionError } = await supabase
    .from('chat_sessions')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (sessionError) {
    return apiError(sessionError.message, 500);
  }
  if (!session) {
    return apiError('Sesi chat tidak ditemukan', 404);
  }

  const { data: messages, error: messagesError } = await supabase
    .from('chat_messages')
    .select('*')
    .eq('session_id', id)
    .order('created_at', { ascending: true });

  if (messagesError) {
    return apiError(messagesError.message, 500);
  }

  return apiOk({
    session,
    messages: messages ?? [],
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  const { id } = await context.params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Payload JSON tidak valid', 400);
  }

  const parsed = updateSessionSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? 'Status tidak valid', 400);
  }

  const { data, error } = await supabase
    .from('chat_sessions')
    .update({ status: parsed.data.status })
    .eq('id', id)
    .select('*')
    .maybeSingle();

  if (error) {
    return apiError(error.message, 500);
  }
  if (!data) {
    return apiError('Sesi chat tidak ditemukan', 404);
  }

  return apiOk(data);
}
