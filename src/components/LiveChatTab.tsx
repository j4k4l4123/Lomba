'use client';

import {
  CheckCircle2,
  MessageSquare,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatChatTimestamp,
  mergeUniqueMessages,
  sortSessionsByActivity,
} from '@/lib/domain/chat';
import type {
  ChatMessage,
  ChatSession,
  ChatSessionStatus,
  ChatSessionWithPreview,
} from '@/lib/domain/types';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

interface LiveChatTabProps {
  supabaseConfigured: boolean;
  onOpenCountChange?: (count: number) => void;
}

type StatusFilter = 'all' | ChatSessionStatus;

export function LiveChatTab({
  supabaseConfigured,
  onOpenCountChange,
}: LiveChatTabProps) {
  const [sessions, setSessions] = useState<ChatSessionWithPreview[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [adminName, setAdminName] = useState('Tim FreshFlow');
  const [replyText, setReplyText] = useState('');
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onOpenCountChange?.(sessions.filter((s) => s.status === 'open').length);
  }, [onOpenCountChange, sessions]);

  const fetchSessions = useCallback(async () => {
    if (!supabaseConfigured) return;
    setLoadingSessions(true);
    try {
      const res = await fetch('/api/chat/sessions');
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? 'Gagal memuat daftar sesi chat.');
      }
      const nextSessions = sortSessionsByActivity(
        (json.data ?? []) as ChatSessionWithPreview[],
      );
      setSessions(nextSessions);
      setErrorMsg(null);
      setSelectedSessionId((prev) => {
        if (prev && nextSessions.some((s) => s.id === prev)) return prev;
        return nextSessions[0]?.id ?? null;
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat sesi live chat.',
      );
    } finally {
      setLoadingSessions(false);
    }
  }, [supabaseConfigured]);

  useEffect(() => {
    if (!supabaseConfigured) return;
    let cancelled = false;

    fetch('/api/chat/sessions')
      .then(async (res) => {
        const json = await res.json();
        return { res, json };
      })
      .then(({ res, json }) => {
        if (cancelled) return;
        if (!res.ok || !json.success) {
          throw new Error(json.error ?? 'Gagal memuat daftar sesi chat.');
        }
        const nextSessions = sortSessionsByActivity(
          (json.data ?? []) as ChatSessionWithPreview[],
        );
        setSessions(nextSessions);
        setErrorMsg(null);
        setSelectedSessionId((prev) => {
          if (prev && nextSessions.some((s) => s.id === prev)) return prev;
          return nextSessions[0]?.id ?? null;
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal memuat sesi live chat.',
        );
      });

    return () => {
      cancelled = true;
    };
  }, [supabaseConfigured]);

  useEffect(() => {
    if (!supabaseConfigured || !selectedSessionId) return;
    let cancelled = false;

    fetch(`/api/chat/sessions/${selectedSessionId}`)
      .then(async (res) => {
        const json = await res.json();
        return { res, json };
      })
      .then(({ res, json }) => {
        if (cancelled) return;
        if (!res.ok || !json.success) {
          throw new Error(json.error ?? 'Gagal memuat riwayat pesan.');
        }
        setMessages((json.data?.messages ?? []) as ChatMessage[]);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal memuat pesan chat.',
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingMessages(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [supabaseConfigured, selectedSessionId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Supabase Realtime subscription untuk pesan & sesi baru
  useEffect(() => {
    if (!supabaseConfigured) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    const channel = supabase
      .channel('freshflow-admin-live-chat')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages' },
        (payload) => {
          const newMsg = payload.new as ChatMessage;
          if (newMsg.session_id === selectedSessionId) {
            setMessages((prev) => mergeUniqueMessages(prev, [newMsg]));
          }
          void fetchSessions();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_sessions' },
        () => {
          void fetchSessions();
        },
      )
      .subscribe((status) => {
        setRealtimeConnected(status === 'SUBSCRIBED');
      });

    return () => {
      setRealtimeConnected(false);
      void supabase.removeChannel(channel);
    };
  }, [supabaseConfigured, selectedSessionId, fetchSessions]);

  const selectedSession = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) ?? null,
    [sessions, selectedSessionId],
  );

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.client_name.toLowerCase().includes(q) ||
        s.topic.toLowerCase().includes(q) ||
        (s.client_contact ?? '').toLowerCase().includes(q)
      );
    });
  }, [sessions, statusFilter, searchQuery]);

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSession || !replyText.trim() || sending) return;

    setSending(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/chat/sessions/${selectedSession.id}/messages`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sender_role: 'admin',
            sender_name: adminName.trim() || 'Tim FreshFlow',
            content: replyText.trim(),
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? 'Gagal mengirim balasan.');
      }

      const created = json.data as ChatMessage;
      setMessages((prev) => mergeUniqueMessages(prev, [created]));
      setReplyText('');
      void fetchSessions();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengirim balasan.',
      );
    } finally {
      setSending(false);
    }
  };

  const handleToggleSessionStatus = async (session: ChatSession) => {
    if (updatingStatus) return;
    const nextStatus: ChatSessionStatus =
      session.status === 'open' ? 'closed' : 'open';
    setUpdatingStatus(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/chat/sessions/${session.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? 'Gagal memperbarui status sesi.');
      }
      await fetchSessions();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memperbarui status sesi.',
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  if (!supabaseConfigured) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <MessageSquare className="mx-auto h-10 w-10 text-slate-300" />
        <h3 className="mt-3 text-base font-semibold text-slate-900">
          Live Chat Membutuhkan Koneksi Supabase
        </h3>
        <p className="mt-1 text-sm text-slate-500">
          Lengkapi konfigurasi Supabase di <code>.env.local</code> dan jalankan
          migrasi <code>002_live_chat_client.sql</code> untuk mengaktifkan chat
          real-time client.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-lg font-semibold">Percakapan pelanggan</h2>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label
              htmlFor="admin-display-name"
              className="text-xs font-medium text-slate-600"
            >
              Nama admin
            </label>
            <input
              id="admin-display-name"
              type="text"
              value={adminName}
              onChange={(e) => setAdminName(e.target.value)}
              placeholder="Tim FreshFlow"
              className="w-36 rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
              realtimeConnected
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            {realtimeConnected ? 'Realtime Aktif' : 'Sinkronisasi Manual'}
          </span>

          <button
            type="button"
            onClick={() => void fetchSessions()}
            disabled={loadingSessions}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingSessions ? 'animate-spin' : ''}`}
            />
            Perbarui pesan
          </button>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <p className="font-medium">{errorMsg}</p>
          {errorMsg.toLowerCase().includes('chat_sessions') && (
            <p className="mt-1 text-rose-700">
              Pastikan SQL dari{' '}
              <code>supabase/migrations/002_live_chat_client.sql</code> sudah
              dijalankan di Supabase SQL Editor.
            </p>
          )}
        </div>
      )}

      {/* Split Pane: Daftar Sesi & Ruang Chat */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Sidebar Daftar Sesi */}
        <div className="flex max-h-[42dvh] min-h-64 flex-col rounded-xl border border-slate-200 bg-white lg:col-span-4 lg:h-[580px] lg:max-h-none">
          <div className="space-y-2 border-b border-slate-200 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-3.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Cari pelanggan atau topik"
                placeholder="Cari nama atau topik"
                className="w-full rounded-lg border border-slate-200 py-1.5 pr-3 pl-8 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex gap-1.5">
              {(
                [
                  { key: 'all', label: 'Semua' },
                  { key: 'open', label: 'Aktif' },
                  { key: 'closed', label: 'Selesai' },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={statusFilter === item.key}
                  onClick={() => setStatusFilter(item.key)}
                  className={`flex-1 rounded-md px-2 py-1 text-xs font-medium transition ${
                    statusFilter === item.key
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
            {filteredSessions.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-slate-500">
                <MessageSquare className="mb-2 h-8 w-8 text-slate-300" />
                {sessions.length ? 'Tidak ada percakapan yang cocok.' : 'Belum ada percakapan.'}
                <span className="mt-1 text-xs text-slate-400">
                  {sessions.length ? 'Ubah pencarian atau filter.' : 'Pelanggan bisa memilih “Hubungi tim” di bagian atas.'}
                </span>
              </div>
            ) : (
              filteredSessions.map((session) => {
                const isSelected = session.id === selectedSessionId;
                return (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => setSelectedSessionId(session.id)}
                    className={`w-full p-3 text-left transition ${
                      isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {session.client_name}
                      </p>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                          session.status === 'open'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {session.status === 'open' ? 'Aktif' : 'Selesai'}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs font-medium text-emerald-700">
                      {session.topic}
                    </p>
                    <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="truncate">
                        {session.last_message?.content ?? 'Belum ada pesan'}
                      </span>
                      <span className="shrink-0">
                        {formatChatTimestamp(session.last_message_at)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Panel Percakapan Aktif */}
        <div className={`${selectedSession ? 'flex' : 'hidden lg:flex'} h-[65dvh] flex-col rounded-xl border border-slate-200 bg-white lg:col-span-8 lg:h-[580px]`}>
          {!selectedSession ? (
            <div className="flex h-full flex-col items-center justify-center p-8 text-center text-sm text-slate-500">
              <MessageSquare className="mb-3 h-10 w-10 text-slate-300" />
              Pilih percakapan untuk membalas pesan.
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      {selectedSession.client_name}
                    </h3>
                    {selectedSession.client_contact && (
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                        {selectedSession.client_contact}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    Topik: {selectedSession.topic}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleToggleSessionStatus(selectedSession)}
                  disabled={updatingStatus}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                    selectedSession.status === 'open'
                      ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      : 'bg-emerald-600 text-white hover:bg-emerald-700'
                  }`}
                >
                  {selectedSession.status === 'open' ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      Tandai Selesai
                    </>
                  ) : (
                    <>
                      <RotateCcw className="h-3.5 w-3.5" />
                      Buka Kembali
                    </>
                  )}
                </button>
              </div>

              {/* Messages Feed */}
              <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/70 p-4">
                {loadingMessages && messages.length === 0 ? (
                  <p className="text-center text-xs text-slate-500">
                    Memuat riwayat pesan...
                  </p>
                ) : messages.length === 0 ? (
                  <p className="text-center text-xs text-slate-500">
                    Belum ada pesan pada sesi ini. Kirim sapaan pertama ke client!
                  </p>
                ) : (
                  messages.map((msg) => {
                    const isAdmin = msg.sender_role === 'admin';
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${isAdmin ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-xs shadow-2xs ${
                            isAdmin
                              ? 'rounded-br-xs bg-emerald-600 text-white'
                              : 'rounded-bl-xs border border-slate-200 bg-white text-slate-800'
                          }`}
                        >
                          <div
                            className={`mb-1 flex items-center gap-1.5 text-xs font-medium ${
                              isAdmin ? 'text-emerald-100' : 'text-slate-500'
                            }`}
                          >
                            {isAdmin ? (
                              <ShieldCheck className="h-3 w-3" />
                            ) : (
                              <User className="h-3 w-3" />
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

              {/* Reply Input */}
              <form
                onSubmit={(e) => void handleSendReply(e)}
                className="flex items-center gap-2 border-t border-slate-200 bg-white p-3"
              >
                <input
                  type="text"
                  aria-label="Balasan untuk pelanggan"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  disabled={selectedSession.status === 'closed' || sending}
                  placeholder={
                    selectedSession.status === 'closed'
                      ? 'Sesi sudah ditutup. Klik "Buka Kembali" untuk membalas.'
                      : 'Tulis balasan untuk client...'
                  }
                  className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
                />
                <button
                  type="submit"
                  disabled={
                    selectedSession.status === 'closed' ||
                    !replyText.trim() ||
                    sending
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  Kirim
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
