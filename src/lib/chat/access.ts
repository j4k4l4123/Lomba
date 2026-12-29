import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { NextRequest, NextResponse } from 'next/server';
import type { ChatAccess } from '@/lib/domain/chat';

type Role = 'client' | 'admin';

const local = globalThis as typeof globalThis & { chatSecret?: string };

export function chatMode(): ChatAccess['mode'] {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (url && key && process.env.CHAT_ADMIN_KEY?.trim()) return 'supabase';
  if (process.env.NODE_ENV === 'development' && !url && !key &&
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()) return 'local';
  return 'disabled';
}

function sign(value: string) {
  const secret = process.env.CHAT_ADMIN_KEY?.trim() || (local.chatSecret ??= randomUUID());
  return createHmac('sha256', secret).update(value).digest('base64url');
}

function equal(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function validAdminKey(input: unknown) {
  const key = process.env.CHAT_ADMIN_KEY?.trim();
  return !!key && typeof input === 'string' && equal(input, key);
}

function readSession(request: NextRequest, role: Role) {
  const value = request.cookies.get('ff_' + role)?.value;
  if (!value) return null;
  const [id, expires, signature] = value.split('.');
  if (!id || !signature || !(Number(expires) > Date.now())) return null;
  return equal(signature, sign([role, id, expires].join('.'))) ? id : null;
}

export function setSession(response: NextResponse, role: Role, id: string | null) {
  const maxAge = role === 'admin' ? 8 * 3600 : 30 * 86400;
  const expires = Date.now() + maxAge * 1000;
  const signature = sign([role, id, expires].join('.'));
  response.cookies.set('ff_' + role, id ? [id, expires, signature].join('.') : '', {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
    path: '/api/chat', maxAge: id ? maxAge : 0,
  });
  return response;
}

export function chatAccess(request: NextRequest): ChatAccess {
  const mode = chatMode();
  // The zero-config preview only handles temporary data on a local dev server.
  const preview = mode === 'local' && !process.env.CHAT_ADMIN_KEY?.trim() &&
    ['localhost', '127.0.0.1', '[::1]'].includes(request.nextUrl.hostname);
  return {
    mode,
    admin: preview || readSession(request, 'admin') === 'inbox',
    clientId: readSession(request, 'client'),
    preview,
  };
}
