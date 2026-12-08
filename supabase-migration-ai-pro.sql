-- Kine AI Pro: minuty videa, které zhlédne Gemini (Kine Clipper 0.23.0, web 0157)
-- ============================================================================
-- Spusť celé v Supabase -> SQL Editor (až po supabase-migration-ai-data.sql). Jde pustit opakovaně.
--
-- ai_requests dostane dva sloupce:
--   kind     'edit' = plán střihů (počítá se do denního stropu sestřihů), 'watch' = kousek videa
--            pro Kine AI Pro (počítá se do minut)
--   seconds  kolik vteřin videa Gemini zhlédla (jen u 'watch')
-- Obsah videa ani přepis se neukládá nikde.
--
-- Bez téhle migrace běží Kine AI dál jako dřív, jen se Kine AI Pro v appce nenabízí.

alter table public.ai_requests add column if not exists kind text not null default 'edit';
alter table public.ai_requests add column if not exists seconds real not null default 0;
do $$ begin
  alter table public.ai_requests add constraint ai_requests_kind check (kind in ('edit', 'watch'));
exception when duplicate_object then null; end $$;
create index if not exists ai_requests_user_kind on public.ai_requests (user_id, kind, created_at desc);
create index if not exists ai_requests_kind_day on public.ai_requests (kind, created_at desc);
