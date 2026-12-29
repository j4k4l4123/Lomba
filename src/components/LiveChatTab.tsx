'use client';

import {
  Check, CheckCircle2, Copy, ExternalLink, LogOut, MessageSquare,
  Radio, RefreshCw, RotateCcw, Search,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatChatTimestamp, type ChatAccess, type Conversation } from '@/lib/domain/chat';
import type { ChatSession, ChatSessionStatus, ChatSessionWithPreview } from '@/lib/domain/types';
import { ChatThread } from './ChatThread';
import { chatRequest, useChatResource } from './useChatResource';

interface LiveChatTabProps {
  onOpenCountChange: (count: number) => void;
}

function ShareChat() {
  const [copied, setCopied] = useState(false);
  const [manualLink, setManualLink] = useState('');
  async function copyLink() {
    const link = new URL('/chat', window.location.origin).href;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setManualLink('');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setManualLink(link);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <a href="/chat" target="_blank" rel="noopener noreferrer" className="toolbar-button">
        <ExternalLink size={16} aria-hidden="true" /> Buka chat pelanggan
      </a>
      <button type="button" onClick={copyLink} className="primary-button" aria-live="polite">
        {copied ? <Check size={16} /> : <Copy size={16} />}
        {copied ? 'Tautan disalin' : 'Salin tautan chat'}
      </button>
      {manualLink && <input aria-label="Tautan chat untuk disalin" readOnly value={manualLink}
        onFocus={e => e.target.select()} className="w-full rounded-lg border border-slate-200 px-3" />}
    </div>
  );
}

export function LiveChatTab({ onOpenCountChange }: LiveChatTabProps) {
  const access = useChatResource<ChatAccess>('/api/chat/access');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const key = new FormData(e.currentTarget).get('key');
      await chatRequest('/api/chat/access', 'POST', { key });
      access.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setError('');
    try {
      await chatRequest('/api/chat/access?role=admin', 'DELETE');
      onOpenCountChange(0);
      access.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (access.loading) return <p role="status">Memuat inbox…</p>;
  if (!access.data || access.data.mode === 'disabled') {
    return (
      <div className="panel space-y-3 p-6">
        <h2 className="font-bold">Layanan chat belum tersedia</h2>
        <p className="text-sm">{access.error?.message ??
          'Atur URL Supabase, SUPABASE_SERVICE_ROLE_KEY dan CHAT_ADMIN_KEY di server, lalu jalankan migrasi 002 dan 005.'}</p>
        <button type="button" className="toolbar-button" onClick={access.reload}>Coba lagi</button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {access.data.mode === 'local' && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Mode uji lokal. Buka chat pelanggan di tab lain untuk mencoba. Pesan hilang saat server dimulai ulang.
        </p>
      )}
      {error && <p role="alert" className="text-rose-800">{error}</p>}
      {access.data.admin ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ShareChat />
            {!access.data.preview && (
              <button type="button" className="toolbar-button" onClick={logout}>
                <LogOut size={16} aria-hidden="true" /> Keluar dari inbox
              </button>
            )}
          </div>
          <Inbox onOpenCountChange={onOpenCountChange} onExpired={access.reload} />
        </>
      ) : (
        <form onSubmit={login} className="panel mx-auto max-w-md space-y-4 p-6">
          <h2 className="text-lg font-bold">Masuk ke inbox pelanggan</h2>
          <label className="block text-sm font-medium">Kunci admin
            <input name="key" type="password" autoComplete="current-password" required
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3" />
          </label>
          <button type="submit" disabled={busy} className="primary-button w-full">Buka inbox</button>
        </form>
      )}
    </div>
  );
}

function Inbox({ onOpenCountChange, onExpired }: LiveChatTabProps & { onExpired: () => void }) {
  const inbox = useChatResource<ChatSessionWithPreview[]>('/api/chat/sessions', 'chat-inbox');
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | ChatSessionStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [adminName, setAdminName] = useState('Tim FreshFlow');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (inbox.error?.status === 401) onExpired();
    if (inbox.data) onOpenCountChange(inbox.data.filter(s => s.status === 'open').length);
  }, [inbox.data, inbox.error, onExpired, onOpenCountChange]);

  const sessions = inbox.data ?? [];
  const q = searchQuery.trim().toLowerCase();
  const filteredSessions = sessions.filter(s =>
    (statusFilter === 'all' || s.status === statusFilter) &&
    [s.client_name, s.topic, s.client_contact].some(text => text?.toLowerCase().includes(q)),
  );
  const selectedSession = filteredSessions.find(s => s.id === selectedSessionId) ?? filteredSessions[0];
  // Keep the active thread pinned when a new arrival reorders the inbox.
  if (selectedSession && selectedSession.id !== selectedSessionId) {
    setSelectedSessionId(selectedSession.id);
  }
  const thread = useChatResource<Conversation>(selectedSession ? '/api/chat/sessions/' + selectedSession.id : null);
  const { reload } = thread;
  const latestId = selectedSession?.last_message?.id;
  useEffect(() => { reload(); }, [latestId, reload]);

  function refresh() {
    inbox.reload();
    thread.reload();
  }

  async function toggleStatus(session: ChatSession) {
    setUpdatingStatus(true);
    setError('');
    try {
      await chatRequest('/api/chat/sessions/' + session.id, 'PATCH', {
        status: session.status === 'open' ? 'closed' : 'open',
      });
      refresh();
    } catch (err) {
      setError((err as Error).message);
      onExpired();
    } finally {
      setUpdatingStatus(false);
    }
  }

  const errorMsg = error || inbox.error?.message || thread.error?.message;
  return (
    <div className="space-y-4">
      <div className="panel flex flex-wrap items-center justify-between gap-3 p-4">
        <h2 className="text-lg font-semibold">Percakapan pelanggan</h2>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">Nama admin
            <input value={adminName} maxLength={100} onChange={e => setAdminName(e.target.value)}
              placeholder="Tim FreshFlow" className="w-36 rounded-lg border border-slate-200 px-2.5 text-xs text-slate-800" />
          </label>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
            <Radio size={16} aria-hidden="true" />
            {inbox.realtime ? 'Terhubung langsung' : 'Pembaruan otomatis'}
          </span>
          <button type="button" onClick={refresh} disabled={inbox.loading} className="toolbar-button">
            <RefreshCw size={16} aria-hidden="true" /> Perbarui pesan
          </button>
        </div>
      </div>
      {errorMsg && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{errorMsg}</p>}

      {/* Split Pane: Daftar Sesi & Ruang Chat */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Sidebar Daftar Sesi */}
        <div className="flex max-h-[42dvh] min-h-64 min-w-0 flex-col rounded-xl border border-slate-200 bg-white lg:col-span-4 lg:h-[clamp(22rem,calc(100dvh-22rem),44rem)] lg:max-h-none">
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
            {inbox.loading ? <p className="p-4 text-sm">Memuat percakapan…</p> : filteredSessions.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-slate-500">
                <MessageSquare className="mb-2 h-8 w-8 text-slate-300" />
                {sessions.length ? 'Tidak ada percakapan yang cocok.' : 'Belum ada percakapan.'}
                <span className="mt-1 text-xs text-slate-400">
                  {sessions.length ? 'Ubah pencarian atau filter.' : 'Bagikan tautan chat kepada pelanggan.'}
                </span>
              </div>
            ) : (
              filteredSessions.map((session) => {
                const isSelected = session.id === selectedSession?.id;
                return (
                  <button
                    key={session.id}
                    type="button"
                    aria-pressed={isSelected}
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
        <div className={`${selectedSession ? 'flex' : 'hidden lg:flex'} h-[65dvh] min-h-80 min-w-0 flex-col rounded-xl border border-slate-200 bg-white lg:col-span-8 lg:h-[clamp(22rem,calc(100dvh-22rem),44rem)]`}>
          {!selectedSession ? (
            <div className="flex h-full flex-col items-center justify-center p-8 text-center text-sm text-slate-500">
              <MessageSquare className="mb-3 h-10 w-10 text-slate-300" />
              Pilih percakapan untuk membalas pesan.
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <div className="flex max-h-2/5 flex-wrap items-center justify-between gap-3 overflow-y-auto border-b border-slate-200 px-4 py-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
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
                    {selectedSession.topic}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void toggleStatus(selectedSession)}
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
              {thread.loading ? (
                <p role="status" className="m-auto p-4 text-sm">Memuat riwayat pesan…</p>
              ) : thread.data && (
                <ChatThread key={selectedSession.id} session={selectedSession} messages={thread.data.messages}
                  adminName={adminName} onChange={refresh} />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
