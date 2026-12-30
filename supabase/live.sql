-- Standort beim Fahren und „ist losgefahren“ bei geschlossener App.
-- Seit 30.12.2026 im echten Projekt eingespielt. In der App ist die Funktion noch ausgeschaltet (README, „Standort beim Fahren“).
-- Das Skript kann gefahrlos mehrfach ausgeführt werden.

-- ---------- Standort: wer in welchem Kanal senden und zuhören darf ----------
-- Dafür entsteht keine Tabelle: Supabase reicht die Nachrichten nur durch und speichert sie nicht.
-- Je Mitfahrer gibt es einen eigenen Kanal: ride/<Gruppe>/<Person am Steuer>/<Person, die zusteigt>
-- So bekommt jeder nur, was für ihn bestimmt ist, auch innerhalb der Gruppe.

-- Zuhören: nur im eigenen Kanal und nur als Mitglied der Gruppe
drop policy if exists "Fahrt: eigene Abholung sehen" on realtime.messages;
create policy "Fahrt: eigene Abholung sehen" on realtime.messages for select to authenticated
  using (
    extension = 'broadcast'
    and split_part((select realtime.topic()), '/', 1) = 'ride'
    and split_part((select realtime.topic()), '/', 5) = ''
    and exists (
      select 1 from public.group_members m
      where m.user_id = (select auth.uid())
        and m.group_id::text = split_part((select realtime.topic()), '/', 2)
        and m.person_id = split_part((select realtime.topic()), '/', 4)
    )
  );

-- Senden: nur als die Person am Steuer, die im Kanal steht, und nur in der eigenen Gruppe
drop policy if exists "Fahrt: eigenen Standort senden" on realtime.messages;
create policy "Fahrt: eigenen Standort senden" on realtime.messages for insert to authenticated
  with check (
    extension = 'broadcast'
    and split_part((select realtime.topic()), '/', 1) = 'ride'
    and split_part((select realtime.topic()), '/', 5) = ''
    and exists (
      select 1 from public.group_members m
      where m.user_id = (select auth.uid())
        and m.group_id::text = split_part((select realtime.topic()), '/', 2)
        and m.person_id = split_part((select realtime.topic()), '/', 3)
    )
  );

-- ---------- Mitteilungen bei geschlossener App ----------
-- Eine Zeile je Handy, auf dem jemand sie eingeschaltet hat: die Kennung bei Firebase und der Schlüssel, mit dem die Texte
-- verschlüsselt werden, damit Google sie nicht lesen kann (supabase/functions/ride-push). Kein Standort, kein Verlauf.
-- Die Zeile verschwindet beim Ausschalten, beim Abmelden, mit dem Konto und wenn die App gelöscht wurde.
create table if not exists public.push_devices (
  fid text primary key check (fid ~ '^[A-Za-z0-9_-]{16,40}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null check (key ~ '^[A-Za-z0-9+/]{43}=$'), -- 32 Byte in Base64
  seen_at timestamptz not null default now(),
  pushed_at timestamptz
);
create index if not exists push_devices_user on public.push_devices (user_id);

-- Niemand liest oder ändert die Tabelle direkt, nur über die Funktionen darunter
alter table public.push_devices enable row level security;
revoke all on public.push_devices from public, anon, authenticated;
grant select, delete, update (pushed_at) on public.push_devices to service_role;

-- Dieses Handy anmelden. Gehörte es vorher zu einem anderen Konto, zählt ab jetzt das neue. Höchstens 5 Handys je Konto.
create or replace function public.push_on(p_fid text, p_key text) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  if auth.uid() is null then raise exception 'Bitte melde dich an.'; end if;
  insert into public.push_devices (fid, user_id, key) values (p_fid, auth.uid(), p_key)
    on conflict (fid) do update set user_id = excluded.user_id, key = excluded.key, seen_at = clock_timestamp();
  delete from public.push_devices where user_id = auth.uid()
    and fid not in (select d.fid from public.push_devices d where d.user_id = auth.uid() order by d.seen_at desc limit 5);
end $fn$;

create or replace function public.push_off(p_fid text) returns void
language sql security definer set search_path = '' as $fn$
  delete from public.push_devices where fid = p_fid and user_id = auth.uid();
$fn$;

-- An welche Handys darf p_sender in dieser Gruppe gerade schreiben? Nur für die Funktion ride-push auf dem Server.
create or replace function public.push_targets(p_sender uuid, p_group uuid, p_people text[]) returns table (person_id text, fid text, key text)
language sql security definer set search_path = '' as $fn$
  update public.push_devices d set pushed_at = now()
  from public.group_members r
  where r.group_id = p_group and r.person_id = any (p_people) and r.user_id <> p_sender and d.user_id = r.user_id
    and exists (select 1 from public.group_members s where s.group_id = p_group and s.user_id = p_sender and s.person_id is not null)
    and (d.pushed_at is null or d.pushed_at < now() - interval '20 seconds')
  returning r.person_id, d.fid, d.key;
$fn$;

revoke execute on function public.push_on(text, text), public.push_off(text), public.push_targets(uuid, uuid, text[]) from public, anon, authenticated;
grant execute on function public.push_on(text, text), public.push_off(text) to authenticated;
grant execute on function public.push_targets(uuid, uuid, text[]) to service_role;
