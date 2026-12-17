import { describe, expect, it } from 'vitest';
import {
  formatChatTimestamp,
  mergeUniqueMessages,
  sortSessionsByActivity,
} from '../chat';
import type { ChatMessage, ChatSessionWithPreview } from '../types';

describe('chat domain helpers', () => {
  it('merges messages without duplicates and sorts chronologically', () => {
    const existing: ChatMessage[] = [
      {
        id: 'm-2',
        session_id: 's-1',
        sender_role: 'admin',
        sender_name: 'Admin',
        content: 'Halo, ada yang bisa dibantu?',
        created_at: '2026-12-17T10:01:00.000Z',
      },
    ];
    const incoming: ChatMessage[] = [
      {
        id: 'm-1',
        session_id: 's-1',
        sender_role: 'client',
        sender_name: 'Budi',
        content: 'Permisi, stok ayam hari ini aman?',
        created_at: '2026-12-17T10:00:00.000Z',
      },
      {
        id: 'm-2',
        session_id: 's-1',
        sender_role: 'admin',
        sender_name: 'Admin',
        content: 'Halo, ada yang bisa dibantu?',
        created_at: '2026-12-17T10:01:00.000Z',
      },
    ];

    const merged = mergeUniqueMessages(existing, incoming);
    expect(merged.map((m) => m.id)).toEqual(['m-1', 'm-2']);
  });

  it('sorts open sessions first, then by latest activity descending', () => {
    const sessions: Array<
      Pick<ChatSessionWithPreview, 'id' | 'status' | 'last_message_at'>
    > = [
      {
        id: 'closed-new',
        status: 'closed',
        last_message_at: '2026-12-17T12:00:00.000Z',
      },
      {
        id: 'open-old',
        status: 'open',
        last_message_at: '2026-12-17T09:00:00.000Z',
      },
      {
        id: 'open-new',
        status: 'open',
        last_message_at: '2026-12-17T11:00:00.000Z',
      },
    ];

    const sorted = sortSessionsByActivity(sessions);
    expect(sorted.map((s) => s.id)).toEqual([
      'open-new',
      'open-old',
      'closed-new',
    ]);
  });

  it('returns fallback for invalid timestamp', () => {
    expect(formatChatTimestamp('not-a-date')).toBe('--:--');
  });
});
