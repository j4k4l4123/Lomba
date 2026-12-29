import { randomUUID } from 'node:crypto';
import type { ChatMessage, ChatSession, ChatSessionStatus } from '@/lib/domain/types';
import type { Conversation } from '@/lib/domain/chat';

// Shared by the route handlers during next dev. Never seed or persist preview data.
const local = globalThis as typeof globalThis & { chatPreview?: Map<string, Conversation> };

export function previewChat() {
  const rows = local.chatPreview ??= new Map<string, Conversation>();

  function send(row: Conversation, message: Pick<ChatMessage, 'content' | 'sender_role' | 'sender_name'>) {
    const created_at = new Date().toISOString();
    const saved = { ...message, id: randomUUID(), session_id: row.session.id, created_at };
    row.messages.push(saved);
    row.session.last_message_at = created_at;
    return saved;
  }

  return {
    create(details: Pick<ChatSession, 'client_name' | 'client_contact' | 'topic'>, initial?: string) {
      const session: ChatSession = {
        ...details, id: randomUUID(), status: 'open', last_message_at: new Date().toISOString(),
      };
      const row: Conversation = { session, messages: [] };
      if (initial) send(row, { sender_name: session.client_name, sender_role: 'client', content: initial });
      rows.set(session.id, row);
      return row;
    },
    list(status: ChatSessionStatus | null) {
      return Array.from(rows.values())
        .filter(({ session }) => !status || status === session.status)
        .map(({ session, messages }) => ({
          ...session, last_message: messages.at(-1) ?? null, message_count: messages.length,
        }));
    },
    get: (id: string) => rows.get(id),
    send,
  };
}
