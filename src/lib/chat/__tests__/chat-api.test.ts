import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as access, POST as login, DELETE as logout } from '@/app/api/chat/access/route';
import { GET as inbox, POST as create } from '@/app/api/chat/sessions/route';
import { GET as history, PATCH as changeStatus } from '@/app/api/chat/sessions/[id]/route';
import { POST as send } from '@/app/api/chat/sessions/[id]/messages/route';
import { chatMode } from '../access';

function request(method: string, cookie = '', data?: unknown, query = '') {
  return new NextRequest('http://localhost/api/chat/access' + query, {
    method, headers: { cookie, 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
}

function cookieFrom(response: Response) {
  return response.headers.get('set-cookie')!.split(';')[0];
}

async function start() {
  const res = await create(request('POST', '', { client_name: ' Rina ', initial_message: ' Halo ' }));
  expect(res.status).toBe(201);
  const { session, messages } = (await res.json()).data;
  const cookie = cookieFrom(res);
  return { cookie, session, messages, context: { params: Promise.resolve({ id: session.id }) } };
}

async function admin() {
  return cookieFrom(await login(request('POST', '', { key: 'test-only-key' })));
}

describe('chat pelanggan dan admin', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    vi.stubEnv('CHAT_ADMIN_KEY', 'test-only-key');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('menyimpan pesan awal dan menampilkan balasan pada sesi yang sama', async () => {
    const { cookie, session, messages, context } = await start();
    expect(messages).toMatchObject([{ sender_name: 'Rina', content: 'Halo', sender_role: 'client' }]);
    expect((await access(request('GET', cookie)).json()).data.clientId).toBe(session.id);
    const key = await admin();
    const reply = await send(request('POST', key, { sender_role: 'admin', content: 'Selamat pagi' }), context);
    expect(reply.status).toBe(201);
    const followUp = await send(request('POST', cookie, {
      sender_role: 'client', sender_name: 'Nama lain', content: 'Terima kasih',
    }), context);
    expect((await followUp.json()).data.sender_name).toBe('Rina');
    const res = await history(request('GET', cookie), context);
    expect((await res.json()).data.messages).toMatchObject([
      { content: 'Halo' }, { content: 'Selamat pagi' }, { content: 'Terima kasih' },
    ]);
    const list = await inbox(request('GET', key));
    expect((await list.json()).data).toContainEqual(expect.objectContaining({
      id: session.id, message_count: 3, last_message: expect.objectContaining({ content: 'Terima kasih' }),
    }));
  });

  it('menolak akses silang, perubahan status dan balasan admin dari pelanggan', async () => {
    const { cookie, context } = await start();
    const other = await start();
    expect((await inbox(request('GET', cookie))).status).toBe(401);
    expect((await history(request('GET', other.cookie), context)).status).toBe(403);
    expect((await send(request('POST', other.cookie, { sender_role: 'client', content: 'Halo' }), context)).status).toBe(403);
    expect((await send(request('POST', cookie, { sender_role: 'admin', content: 'Halo' }), context)).status).toBe(403);
    expect((await changeStatus(request('PATCH', cookie, { status: 'closed' }), context)).status).toBe(403);
  });

  it('menolak pesan setelah ditutup dan menerima lagi setelah dibuka', async () => {
    const { cookie, context } = await start();
    const key = await admin();
    const update = (status: string) => changeStatus(request('PATCH', key, { status }), context);
    const message = () => send(request('POST', cookie, { sender_role: 'client', content: 'Tes' }), context);
    expect((await update('closed')).status).toBe(200);
    expect((await message()).status).toBe(409);
    expect((await update('open')).status).toBe(200);
    expect((await message()).status).toBe(201);
  });

  it('menolak nama kosong, pesan kosong dan pesan terlalu panjang', async () => {
    expect((await create(request('POST', '', { client_name: '   ' }))).status).toBe(400);
    const { cookie, context } = await start();
    for (const content of ['  ', 'a'.repeat(2001)]) {
      expect((await send(request('POST', cookie, { sender_role: 'client', content }), context)).status).toBe(400);
    }
  });

  it('memeriksa kunci, masa berlaku dan penghapusan cookie admin', async () => {
    vi.useFakeTimers();
    expect((await login(request('POST', '', { key: 'salah' }))).status).toBe(401);
    const key = await admin();
    expect((await inbox(request('GET', key))).status).toBe(200);
    expect((await inbox(request('GET', key + '0'))).status).toBe(401);
    const end = logout(request('DELETE', key, undefined, '?role=admin'));
    expect(end.headers.get('set-cookie')).toMatch(/ff_admin=;.*Max-Age=0.*HttpOnly/i);
    vi.advanceTimersByTime(8 * 3600 * 1000);
    expect((await inbox(request('GET', key))).status).toBe(401);
  });

  it('tidak memakai penyimpanan sementara di produksi atau saat Supabase belum lengkap', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(chatMode()).toBe('disabled');
    expect((await create(request('POST', '', { client_name: 'Rina' }))).status).toBe(503);
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.invalid');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon');
    expect(chatMode()).toBe('disabled');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service');
    expect(chatMode()).toBe('supabase');
    vi.stubEnv('CHAT_ADMIN_KEY', '');
    expect(chatMode()).toBe('disabled');
  });
});
