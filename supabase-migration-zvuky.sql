-- Hudba v cloudu pro Kine Clipper (Klipy Plus) - lib/sounds.ts, /api/desktop/sounds
--
-- Supabase -> SQL Editor -> New query -> vlož celý soubor -> Run. Jde pustit opakovaně.
--
-- Co udělá:
--   1) soukromé úložiště "sounds" (jen zvukové soubory, nejvýš 20 MB na soubor)
--   2) tabulku sound_library se seznamem písniček
-- Tabulka i úložiště jsou zavřené: nemají žádné pravidlo pro čtení ani zápis z prohlížeče,
-- pracuje s nimi jen server Kine (ověří přihlášení a vydá krátce platnou adresu jen majiteli).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sounds', 'sounds', false, 20971520, array['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/flac', 'audio/x-flac'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.sound_library (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  path text not null unique,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 20971520),
  duration_seconds numeric,
  ready boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists sound_library_user_idx on public.sound_library (user_id, created_at desc);

alter table public.sound_library enable row level security;
revoke all on public.sound_library from anon, authenticated;
