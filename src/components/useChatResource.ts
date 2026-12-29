'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export class ChatError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

export async function chatRequest<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  try {
    const res = await fetch(url, {
      method, cache: 'no-store', signal: AbortSignal.timeout(15000),
      ...(body !== undefined && {
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) throw new ChatError(json.error || 'Permintaan gagal.', res.status);
    return json.data;
  } catch (err) {
    if (err instanceof ChatError) throw err;
    throw new ChatError('Tidak dapat terhubung. Periksa koneksi dan coba lagi.');
  }
}

interface Snapshot<T> {
  url: string;
  data?: T;
  error?: ChatError;
}

// Ignore responses for an old URL, including replies arriving after a session switch.
export function useChatResource<T>(url: string | null, topic?: string) {
  const [snapshot, setSnapshot] = useState<Snapshot<T>>();
  const [connected, setConnected] = useState<string>();
  const refresh = useRef<() => void>(() => {});
  const reload = useCallback(() => refresh.current(), []);

  useEffect(() => {
    if (!url) return;
    let active = true;
    let pending = false;
    let dirty = false;
    let live = false;
    let timer: ReturnType<typeof setTimeout>;
    const path = url;

    async function load() {
      if (!active) return;
      if (pending) {
        dirty = true;
        return;
      }
      clearTimeout(timer);
      pending = true;
      try {
        const data = await chatRequest<T>(path);
        if (active) setSnapshot({ url: path, data });
      } catch (err) {
        if (active) setSnapshot(prev => ({
          url: path, error: err as ChatError,
          data: prev?.url === path && !(err instanceof ChatError && [401, 403, 404].includes(err.status))
            ? prev.data : undefined,
        }));
      } finally {
        pending = false;
        if (active && (dirty || topic)) {
          timer = setTimeout(load, dirty ? 0 : live ? 15000 : 2500);
        }
        dirty = false;
      }
    }

    refresh.current = load;
    void load();
    const supabase = topic ? getSupabaseBrowserClient() : null;
    const channel = topic && supabase
      ? supabase.channel(topic)
        .on('broadcast', { event: 'changed' }, () => void load())
        .subscribe(status => {
          if (!active) return;
          live = status === 'SUBSCRIBED';
          setConnected(live ? topic : undefined);
          void load();
        })
      : null;
    function resume() {
      if (document.visibilityState === 'visible') void load();
    }
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    return () => {
      active = false;
      refresh.current = () => {};
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
      if (channel) void supabase?.removeChannel(channel);
    };
  }, [url, topic]);

  const current = snapshot?.url === url ? snapshot : undefined;
  return {
    data: current?.data,
    error: current?.error,
    loading: !!url && !current,
    realtime: !!topic && connected === topic,
    reload,
  };
}
