-- Kine AI a vzorky pro zlepšování AI sestřihu (Kine Clipper 0.21.0, web 0155)
-- ============================================================================
-- Spusť celé v Supabase -> SQL Editor. Jde pustit opakovaně.
--
-- ai_consents  kdo potvrdil věk (18+) a kdo zapnul sdílení dat pro zlepšování AI
-- ai_requests  každé použití Kine AI (kvůli denním stropům a přehledu nákladů) - bez obsahu
-- ai_samples   vzorky od hráčů, kteří sdílení zapnuli: plán AI, plán po úpravách, hodnocení, přepis
-- ai_deleted   id smazaných vzorků - podle něj se vzorek smaže i z kopie stažené k trénování
-- úložiště ai-data (soukromé): zmenšené video výsledku a snímky zdrojových klipů
--
-- Ke všemu smí jen server (service role). Žádná pravidla RLS = z prohlížeče ani z appky se
-- sem přímo nedostane nikdo.

create table if not exists public.ai_consents (
  user_id uuid primary key references auth.users(id) on delete cascade,
  adult boolean not null default false,
  share boolean not null default false,
  version text,
  updated_at timestamptz not null default now()
);
alter table public.ai_consents enable row level security;

create table if not exists public.ai_requests (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  provider text,
  model text,
  frames integer,
  input_tokens integer,
  output_tokens integer,
  ok boolean not null default false
);
alter table public.ai_requests enable row level security;
create index if not exists ai_requests_user_day on public.ai_requests (user_id, created_at desc);
create index if not exists ai_requests_day on public.ai_requests (created_at desc);

create table if not exists public.ai_samples (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  app_version text,
  language text,
  provider text,
  rating smallint not null default 0,
  reasons text[] not null default '{}',
  plan_ai jsonb,
  plan_final jsonb,
  clips jsonb,
  video_path text,
  video_seconds real,
  frames_path text,
  exported_at timestamptz
);
alter table public.ai_samples enable row level security;
create index if not exists ai_samples_user on public.ai_samples (user_id, created_at desc);
create index if not exists ai_samples_created on public.ai_samples (created_at);

create table if not exists public.ai_deleted (
  sample_id uuid primary key,
  deleted_at timestamptz not null default now()
);
alter table public.ai_deleted enable row level security;

-- Každý smazaný vzorek (i při smazání celého účtu) po sobě nechá jen své id.
create or replace function public.ai_samples_tombstone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.ai_deleted (sample_id) values (old.id) on conflict (sample_id) do nothing;
  return old;
end;
$$;
drop trigger if exists ai_samples_tombstone on public.ai_samples;
create trigger ai_samples_tombstone before delete on public.ai_samples
  for each row execute function public.ai_samples_tombstone();
revoke all on function public.ai_samples_tombstone() from public, anon, authenticated;

-- Soukromé úložiště; soubor nejvýš 40 MB, jen video MP4 a JSON se snímky.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ai-data', 'ai-data', false, 41943040, array['video/mp4', 'application/json'])
on conflict (id) do update set public = false, file_size_limit = 41943040, allowed_mime_types = array['video/mp4', 'application/json'];
