import { z } from 'zod';
import { sortSessionsByActivity } from '@/lib/domain/chat';
import type { ChatMessage, ChatSession, ChatSessionWithPreview } from '@/lib/domain/types';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const createSessionSchema = z.object({
  client_name: z.string().trim().min(1, 'Nama client wajib diisi').max(100),
  client_contact: z.string().trim().max(120).optional().or(z.literal('')),
  topic: z
    .string()
    .trim()
    .min(1, 'Topik wajib diisi')
    .max(150)
    .default('Konsultasi Umum'),
  initial_message: z.string().trim().max(2000).optional().or(z.literal('')),
});

export async function GET(request: Request) {
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  const { searchParams } = new URL(request.url);
  const statusFilter = searchParams.get('status');

  let query = supabase
    .from('chat_sessions')
    .select('*')
    .order('last_message_at', { ascending: false });

  if (statusFilter === 'open' || statusFilter === 'closed') {
    query = query.eq('status', statusFilter);
  }

  const { data: sessions, error: sessionsError } = await query;
  if (sessionsError) {
    return apiError(sessionsError.message, 500);
  }

  const sessionRows = (sessions ?? []) as ChatSession[];
  if (sessionRows.length === 0) {
    return apiOk<ChatSessionWithPreview[]>([]);
  }

  const sessionIds = sessionRows.map((s) => s.id);
  const { data: messages, error: messagesError } = await supabase
    .from('chat_messages')
    .select('*')
    .in('session_id', sessionIds)
    .order('created_at', { ascending: false });

  if (messagesError) {
    return apiError(messagesError.message, 500);
  }

  const latestBySession = new Map<string, ChatMessage>();
  const countBySession = new Map<string, number>();

  for (const msg of (messages ?? []) as ChatMessage[]) {
    countBySession.set(msg.session_id, (countBySession.get(msg.session_id) ?? 0) + 1);
    if (!latestBySession.has(msg.session_id)) {
      latestBySession.set(msg.session_id, msg);
    }
  }

  const enriched: ChatSessionWithPreview[] = sessionRows.map((session) => ({
    ...session,
    last_message: latestBySession.get(session.id) ?? null,
    message_count: countBySession.get(session.id) ?? 0,
  }));

  return apiOk(sortSessionsByActivity(enriched));
}

export async function POST(request: Request) {
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Payload JSON tidak valid', 400);
  }

  const parsed = createSessionSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? 'Input tidak valid', 400);
  }

  const { client_name, client_contact, topic, initial_message } = parsed.data;

  const { data: session, error: sessionError } = await supabase
    .from('chat_sessions')
    .insert({
      client_name,
      client_contact: client_contact || null,
      topic,
      status: 'open',
    })
    .select('*')
    .single();

  if (sessionError || !session) {
    return apiError(sessionError?.message ?? 'Gagal membuat sesi chat', 500);
  }

  let firstMessage: ChatMessage | null = null;
  if (initial_message) {
    const { data: msgData, error: msgError } = await supabase
      .from('chat_messages')
      .insert({
        session_id: session.id,
        sender_role: 'client',
        sender_name: client_name,
        content: initial_message,
      })
      .select('*')
      .single();

    if (msgError) {
      return apiError(msgError.message, 500);
    }
    firstMessage = msgData as ChatMessage;
  }

  return apiOk(
    {
      session: session as ChatSession,
      messages: firstMessage ? [firstMessage] : [],
    },
    201,
  );
}
