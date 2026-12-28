-- Standort beim Fahren: wer in welchem Kanal senden und zuhören darf.
-- NOCH NICHT AKTIV. Erst einspielen, wenn die Funktion eingeschaltet werden soll (README, „Standort beim Fahren“).
-- Es entsteht keine Tabelle: Supabase reicht die Nachrichten nur durch und speichert sie nicht.
--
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
