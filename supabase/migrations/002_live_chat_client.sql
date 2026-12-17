-- FreshFlow AI — Fitur Live Chat Client <-> Admin/Tim
-- Skema PostgreSQL untuk Supabase (Realtime + Penyimpanan Riwayat Pesan)

create extension if not exists pgcrypto;

-- 1. Sesi Percakapan Client
create table if not exists public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  client_name text not null,
  client_contact text,
  topic text not null default 'Konsultasi Umum',
  status text not null default 'open' check (status in ('open', 'closed')),
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Pesan dalam Sesi Chat
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions(id) on delete cascade,
  sender_role text not null check (sender_role in ('client', 'admin')),
  sender_name text not null,
  content text not null,
  created_at timestamptz not null default now()
);

-- Index untuk query daftar sesi & riwayat pesan
create index if not exists idx_chat_sessions_last_message
  on public.chat_sessions (last_message_at desc);

create index if not exists idx_chat_messages_session_created
  on public.chat_messages (session_id, created_at asc);

-- Trigger updated_at pada chat_sessions (memakai fungsi set_updated_at jika sudah ada)
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_chat_sessions_updated_at on public.chat_sessions;
create trigger trg_chat_sessions_updated_at
  before update on public.chat_sessions
  for each row execute function public.set_updated_at();

-- Trigger otomatis memperbarui last_message_at saat pesan baru masuk
create or replace function public.touch_chat_session_last_message()
returns trigger
language plpgsql
as $$
begin
  update public.chat_sessions
  set last_message_at = new.created_at
  where id = new.session_id;
  return new;
end;
$$;

drop trigger if exists trg_chat_messages_touch_session on public.chat_messages;
create trigger trg_chat_messages_touch_session
  after insert on public.chat_messages
  for each row execute function public.touch_chat_session_last_message();

-- Row Level Security (RLS) terbuka untuk prototipe (selaras dengan migrasi 001)
alter table public.chat_sessions enable row level security;
alter table public.chat_messages enable row level security;

drop policy if exists "Prototype allow all on chat_sessions" on public.chat_sessions;
create policy "Prototype allow all on chat_sessions"
  on public.chat_sessions for all
  using (true)
  with check (true);

drop policy if exists "Prototype allow all on chat_messages" on public.chat_messages;
create policy "Prototype allow all on chat_messages"
  on public.chat_messages for all
  using (true)
  with check (true);

-- Aktifkan Supabase Realtime untuk kedua tabel
do $$
begin
  alter publication supabase_realtime add table public.chat_sessions;
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.chat_messages;
exception
  when duplicate_object then null;
end $$;
