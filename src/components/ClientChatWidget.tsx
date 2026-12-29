'use client';

import { ArrowRight, MessageCircle, Plus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ChatAccess, Conversation } from '@/lib/domain/chat';
import { ChatThread } from './ChatThread';
import { chatRequest, useChatResource } from './useChatResource';

interface ClientChatProps {
  onClose?: () => void;
  onSessionCreated?: () => void;
}

export function ClientChatWidget({ onSessionCreated }: ClientChatProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => { setOpen(true); dialog.current?.showModal(); }}
        className="toolbar-button" aria-label="Hubungi tim" aria-haspopup="dialog" title="Hubungi tim">
        <MessageCircle size={19} aria-hidden="true" />
        <span className="hidden min-[430px]:inline sm:hidden md:inline">Hubungi tim</span>
      </button>
      <dialog ref={dialog} onClose={() => setOpen(false)} aria-label="Hubungi tim FreshFlow"
        className="fixed inset-0 m-auto h-[40rem] max-h-[92dvh] w-[28rem] max-w-[94vw] rounded-2xl bg-white shadow-2xl backdrop:bg-slate-950/40">
        {open && <ClientChat onClose={() => dialog.current?.close()} onSessionCreated={onSessionCreated} />}
      </dialog>
    </>
  );
}

const inputStyle = 'mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-normal text-slate-900';

export function ClientChat({ onClose, onSessionCreated }: ClientChatProps) {
  const access = useChatResource<ChatAccess>('/api/chat/access');
  const id = access.data?.clientId;
  const thread = useChatResource<Conversation>(id ? '/api/chat/sessions/' + id : null, id ? 'chat-' + id : undefined);
  const session = thread.data?.session;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const failed = access.error || thread.error;

  async function start(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    if (!String(fields.client_name).trim() || !String(fields.topic).trim()) {
      setError('Isi nama dan topik percakapan.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await chatRequest('/api/chat/sessions', 'POST', fields);
      access.reload();
      onSessionCreated?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (busy) return;
    if (session?.status === 'open' &&
        !window.confirm('Mulai percakapan baru? Riwayat ini tidak akan tampil lagi di perangkat Anda.')) return;
    setError('');
    setBusy(true);
    try {
      await chatRequest('/api/chat/access?role=client', 'DELETE');
      access.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden bg-white text-slate-900">
      <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3 sm:px-6">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700">
          <MessageCircle size={22} aria-hidden="true" />
        </span>
        <div className="mr-auto min-w-0">
          <h2 className="truncate text-lg font-bold">{session?.topic ?? 'Hubungi tim FreshFlow'}</h2>
          {session && <p className="text-xs text-slate-500">{session.status === 'closed' ? 'Selesai' :
            thread.realtime ? 'Terhubung langsung' : 'Pembaruan otomatis'}</p>}
        </div>
        {session?.status === 'open' && (
          <button type="button" onClick={reset} className="toolbar-button" title="Percakapan baru" aria-label="Mulai percakapan baru">
            <Plus size={18} aria-hidden="true" />
          </button>
        )}
        {onClose && <button type="button" onClick={onClose} aria-label="Tutup jendela chat" className="toolbar-button">
          <X size={18} aria-hidden="true" />
        </button>}
      </div>
      {access.data?.mode === 'local' && (
        <p className="bg-amber-50 px-4 py-2 text-xs text-amber-900 sm:px-6">Uji lokal · Pesan hilang saat server dimulai ulang.</p>
      )}
      {error && <p role="alert" className="bg-rose-50 px-4 py-2 text-sm text-rose-800">{error}</p>}
      {failed && (
        <div role="alert" className="bg-rose-50 px-4 py-2 text-sm text-rose-900">
          {failed.message}{' '}
          {thread.error?.status === 404 || thread.error?.status === 403
            ? <button type="button" onClick={reset} className="font-semibold underline">Mulai lagi</button>
            : <button type="button" onClick={() => { access.reload(); thread.reload(); }} className="font-semibold underline">Coba lagi</button>}
        </div>
      )}
      {access.loading || thread.loading ? (
        <p role="status" className="m-auto p-6 text-sm text-slate-600">Memuat percakapan…</p>
      ) : access.data?.mode === 'disabled' ? (
        <p role="status" className="m-auto p-6 text-center text-sm text-slate-600">Layanan chat belum tersedia. Silakan coba lagi nanti.</p>
      ) : session && thread.data ? (
        <ChatThread key={session.id} session={session} messages={thread.data.messages}
          onChange={thread.reload} onNewChat={reset} />
      ) : !id && access.data && (
        <form onSubmit={start} className="flex flex-1 flex-col gap-4 overflow-y-auto p-5 text-sm font-medium sm:p-6">
          <label>Nama Anda
            <input name="client_name" required autoComplete="name" maxLength={100} placeholder="Nama lengkap" className={inputStyle} />
          </label>
          <label>Kontak <span className="font-normal text-slate-500">(opsional)</span>
            <input name="client_contact" maxLength={120} placeholder="Nomor WhatsApp atau email" className={inputStyle} />
          </label>
          <label>Topik
            <input name="topic" required maxLength={150} defaultValue="Stok dan pesanan" className={inputStyle} />
          </label>
          <label>Pesan pertama <span className="font-normal text-slate-500">(opsional)</span>
            <textarea name="initial_message" rows={3} maxLength={2000}
              placeholder="Apa yang ingin Anda tanyakan?" className={inputStyle} />
          </label>
          <button type="submit" disabled={busy} className="primary-button mt-auto w-full">
            {busy ? 'Menghubungkan…' : 'Mulai percakapan'} <ArrowRight size={18} aria-hidden="true" />
          </button>
        </form>
      )}
    </div>
  );
}
