-- Jalankan setelah 002. Hanya API server boleh mengakses isi percakapan.
begin;

drop policy if exists "Prototype allow all on chat_sessions" on public.chat_sessions;
drop policy if exists "Prototype allow all on chat_messages" on public.chat_messages;
revoke all on public.chat_sessions, public.chat_messages from public, anon, authenticated;
grant select, insert, update on public.chat_sessions to service_role;
grant select, insert on public.chat_messages to service_role;

-- Simpan sesi dan pesan awal dalam satu transaksi.
create or replace function public.start_client_chat(
  client text, contact text, subject text, initial_message text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  s public.chat_sessions;
  m public.chat_messages;
begin
  insert into public.chat_sessions (client_name, client_contact, topic)
  values (client, contact, subject) returning * into s;
  if initial_message <> '' then
    insert into public.chat_messages (session_id, sender_role, sender_name, content)
    values (s.id, 'client', client, initial_message) returning * into m;
  end if;
  return jsonb_build_object('session', s, 'messages',
    case when m.id is null then '[]'::jsonb else jsonb_build_array(m) end);
end;
$$;
revoke all on function public.start_client_chat(text,text,text,text) from public, anon, authenticated;
grant execute on function public.start_client_chat(text,text,text,text) to service_role;

-- Jangan izinkan pesan masuk bersamaan dengan penutupan sesi.
create or replace function public.check_chat_open()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform 1 from public.chat_sessions where id = new.session_id and status = 'open' for update;
  if not found then
    raise exception 'Sesi chat sudah ditutup' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_check_chat_open on public.chat_messages;
create trigger trg_check_chat_open before insert on public.chat_messages
  for each row execute function public.check_chat_open();

-- Migrasi 002 sudah memperbarui sesi saat pesan masuk. Broadcast hanya sinyal,
-- tanpa isi pesan, identitas pengirim, atau kontak pelanggan.
create or replace function public.notify_chat_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'changed', 'chat-inbox', false);
  perform realtime.send('{}'::jsonb, 'changed', 'chat-' || new.id::text, false);
  return new;
end;
$$;
revoke all on function public.notify_chat_change() from public, anon, authenticated;
drop trigger if exists trg_notify_chat_change on public.chat_sessions;
create trigger trg_notify_chat_change after insert or update on public.chat_sessions
  for each row execute function public.notify_chat_change();

create or replace view public.chat_inbox with (security_invoker = true) as
select s.*,
  (select to_jsonb(m) from public.chat_messages m where m.session_id = s.id
    order by m.created_at desc, m.id desc limit 1) as last_message,
  (select count(*) from public.chat_messages m where m.session_id = s.id) as message_count
from public.chat_sessions s;
revoke all on public.chat_inbox from public, anon, authenticated;
grant select on public.chat_inbox to service_role;

commit;
