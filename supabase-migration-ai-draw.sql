-- Kine AI: dokreslení do zastaveného snímku (Kine Clipper 0.26.0, web 0160)
-- ============================================================================
-- Spusť celé v Supabase -> SQL Editor (až po supabase-migration-ai-pro.sql). Jde pustit opakovaně.
--
-- ai_requests smí mít nový druh záznamu:
--   kind 'draw' = jedno dokreslení obrázku (počítá se do počtu dokreslení za měsíc / na vyzkoušení)
-- Snímek ani obrázek se neukládá nikde.
--
-- Bez téhle migrace jede všechno ostatní dál, jen dokreslení nejde (appka nechá obyčejný
-- zastavený snímek).

alter table public.ai_requests drop constraint if exists ai_requests_kind;
alter table public.ai_requests add constraint ai_requests_kind check (kind in ('edit', 'watch', 'draw'));
