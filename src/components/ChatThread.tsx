'use client';

import { Send, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatChatTimestamp, mergeUniqueMessages } from '@/lib/domain/chat';
import type { ChatMessage, ChatSession } from '@/lib/domain/types';
import { ChatError, chatRequest } from './useChatResource';

interface Props {
  session: ChatSession;
  messages: ChatMessage[];
  adminName?: string;
  onChange: () => void;
  onNewChat?: () => void;
}

// Mount with key={session.id} so drafts and pending requests stay with their thread.
export function ChatThread({ session, messages, adminName, onChange, onNewChat }: Props) {
  const role = adminName === undefined ? 'client' : 'admin';
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<ChatMessage[]>([]);
  const [error, setError] = useState('');
  const feed = useRef<HTMLDivElement>(null);
  const history = mergeUniqueMessages(messages, sent);
  const lastId = history.at(-1)?.id;

  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [lastId]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim() || sending || session.status === 'closed') return;
    setSending(true);
    setError('');
    try {
      const message = await chatRequest<ChatMessage>(
        '/api/chat/sessions/' + session.id + '/messages', 'POST', {
          sender_role: role, sender_name: adminName?.trim() || undefined, content: draft.trim(),
        },
      );
      setSent(prev => [...prev, message]);
      setDraft('');
      onChange();
    } catch (err) {
      setError((err as Error).message);
      if (err instanceof ChatError && [403, 409].includes(err.status)) onChange();
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <div ref={feed} role="log" aria-label="Riwayat pesan" aria-relevant="additions"
        className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-50 p-4">
        {!history.length && (
          <p className="my-6 text-center text-sm text-slate-500">Kirim pesan pertama untuk memulai percakapan.</p>
        )}
        {history.map(message => {
          const mine = message.sender_role === role;
          return (
            <div key={message.id} className={mine ? 'flex justify-end' : 'flex'}>
              <div className={`max-w-[84%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs [overflow-wrap:anywhere] ${
                mine ? 'rounded-br-sm bg-emerald-700 text-white' : 'rounded-bl-sm border border-slate-200 bg-white'
              }`}>
                <div className={`mb-1 flex items-center gap-2 text-[13px] ${mine ? 'text-emerald-100' : 'text-slate-600'}`}>
                  {message.sender_role === 'admin' && <ShieldCheck size={15} aria-label="Admin" className="shrink-0" />}
                  <strong>{message.sender_name}</strong>
                  <time dateTime={message.created_at} className="ml-auto tabular-nums">
                    {formatChatTimestamp(message.created_at)}
                  </time>
                </div>
                <p className="whitespace-pre-wrap">{message.content}</p>
              </div>
            </div>
          );
        })}
      </div>
      {error && <p role="alert" className="bg-rose-50 px-4 py-2 text-sm text-rose-800">{error}</p>}
      {session.status === 'closed' ? (
        <div className="space-y-2 border-t border-slate-200 p-4 text-center text-sm text-slate-600">
          <p>Percakapan ini sudah selesai.</p>
          {onNewChat && <button type="button" onClick={onNewChat} className="primary-button">Mulai percakapan baru</button>}
        </div>
      ) : (
        <form onSubmit={send} className="flex items-center gap-2 border-t border-slate-200 bg-white p-3">
          <input aria-label={role === 'admin' ? 'Balasan untuk pelanggan' : 'Pesan untuk tim'}
            value={draft} onChange={e => setDraft(e.target.value)} maxLength={2000} readOnly={sending}
            placeholder={role === 'admin' ? 'Tulis balasan…' : 'Ketik pesan…'}
            className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm" />
          <button type="submit" aria-label="Kirim pesan" disabled={sending || !draft.trim()} className="primary-button">
            <Send size={17} aria-hidden="true" /><span className="hidden sm:inline">Kirim</span>
          </button>
        </form>
      )}
    </>
  );
}
