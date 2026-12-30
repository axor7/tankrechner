-- Tankrechner: Fahrgemeinschaften mit Login, Rollen (Admin/Mitfahrer), Profilen und Änderungsprotokoll
-- Im Supabase-Dashboard ausführen: SQL Editor → New query → alles einfügen → Run.
-- Das Skript kann gefahrlos mehrfach ausgeführt werden (auch über eine ältere Version).
-- Fragt der Editor nach „Row Level Security“: „Run without RLS“ wählen – das Skript schaltet RLS für alle Tabellen selbst ein.

-- ---------- Tabellen ----------

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  data jsonb not null default '{}'::jsonb,           -- gemeinsame Daten (nur Admins ändern)
  version integer not null default 0,                -- für gleichzeitige Änderungen
  invite_code text not null unique,
  created_by uuid default auth.uid() references auth.users(id) on delete set null, -- die Gruppe überlebt das Konto des Erstellers
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.groups alter column created_by drop not null;
alter table public.groups drop constraint if exists groups_created_by_fkey;
alter table public.groups add constraint groups_created_by_fkey foreign key (created_by) references auth.users(id) on delete set null;

create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  display_name text,
  person_id text,                                    -- welche Person bin ich?
  role text not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
alter table public.group_members add column if not exists role text not null default 'member';
do $fn$ begin
  alter table public.group_members add constraint group_members_role_check check (role in ('admin', 'member'));
exception when duplicate_object then null;
end $fn$;
-- Gruppen aus der Zeit vor den Rollen haben noch keinen Admin: Das wird, wer sie erstellt hat
update public.group_members m set role = 'admin'
  from public.groups g where g.id = m.group_id and g.created_by = m.user_id
    and not exists (select 1 from public.group_members a where a.group_id = m.group_id and a.role = 'admin');

-- Jeder Platz gehört höchstens einem Konto (prüft der Server, nicht nur die App). Doppelte: wer zuerst da war, behält ihn.
update public.group_members m set person_id = null
  where exists (select 1 from public.group_members o where o.group_id = m.group_id and o.person_id = m.person_id
    and (o.joined_at, o.user_id) < (m.joined_at, m.user_id));
create unique index if not exists group_members_person_once on public.group_members (group_id, person_id);
-- Selbst angelegte Plätze („Ich bin neu“) heißen u:<Konto> und gehören nur diesem Konto
do $fn$ begin
  alter table public.group_members add constraint group_members_own_person check (person_id is null or person_id not like 'u:%' or person_id = 'u:' || user_id) not valid;
exception when duplicate_object then null;
end $fn$;

-- Eigenes Profil je Mitglied: Adresse, Regelplan, einzelne Tage, „bezahlt“-Meldungen
create table if not exists public.member_profiles (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null default auth.uid(),          -- ohne Verweis aufs Konto: Fahrten und Zahlungen bleiben für die Abrechnung, siehe „Konto löschen“
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
alter table public.member_profiles drop constraint if exists member_profiles_user_id_fkey;
do $fn$ begin
  alter table public.member_profiles add constraint member_profiles_object check (jsonb_typeof(data) = 'object') not valid;
exception when duplicate_object then null;
end $fn$;

-- Änderungsprotokoll (sehen nur Admins)
create table if not exists public.group_log (
  id bigserial primary key,
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid default auth.uid() references auth.users(id) on delete set null,
  actor text,
  action text not null,
  at timestamptz not null default now()
);
create index if not exists group_log_group_at on public.group_log (group_id, at desc);

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.member_profiles enable row level security;
alter table public.group_log enable row level security;

-- Zugriff für angemeldete Nutzer (was genau erlaubt ist, regeln die Policies unten).
-- Nicht angemeldete Besucher (anon) bekommen keinen Zugriff.
revoke all on public.groups, public.group_members, public.member_profiles, public.group_log from anon;
revoke update on public.group_members from authenticated;
grant select, delete on public.groups to authenticated;
grant select, delete on public.group_members to authenticated;
grant update (person_id, display_name) on public.group_members to authenticated;  -- die Rolle darf man nicht selbst ändern
grant select, insert, update on public.member_profiles to authenticated;
grant select, insert on public.group_log to authenticated;
grant usage, select on sequence public.group_log_id_seq to authenticated;

-- ---------- Hilfsfunktionen ----------

-- Kurzer Einladungscode zum Abtippen: 6 Zeichen ohne Verwechsler (kein 0/O, 1/I/L)
create or replace function public.new_invite_code() returns text
language plpgsql volatile set search_path = public as $fn$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code text;
begin
  loop
    code := '';
    for i in 1..6 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.groups where upper(invite_code) = code);
  end loop;
  return code;
end $fn$;
alter table public.groups alter column invite_code set default public.new_invite_code();

create or replace function public.is_group_member(gid uuid) returns boolean
language sql stable security definer set search_path = public as $fn$
  select exists (select 1 from public.group_members where group_id = gid and user_id = auth.uid());
$fn$;

create or replace function public.is_group_admin(gid uuid) returns boolean
language sql stable security definer set search_path = public as $fn$
  select exists (select 1 from public.group_members where group_id = gid and user_id = auth.uid() and role = 'admin');
$fn$;

-- ---------- Wenn jemand geht ----------

-- Verlassen, entfernt worden oder Konto gelöscht:
--   • Das Profil bleibt für die Abrechnung vergangener Wochen, aber ohne den Text der Adresse. `left` merkt sich Platz und Zeitpunkt.
--   • Es bleibt immer ein Admin; ohne Mitglieder wird die Gruppe gelöscht.
--   • Hat ein Admin jemanden entfernt, gilt der alte Einladungscode nicht mehr – sonst käme die Person damit wieder hinein.
create or replace function public.member_left() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if not exists (select 1 from public.groups where id = old.group_id) then return null; end if; -- ganze Gruppe gelöscht
  update public.member_profiles
    set data = (case when jsonb_typeof(data -> 'address') = 'object' then data #- '{address,label}' else data end) || jsonb_build_object('left', jsonb_build_object('person', old.person_id, 'at', floor(extract(epoch from now()) * 1000)))
    where group_id = old.group_id and user_id = old.user_id;
  if not exists (select 1 from public.group_members where group_id = old.group_id) then
    delete from public.groups where id = old.group_id;
    return null;
  end if;
  if not exists (select 1 from public.group_members where group_id = old.group_id and role = 'admin') then
    update public.group_members set role = 'admin' where group_id = old.group_id
      and user_id = (select user_id from public.group_members where group_id = old.group_id order by joined_at, user_id limit 1);
  end if;
  if auth.uid() <> old.user_id then
    update public.groups set invite_code = public.new_invite_code() where id = old.group_id;
  end if;
  return null;
end $fn$;
drop trigger if exists member_left on public.group_members;
create trigger member_left after delete on public.group_members for each row execute function public.member_left();

-- Verlauf: Wer etwas getan hat, trägt der Server ein
create or replace function public.log_actor() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  new.user_id := auth.uid();
  new.actor := coalesce((select display_name from public.group_members where group_id = new.group_id and user_id = auth.uid()), new.actor);
  return new;
end $fn$;
drop trigger if exists log_actor on public.group_log;
create trigger log_actor before insert on public.group_log for each row execute function public.log_actor();

-- ---------- Konto löschen ----------

-- Mit dem Konto verschwinden Anmeldung, Name, Adresse, PayPal, Auto-Name, Abwesenheitsgründe und die eigenen Einträge im Verlauf.
-- Für die Abrechnung der anderen bleiben Fahrtage, Zahlungen und Verbrauch unter „Gelöschtes Konto“ stehen, dazu der Abholort auf
-- etwa einen Kilometer vergröbert. Das gilt auch, wenn das Konto im Supabase-Dashboard gelöscht wird.

create or replace function public.json_map(j jsonb) returns jsonb
language sql immutable set search_path = public as $fn$
  select case when jsonb_typeof(j) = 'object' then j else '{}'::jsonb end;
$fn$;

create or replace function public.json_items(j jsonb) returns table (value jsonb, pos bigint)
language sql immutable set search_path = public as $fn$
  select * from jsonb_array_elements(case when jsonb_typeof(j) = 'array' then j else '[]'::jsonb end) with ordinality;
$fn$;

-- Schreibweise eines Orts in den Strecken-Schlüsseln (routeKey in js/calc.js): „50.98512,11.02931“.
-- Liegt ein Wert genau zwischen zwei Rundungen, rundet JavaScript mal auf, mal ab: dann beide Schreibweisen. Kein Ort: leer.
create or replace function public.place_keys(a jsonb) returns text[]
language plpgsql immutable set search_path = public as $fn$
begin
  if jsonb_typeof(a -> 'lat') is distinct from 'number' or jsonb_typeof(a -> 'lng') is distinct from 'number' then return '{}'; end if;
  return array(select distinct round((a ->> 'lat')::numeric + x, 5) || ',' || round((a ->> 'lng')::numeric + y, 5)
    from unnest(array[0.000000001, -0.000000001]) x, unnest(array[0.000000001, -0.000000001]) y);
end $fn$;

-- Adresse ohne Text und am vergröberten Ort (moved: { alter Schlüssel: { lat, lng } }), samt der vorigen Adresse
create or replace function public.forget_address(a jsonb, moved jsonb) returns jsonb
language sql immutable set search_path = public as $fn$
  select case when jsonb_typeof(a) = 'object' then
    jsonb_build_object('lat', a -> 'lat', 'lng', a -> 'lng')
    || coalesce((select moved -> k from unnest(public.place_keys(a)) k where moved ? k limit 1), '{}'::jsonb)
    || case when a ? 'at' then jsonb_build_object('at', a -> 'at') else '{}'::jsonb end
    || case when jsonb_typeof(a -> 'before') = 'object' then jsonb_build_object('before', public.forget_address(a -> 'before', moved)) else '{}'::jsonb end
  end;
$fn$;

-- Platz oder Profil: nur, was die Abrechnung braucht. Neue Felder fallen damit von selbst weg.
create or replace function public.forget_person(p jsonb, moved jsonb) returns jsonb
language sql immutable set search_path = public as $fn$
  select coalesce((select jsonb_object_agg(key, value) from jsonb_each(public.json_map(p)) where key in ('id', 'color', 'plan', 'days', 'drive', 'left', 'archivedFrom')), '{}'::jsonb)
    || jsonb_build_object('name', 'Gelöschtes Konto')
    || case when jsonb_typeof(p -> 'address') = 'object' then jsonb_build_object('address', public.forget_address(p -> 'address', moved)) else '{}'::jsonb end
    || case when jsonb_typeof(p -> 'car') = 'object' then jsonb_build_object('car', (p -> 'car') - 'name' #- '{before,name}') else '{}'::jsonb end
    || jsonb_build_object('absences', (select coalesce(jsonb_agg(value - 'reason' order by pos), '[]'::jsonb) from public.json_items(p -> 'absences') where jsonb_typeof(value) = 'object'))
    || case when jsonb_typeof(p -> 'paid') = 'object' then jsonb_build_object('paid', (select coalesce(jsonb_object_agg(key, value - 'by'), '{}'::jsonb) from jsonb_each(p -> 'paid') where jsonb_typeof(value) = 'object')) else '{}'::jsonb end;
$fn$;

-- Eine Person, die in dieser Gruppe war, unkenntlich machen (nach dem Verlassen, p_person: ihr Platz)
create or replace function public.forget_member(p_group uuid, p_user uuid, p_person text, p_names text[]) returns void
language plpgsql security definer set search_path = public as $fn$
declare
  gone constant text := 'Gelöschtes Konto';
  pid constant text := coalesce(p_person, ''); -- '': hatte nie einen Platz
  g jsonb;            -- gemeinsame Daten der Gruppe
  prof jsonb;
  person jsonb;       -- der Platz in den gemeinsamen Daten
  mine boolean;       -- hat den Platz inzwischen niemand anderes übernommen?
  left_at jsonb;      -- wann die Person die Gruppe verlassen hat (ms)
  last_day text;
  names text[];
  keep text[];        -- Orte der anderen: dieselbe Adresse (z. B. Geschwister) bleibt, sonst wären es plötzlich zwei Halte
  moved jsonb := '{}';
  keys text[];
  a jsonb;
  k text;
  n text;
  spot jsonb;
begin
  select data into g from public.groups where id = p_group for update;
  if not found then return; end if; -- war allein, die Gruppe ist mit gelöscht
  select data into prof from public.member_profiles where group_id = p_group and user_id = p_user;
  select value into person from public.json_items(g -> 'persons') where value ->> 'id' = pid limit 1;
  mine := not exists (select 1 from public.group_members where group_id = p_group and person_id = pid);
  left_at := coalesce(prof #> '{left,at}', to_jsonb(floor(extract(epoch from now()) * 1000)));
  last_day := to_char(to_timestamp(left_at::numeric / 1000) at time zone 'Europe/Berlin', 'YYYY-MM-DD');

  -- Orte: auf etwa einen Kilometer gerundet, darin ein zufälliger Punkt. Überall gleich ersetzt, damit die berechneten Kilometer gültig bleiben.
  select coalesce(array_agg(x), '{}') into keep from (
    select unnest(public.place_keys(o)) x from (
      select g -> 'destination' o
      union all select d from public.json_items(g -> 'persons') p, unnest(array[p.value -> 'address', p.value #> '{address,before}']) d where p.value ->> 'id' is distinct from pid
      union all select d from public.member_profiles m, unnest(array[m.data -> 'address', m.data #> '{address,before}']) d where m.group_id = p_group and m.user_id <> p_user
      union all select s.value from jsonb_each(public.json_map(g -> 'weeks')) w, jsonb_each(public.json_map(w.value #> '{snap,addresses}')) s where s.key is distinct from pid or w.key > last_day
    ) others) t;
  for a in
    select prof -> 'address' union all select prof #> '{address,before}'
    union all select person -> 'address' where mine or coalesce(person #> '{address,at}', '0') <= left_at union all select person #> '{address,before}'
    union all select w.value #> array['snap', 'addresses', pid] from jsonb_each(public.json_map(g -> 'weeks')) w where w.key <= last_day
  loop
    keys := public.place_keys(a);
    continue when keys = '{}' or keys && keep or moved ?| keys;
    spot := jsonb_build_object('lat', round(round((a ->> 'lat')::numeric, 2) + ((random() - 0.5) * 0.009)::numeric, 5), 'lng', round(round((a ->> 'lng')::numeric, 2) + ((random() - 0.5) * 0.009)::numeric, 5));
    foreach k in array keys loop
      moved := moved || jsonb_build_object(k, spot);
      foreach n in array array['"', ';', '@'] loop -- Schlüssel stehen am Anfang, nach „;“ oder in optimizedFor nach „@“
        g := replace(g::text, n || k, n || (spot ->> 'lat') || ',' || (spot ->> 'lng'))::jsonb;
      end loop;
    end loop;
  end loop;
  if moved <> '{}' then g := g || '{"route": null, "returnRoute": null}'; end if; -- die gezeichnete Strecke führt bis vor die Tür; wird neu berechnet

  if jsonb_typeof(g -> 'weeks') = 'object' then
    g := jsonb_set(g, '{weeks}', (select coalesce(jsonb_object_agg(w.key, case when w.key > last_day or jsonb_typeof(w.value #> '{snap,addresses}') is distinct from 'object' then w.value else
      jsonb_set(w.value #- array['snap', 'cars', pid, 'name'], array['snap', 'addresses', pid], coalesce(public.forget_address(w.value #> array['snap', 'addresses', pid], moved), 'null'), false) end), '{}') from jsonb_each(g -> 'weeks') w));
  end if;

  -- Namen dieser Person, die in der Gruppe sonst niemand trägt
  select coalesce(array_agg(distinct x), '{}') into names from unnest(p_names || array[prof ->> 'name', case when mine then person ->> 'name' end]
      || array(select distinct actor from public.group_log where group_id = p_group and user_id = p_user)) x
    where lower(trim(x)) not in ('', 'ich', 'mitfahrer') and not exists (select 1 from public.json_items(g -> 'persons') p where p.value ->> 'name' = x and (p.value ->> 'id' is distinct from pid or not mine))
      and not exists (select 1 from public.group_members m where m.group_id = p_group and m.display_name = x);

  if jsonb_typeof(g -> 'payments') = 'object' then
    g := jsonb_set(g, '{payments}', (select coalesce(jsonb_object_agg(key, case when value ->> 'pid' = pid and mine or value ->> 'by' = any(names) then value || jsonb_build_object('by', gone) else value end), '{}') from jsonb_each(g -> 'payments')));
  end if;
  if jsonb_typeof(g -> 'detours') = 'array' then
    g := jsonb_set(g, '{detours}', (select coalesce(jsonb_agg(case when value ->> 'by' = any(names) then value || jsonb_build_object('by', gone) else value end order by pos), '[]') from public.json_items(g -> 'detours')));
  end if;
  if person is not null then
    if mine then -- ab morgen fährt der Platz nicht mehr mit
      person := public.forget_person(person, moved) || jsonb_build_object('archived', true, 'archivedFrom', coalesce(person ->> 'archivedFrom', to_char(now() at time zone 'Europe/Berlin' + interval '1 day', 'YYYY-MM-DD')));
    else -- Platz jetzt bei jemand anderem: nur weg, was dort noch von dieser Person steht
      if coalesce(person -> 'paypalAt', '0') <= left_at then person := person - 'paypal' - 'paypalAt'; end if;
      if jsonb_typeof(person -> 'car') = 'object' and coalesce(person #> '{car,at}', '0') <= left_at then person := person #- '{car,name}'; end if;
      if moved ?| public.place_keys(person -> 'address') then person := jsonb_set(person, '{address}', public.forget_address(person -> 'address', moved)); end if;
      person := person #- '{address,before}' #- '{car,before,name}' || jsonb_build_object('absences', (select coalesce(jsonb_agg(case when coalesce(value -> 'at', '0') <= left_at then value - 'reason' else value end order by pos), '[]')
        from public.json_items(person -> 'absences') where jsonb_typeof(value) = 'object'));
    end if;
    g := jsonb_set(g, '{persons}', (select jsonb_agg(case when value ->> 'id' = pid then person else value end order by pos) from public.json_items(g -> 'persons')));
  end if;
  update public.groups set data = g, version = version + 1, updated_at = now() where id = p_group;

  if p_person is null then delete from public.member_profiles where group_id = p_group and user_id = p_user; -- nie auf einem Platz: nichts abzurechnen
  else update public.member_profiles set data = public.forget_person(data, moved), updated_at = now() where group_id = p_group and user_id = p_user;
  end if;

  -- Verlauf: eigene Einträge ganz weg, fremde über Adresse, Auto oder Krankheit dieser Person auch, sonst nur ihr Name
  delete from public.group_log where group_id = p_group and user_id = p_user;
  foreach n in array names loop
    delete from public.group_log where group_id = p_group and (starts_with(action, 'Adresse von ' || n || ':') or starts_with(action, 'Auto von ' || n || ':') or starts_with(action, n || ': krank'));
    update public.group_log set action = regexp_replace(action, '(^|[^[:alnum:]])' || regexp_replace(n, '([^[:alnum:][:space:]])', '\\\1', 'g') || '(?=$|[^[:alnum:]])', '\1' || gone, 'g')
      where group_id = p_group and position(n in action) > 0;
  end loop;
  insert into public.group_log (group_id, actor, action) values (p_group, gone, 'Ein Konto wurde gelöscht. Fahrten und Zahlungen bleiben ohne Namen erhalten.');
end $fn$;

-- Läuft vor jedem Löschen eines Kontos: alle Gruppen verlassen und auch in früheren Gruppen unkenntlich machen
create or replace function public.account_deleted() returns trigger
language plpgsql security definer set search_path = public as $fn$
declare r record;
begin
  for r in
    select group_id, person_id, display_name from public.group_members where user_id = old.id
    union all
    select p.group_id, p.data #>> '{left,person}', null from public.member_profiles p
      where p.user_id = old.id and not exists (select 1 from public.group_members m where m.group_id = p.group_id and m.user_id = old.id)
  loop
    delete from public.group_members where group_id = r.group_id and user_id = old.id; -- member_left: neuer Admin, leere Gruppe löschen
    perform public.forget_member(r.group_id, old.id, r.person_id, array[r.display_name, old.raw_user_meta_data ->> 'name', old.raw_user_meta_data #>> '{tr,name}']);
  end loop;
  begin
    delete from auth.audit_log_entries where payload ->> 'actor_id' = old.id::text; -- Anmelde-Protokoll von Supabase, enthält die E-Mail-Adresse
  exception when undefined_table or undefined_column or insufficient_privilege then null; -- gehört Supabase: Ändert sich dort etwas, wird das Konto trotzdem gelöscht
  end;
  return old;
end $fn$;
drop trigger if exists account_deleted on auth.users;
create trigger account_deleted before delete on auth.users for each row execute function public.account_deleted();

-- Eigenes Konto löschen. Wer ein Passwort hat, muss es gerade eingegeben haben: Ein offen liegendes Gerät reicht nicht.
-- Mit Google oder ohne Konto gibt es kein Passwort, dort fragt die App nur nach. (Dieselbe Regel: needsPassword in js/deleteaccount.js)
create or replace function public.delete_account() returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  if exists (select 1 from auth.users where id = auth.uid() and not coalesce(is_anonymous, false) and coalesce(raw_app_meta_data -> 'providers' ? 'email', true))
    and not exists (select 1 from public.json_items(auth.jwt() -> 'amr') where (value ->> 'timestamp')::bigint > extract(epoch from now()) - 600) then
    raise exception 'Bitte gib dein Passwort noch einmal ein.';
  end if;
  delete from auth.users where id = auth.uid();
end $fn$;

-- ---------- Wer darf was? ----------

drop policy if exists "Mitglieder lesen Gruppe" on public.groups;
create policy "Mitglieder lesen Gruppe" on public.groups
  for select to authenticated using (public.is_group_member(id));

drop policy if exists "Ersteller löscht Gruppe" on public.groups;
drop policy if exists "Admins löschen Gruppe" on public.groups;
create policy "Admins löschen Gruppe" on public.groups
  for delete to authenticated using (public.is_group_admin(id));

drop policy if exists "Mitglieder sehen Mitglieder" on public.group_members;
create policy "Mitglieder sehen Mitglieder" on public.group_members
  for select to authenticated using (public.is_group_member(group_id));

drop policy if exists "Eigene Mitgliedschaft ändern" on public.group_members;
create policy "Eigene Mitgliedschaft ändern" on public.group_members
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Gruppe verlassen" on public.group_members;
drop policy if exists "Gruppe verlassen oder entfernen" on public.group_members;
create policy "Gruppe verlassen oder entfernen" on public.group_members
  for delete to authenticated using (user_id = auth.uid() or public.is_group_admin(group_id));

drop policy if exists "Mitglieder sehen Profile" on public.member_profiles;
create policy "Mitglieder sehen Profile" on public.member_profiles
  for select to authenticated using (public.is_group_member(group_id));

drop policy if exists "Eigenes Profil anlegen" on public.member_profiles;
create policy "Eigenes Profil anlegen" on public.member_profiles
  for insert to authenticated with check (user_id = auth.uid() and public.is_group_member(group_id));

drop policy if exists "Eigenes Profil ändern" on public.member_profiles;
create policy "Eigenes Profil ändern" on public.member_profiles
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_group_member(group_id));

drop policy if exists "Protokoll schreiben" on public.group_log;
create policy "Protokoll schreiben" on public.group_log
  for insert to authenticated with check (user_id = auth.uid() and public.is_group_member(group_id));

drop policy if exists "Admins lesen Protokoll" on public.group_log;
create policy "Admins lesen Protokoll" on public.group_log
  for select to authenticated using (public.is_group_admin(group_id));

-- ---------- Funktionen ----------

drop function if exists public.create_group(text, jsonb, text, text);
create function public.create_group(p_name text, p_data jsonb, p_display_name text, p_person_id text)
returns public.groups language plpgsql security definer set search_path = public as $fn$
declare
  new_id uuid := gen_random_uuid();
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  insert into public.groups (id, name, data, created_by)
    values (new_id, p_name, coalesce(p_data, '{}'::jsonb), auth.uid());
  insert into public.group_members (group_id, user_id, display_name, person_id, role)
    values (new_id, auth.uid(), p_display_name, p_person_id, 'admin');
  return (select t from public.groups t where t.id = new_id);
end $fn$;

-- Beitreten mit Link oder Code (Groß-/Kleinschreibung, Bindestriche und Leerzeichen egal)
create or replace function public.join_group(p_code text, p_display_name text)
returns public.groups language plpgsql security definer set search_path = public as $fn$
declare
  norm text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  gid uuid;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  select id into gid from public.groups where upper(invite_code) = norm;
  if gid is null then raise exception 'Einladung ungültig'; end if;
  insert into public.group_members (group_id, user_id, display_name, role)
    values (gid, auth.uid(), p_display_name, 'member')
    on conflict (group_id, user_id) do nothing;
  return (select t from public.groups t where t.id = gid);
end $fn$;

-- Speichert die gemeinsamen Daten – nur Admins, und nur wenn niemand zwischendurch gespeichert hat.
-- Rückgabe: neue Version, -1 bei Konflikt.
create or replace function public.save_group(p_id uuid, p_data jsonb, p_version integer)
returns integer language plpgsql security definer set search_path = public as $fn$
declare changed_rows integer;
begin
  if not public.is_group_admin(p_id) then raise exception 'Nur Admins können das ändern'; end if;
  update public.groups set data = p_data, version = version + 1, updated_at = now()
    where id = p_id and version = p_version;
  get diagnostics changed_rows = row_count;
  if changed_rows = 0 then return -1; end if;
  return (select t.version from public.groups t where t.id = p_id);
end $fn$;

-- Rolle eines Mitglieds setzen (nur Admins; der letzte Admin kann sich nicht selbst entfernen)
create or replace function public.set_member_role(p_group uuid, p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_group_admin(p_group) then raise exception 'Nur Admins können Rollen vergeben'; end if;
  if p_role not in ('admin', 'member') then raise exception 'Unbekannte Rolle'; end if;
  if p_role = 'member' and (select count(*) from public.group_members where group_id = p_group and role = 'admin' and user_id <> p_user) = 0 then
    raise exception 'Es muss mindestens einen Admin geben';
  end if;
  update public.group_members set role = p_role where group_id = p_group and user_id = p_user;
end $fn$;

-- Neuer Einladungscode (alter Link wird ungültig)
create or replace function public.renew_invite(p_group uuid)
returns text language plpgsql security definer set search_path = public as $fn$
declare new_code text;
begin
  if not public.is_group_admin(p_group) then raise exception 'Nur Admins'; end if;
  new_code := public.new_invite_code();
  update public.groups set invite_code = new_code where id = p_group;
  return new_code;
end $fn$;

revoke execute on function public.new_invite_code() from public, anon, authenticated;
revoke execute on function public.member_left() from public, anon, authenticated;
revoke execute on function public.log_actor() from public, anon, authenticated;
revoke execute on function public.json_map(jsonb), public.json_items(jsonb), public.place_keys(jsonb), public.forget_address(jsonb, jsonb), public.forget_person(jsonb, jsonb),
  public.forget_member(uuid, uuid, text, text[]), public.account_deleted() from public, anon, authenticated;
revoke execute on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
revoke execute on function public.is_group_member(uuid) from public, anon;
revoke execute on function public.is_group_admin(uuid) from public, anon;
grant execute on function public.is_group_member(uuid) to authenticated;
grant execute on function public.is_group_admin(uuid) to authenticated;
revoke execute on function public.create_group(text, jsonb, text, text) from public, anon;
revoke execute on function public.join_group(text, text) from public, anon;
revoke execute on function public.save_group(uuid, jsonb, integer) from public, anon;
revoke execute on function public.set_member_role(uuid, uuid, text) from public, anon;
revoke execute on function public.renew_invite(uuid) from public, anon;
grant execute on function public.create_group(text, jsonb, text, text) to authenticated;
grant execute on function public.join_group(text, text) to authenticated;
grant execute on function public.save_group(uuid, jsonb, integer) to authenticated;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.renew_invite(uuid) to authenticated;

-- ---------- Live-Aktualisierung ----------

do $fn$ begin
  alter publication supabase_realtime add table public.groups;
exception when duplicate_object then null;
end $fn$;
do $fn$ begin
  alter publication supabase_realtime add table public.member_profiles;
exception when duplicate_object then null;
end $fn$;

-- ---------- Verlauf aufräumen ----------

-- Einträge im Änderungsprotokoll nach 12 Monaten löschen, jeden Montag um 03:15 UTC. Fahrten, Beträge und Zahlungen
-- liegen in groups und bleiben. Abschalten: select cron.unschedule('verlauf-aufraeumen');
create extension if not exists pg_cron;
create or replace function public.clean_group_log() returns integer
language plpgsql security definer set search_path = '' as $fn$
declare n integer;
begin
  delete from public.group_log where at < now() - interval '12 months';
  get diagnostics n = row_count;
  return n;
end $fn$;
revoke all on function public.clean_group_log() from public, anon, authenticated;
select cron.schedule('verlauf-aufraeumen', '15 3 * * 1', 'select public.clean_group_log()'); -- gleicher Name ersetzt den alten Zeitplan

-- ---------- Verlassene Anmeldungen ohne Konto löschen ----------

-- Wer ohne Konto mitgefahren ist, in keiner Gruppe mehr ist und die App 30 Tage nicht benutzt hat, kommt an diese Anmeldung
-- nicht mehr heran oder braucht sie nicht mehr. Der Trigger account_deleted macht sie auch in früheren Gruppen unkenntlich.
-- Wer in einer Gruppe ist oder ein Konto hat (E-Mail, Google), bleibt immer. Täglich um 03:30 UTC.
-- Abschalten: select cron.unschedule('mitfahrer-aufraeumen');
create or replace function public.clean_guests() returns integer
language plpgsql security definer set search_path = '' as $fn$
declare n integer;
begin
  delete from auth.users u
    where u.is_anonymous
      and greatest(u.created_at, u.updated_at, u.last_sign_in_at) < now() - interval '30 days'
      and not exists (select 1 from public.group_members m where m.user_id = u.id)
      and not exists (select 1 from auth.sessions s where s.user_id = u.id and s.updated_at >= now() - interval '30 days');
  get diagnostics n = row_count;
  return n;
end $fn$;
revoke all on function public.clean_guests() from public, anon, authenticated;
select cron.schedule('mitfahrer-aufraeumen', '30 3 * * *', 'select public.clean_guests()');
