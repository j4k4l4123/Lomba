import type { NextRequest } from 'next/server';
import { chatAccess, setSession, validAdminKey } from '@/lib/chat/access';
import { apiError, apiOk } from '@/lib/supabase/server';

export function GET(request: NextRequest) {
  const response = apiOk(chatAccess(request));
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!validAdminKey(body?.key)) return apiError('Kunci admin salah.', 401);
  return setSession(apiOk(true), 'admin', 'inbox');
}

export function DELETE(request: NextRequest) {
  const role = request.nextUrl.searchParams.get('role');
  if (role !== 'admin' && role !== 'client') return apiError('Peran tidak valid.');
  return setSession(apiOk(true), role, null);
}
