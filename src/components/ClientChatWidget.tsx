'use client';

import {
  MessageCircle,
  Minimize2,
  PlusCircle,
  Radio,
  Send,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  CLIENT_CHAT_SESSION_STORAGE_KEY,
  formatChatTimestamp,
  mergeUniqueMessages,
} from '@/lib/domain/chat';
import type { ChatMessage, ChatSession } from '@/lib/domain/types';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

interface ClientChatWidgetProps {
  supabaseConfigured: boolean;
  onSessionCreated?: () => void;
}

export function ClientChatWidget({
  supabaseConfigured,
  onSessionCreated,
}: ClientChatWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [session, setSession] = useState<ChatSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [realtimeConnected, setRealtimeConnected] = useState(false);

  // Form mulai chat baru
  const [clientName, setClientName] = useState('');
  const [clientContact, setClientContact] = useState('');
  const [topic, setTopic] = useState('Konsultasi Stok & Pesanan');
  const [initialMessage, setInitialMessage] = useState('');

  // Input balasan client
  const [messageInput, setMessageInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  useEffect(() => {
    if (!supabaseConfigured) return;
    const savedId = window.localStorage.getItem(CLIENT_CHAT_SESSION_STORAGE_KEY);
    if (!savedId) return;

    let cancelled = false;
    fetch(`/api/chat/sessions/${savedId}`)
      .then(async (res) => {
        const json = await res.json();
        return { res, json };
      })
      .then(({ res, json }) => {
        if (cancelled) return;
        if (!res.ok || !json.success) {
          if (res.status === 404) {
            window.localStorage.removeItem(CLIENT_CHAT_SESSION_STORAGE_KEY);
            setSession(null);
            setMessages([]);
            return;
          }
          throw new Error(json.error ?? 'Gagal memuat sesi chat.');
        }
        setSession(json.data.session as ChatSession);
        setMessages((json.data.messages ?? []) as ChatMessage[]);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal memuat riwayat chat.',
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [supabaseConfigured]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  // Supabase Realtime untuk sesi client aktif
  useEffect(() => {
    if (!supabaseConfigured || !session?.id) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    const channel = supabase
      .channel(`freshflow-client-chat-${session.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'chat_messages',
          filter: `session_id=eq.${session.id}`,
        },
        (payload) => {
          const newMsg = payload.new as ChatMessage;
          setMessages((prev) => mergeUniqueMessages(prev, [newMsg]));
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'chat_sessions',
          filter: `id=eq.${session.id}`,
        },
        (payload) => {
          setSession(payload.new as ChatSession);
        },
      )
      .subscribe((status) => {
        setRealtimeConnected(status === 'SUBSCRIBED');
      });

    return () => {
      setRealtimeConnected(false);
      void supabase.removeChannel(channel);
    };
  }, [supabaseConfigured, session?.id]);

  const handleStartChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientName.trim() || sending) return;

    setSending(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/chat/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: clientName.trim(),
          client_contact: clientContact.trim(),
          topic: topic.trim() || 'Konsultasi Umum',
          initial_message: initialMessage.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? 'Gagal memulai sesi chat.');
      }

      const createdSession = json.data.session as ChatSession;
      const createdMessages = (json.data.messages ?? []) as ChatMessage[];
      window.localStorage.setItem(
        CLIENT_CHAT_SESSION_STORAGE_KEY,
        createdSession.id,
      );
      setSession(createdSession);
      setMessages(createdMessages);
      setInitialMessage('');
      onSessionCreated?.();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memulai sesi chat.',
      );
    } finally {
      setSending(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !messageInput.trim() || sending) return;

    setSending(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/chat/sessions/${session.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender_role: 'client',
          sender_name: session.client_name,
          content: messageInput.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? 'Gagal mengirim pesan.');
      }
      const created = json.data as ChatMessage;
      setMessages((prev) => mergeUniqueMessages(prev, [created]));
      setMessageInput('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengirim pesan.',
      );
    } finally {
      setSending(false);
    }
  };

  const handleResetSession = () => {
    window.localStorage.removeItem(CLIENT_CHAT_SESSION_STORAGE_KEY);
    setSession(null);
    setMessages([]);
    setErrorMsg(null);
  };

  return (
    <div className="fixed right-5 bottom-5 z-40 print:hidden">
      {!isOpen ? (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="flex min-h-12 items-center gap-2 rounded-full bg-[#0d211b] px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-slate-950/20 ring-1 ring-white/10 transition-[background-color,transform] duration-150 ease-out hover:bg-emerald-700 active:scale-[0.97]"
          aria-label="Buka Live Chat Client"
        >
          <MessageCircle className="h-5 w-5" />
          <span>Live Chat</span>
          {session?.status === 'open' && (
            <span className="h-2.5 w-2.5 rounded-full bg-amber-300" />
          )}
        </button>
      ) : (
        <div className="flex h-[480px] w-[350px] max-w-[calc(100vw-2.5rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          {/* Header Widget */}
          <div className="flex items-center justify-between bg-emerald-600 px-4 py-3 text-white">
            <div>
              <h3 className="text-sm font-semibold">Live Chat FreshFlow</h3>
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-100">
                <Radio className="h-3 w-3" />
                <span>
                  {session
                    ? realtimeConnected
                      ? 'Terhubung real-time'
                      : 'Sesi aktif'
                    : 'Hubungi tim kami langsung'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {session && (
                <button
                  type="button"
                  onClick={handleResetSession}
                  aria-label="Mulai sesi chat baru"
                  title="Mulai Sesi Baru"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-emerald-100 hover:bg-emerald-700 hover:text-white"
                >
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Tutup jendela Live Chat"
                title="Tutup"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-emerald-100 hover:bg-emerald-700 hover:text-white"
              >
                <Minimize2 className="h-4 w-4 sm:hidden" aria-hidden="true" />
                <X className="hidden h-4 w-4 sm:block" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Body Widget */}
          {!supabaseConfigured ? (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-slate-500">
              <MessageCircle className="mb-2 h-8 w-8 text-slate-300" />
              Supabase belum dikonfigurasi. Lengkapi <code>.env.local</code>{' '}
              untuk mengaktifkan widget Live Chat.
            </div>
          ) : !session ? (
            <form
              onSubmit={(e) => void handleStartChat(e)}
              className="flex flex-1 flex-col justify-between overflow-y-auto p-4"
            >
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  Isi data singkat di bawah untuk terhubung langsung dengan tim
                  admin/gudang.
                </p>

                {errorMsg && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-[11px] text-rose-700">
                    {errorMsg}
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-700">
                    Nama Anda *
                  </label>
                  <input
                    type="text"
                    required
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder="Contoh: Budi (Outlet Kemang)"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-700">
                    Kontak / WhatsApp (Opsional)
                  </label>
                  <input
                    type="text"
                    value={clientContact}
                    onChange={(e) => setClientContact(e.target.value)}
                    placeholder="0812xxxx atau email"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-700">
                    Topik
                  </label>
                  <input
                    type="text"
                    required
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="Topik konsultasi"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-700">
                    Pesan Awal (Opsional)
                  </label>
                  <textarea
                    rows={2}
                    value={initialMessage}
                    onChange={(e) => setInitialMessage(e.target.value)}
                    placeholder="Tulis pertanyaan Anda..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={sending || !clientName.trim()}
                className="mt-3 w-full rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {sending ? 'Menghubungkan...' : 'Mulai Chat Sekarang'}
              </button>
            </form>
          ) : (
            <>
              {/* Info Sesi */}
              <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px]">
                <span className="truncate font-medium text-slate-700">
                  {session.client_name} • {session.topic}
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    session.status === 'open'
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {session.status === 'open' ? 'Aktif' : 'Selesai'}
                </span>
              </div>

              {/* Daftar Pesan */}
              <div className="flex-1 space-y-2.5 overflow-y-auto bg-slate-50/70 p-3">
                {loading && messages.length === 0 ? (
                  <p className="text-center text-xs text-slate-500">
                    Memuat percakapan...
                  </p>
                ) : messages.length === 0 ? (
                  <p className="text-center text-xs text-slate-500">
                    Terhubung! Silakan kirim pesan pertama Anda.
                  </p>
                ) : (
                  messages.map((msg) => {
                    const isClient = msg.sender_role === 'client';
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${isClient ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[82%] rounded-2xl px-3 py-2 text-xs shadow-2xs ${
                            isClient
                              ? 'rounded-br-xs bg-emerald-600 text-white'
                              : 'rounded-bl-xs border border-slate-200 bg-white text-slate-800'
                          }`}
                        >
                          <div
                            className={`mb-0.5 flex items-center gap-1 text-[10px] ${
                              isClient ? 'text-emerald-100' : 'text-slate-500'
                            }`}
                          >
                            {isClient ? (
                              <User className="h-3 w-3" />
                            ) : (
                              <ShieldCheck className="h-3 w-3" />
                            )}
                            <span>{msg.sender_name}</span>
                            <span>•</span>
                            <span>{formatChatTimestamp(msg.created_at)}</span>
                          </div>
                          <p className="whitespace-pre-wrap leading-relaxed">
                            {msg.content}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {errorMsg && (
                <div className="border-t border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700">
                  {errorMsg}
                </div>
              )}

              {/* Form Kirim Pesan */}
              {session.status === 'closed' ? (
                <div className="border-t border-slate-200 bg-white p-3 text-center">
                  <p className="mb-2 text-[11px] text-slate-500">
                    Sesi chat ini telah ditandai selesai oleh tim.
                  </p>
                  <button
                    type="button"
                    onClick={handleResetSession}
                    className="w-full rounded-lg bg-emerald-600 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                  >
                    Mulai Percakapan Baru
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={(e) => void handleSendMessage(e)}
                  className="flex items-center gap-2 border-t border-slate-200 bg-white p-2.5"
                >
                  <input
                    type="text"
                    value={messageInput}
                    onChange={(e) => setMessageInput(e.target.value)}
                    disabled={sending}
                    placeholder="Ketik pesan..."
                    className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!messageInput.trim() || sending}
                    className="rounded-lg bg-emerald-600 p-2 text-white hover:bg-emerald-700 disabled:opacity-50"
                    aria-label="Kirim Pesan"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
