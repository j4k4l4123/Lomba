import type { ChatMessage, ChatSession, ChatSessionWithPreview } from './types';

export interface Conversation {
  session: ChatSession;
  messages: ChatMessage[];
}

export interface ChatAccess {
  mode: 'local' | 'supabase' | 'disabled';
  admin: boolean;
  clientId: string | null;
  preview: boolean;
}

/**
 * Menggabungkan daftar pesan tanpa duplikat ID dan mengurutkannya secara kronologis.
 */
export function mergeUniqueMessages(
  existing: readonly ChatMessage[],
  incoming: readonly ChatMessage[],
): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();

  for (const msg of existing) {
    byId.set(msg.id, msg);
  }
  for (const msg of incoming) {
    byId.set(msg.id, msg);
  }

  return Array.from(byId.values()).sort((a, b) =>
    a.created_at.localeCompare(b.created_at),
  );
}

/**
 * Mengurutkan sesi chat: status 'open' lebih dulu, lalu berdasarkan aktivitas terbaru.
 */
export function sortSessionsByActivity<
  T extends Pick<ChatSessionWithPreview, 'status' | 'last_message_at'>,
>(sessions: readonly T[]): T[] {
  return [...sessions].sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'open' ? -1 : 1;
    }
    return b.last_message_at.localeCompare(a.last_message_at);
  });
}

/**
 * Memformat timestamp ISO menjadi jam:menit lokal Indonesia.
 */
export function formatChatTimestamp(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return '--:--';
  }
  return date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });
}
