import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { chatAccess, chatMode, setSession } from '@/lib/chat/access';
import { previewChat } from '@/lib/chat/preview';
import { sortSessionsByActivity, type Conversation } from '@/lib/domain/chat';
import type { ChatSessionWithPreview } from '@/lib/domain/types';
import { apiError, apiOk, getSupabaseClient } from '@/lib/supabase/server';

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

export async function GET(request: NextRequest) {
  const { admin, mode } = chatAccess(request);
  if (mode === 'disabled') return apiError('Layanan chat belum dikonfigurasi.', 503);
  if (request.nextUrl.searchParams.get('summary') === 'open') {
    // The dashboard badge needs only a count. Never preload contacts or messages.
    if (!admin) return apiOk({ openCount: 0 });
    if (mode === 'local') return apiOk({ openCount: previewChat().list('open').length });
    const { count, error } = await getSupabaseClient()!.from('chat_sessions')
      .select('id', { count: 'exact', head: true }).eq('status', 'open');
    return error ? apiError('Gagal menghitung chat aktif.', 500) : apiOk({ openCount: count });
  }
  if (!admin) return apiError('Masuk ke inbox sebagai admin terlebih dahulu.', 401);

  const filter = request.nextUrl.searchParams.get('status');
  const status = filter === 'open' || filter === 'closed' ? filter : null;
  if (mode === 'local') return apiOk(sortSessionsByActivity(previewChat().list(status)));

  const supabase = getSupabaseClient()!;
  let query = supabase.from('chat_inbox').select('*').order('last_message_at', { ascending: false });
  if (status) query = query.eq('status', status);
  const { data, error } = await query;
  if (error) return apiError('Gagal memuat inbox. Periksa migrasi 005 dan konfigurasi Supabase.', 500);
  return apiOk(sortSessionsByActivity(data as ChatSessionWithPreview[]));
}

export async function POST(request: Request) {
  const mode = chatMode();
  if (mode === 'disabled') return apiError('Layanan chat belum dikonfigurasi.', 503);
  const parsed = createSessionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError(parsed.error.issues[0].message);

  const { client_name, client_contact, topic, initial_message } = parsed.data;
  let conversation: Conversation;
  if (mode === 'local') {
    conversation = previewChat().create({ client_name, client_contact, topic }, initial_message);
  } else {
    const { data, error } = await getSupabaseClient()!.rpc('start_client_chat', {
      client: client_name, contact: client_contact || null, subject: topic,
      initial_message: initial_message || '',
    });
    if (error || !data) return apiError('Gagal memulai percakapan. Coba lagi nanti.', 500);
    conversation = data;
  }
  return setSession(apiOk(conversation, 201), 'client', conversation.session.id);
}
