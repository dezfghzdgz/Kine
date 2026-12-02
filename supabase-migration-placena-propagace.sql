-- Placená propagace a úvod: úseky videa, které tvůrce označí (od-do v sekundách).
-- Kine Plus placenou propagaci přeskočí (tlačítkem, nebo automaticky), úvod
-- přeskočí kdokoli. Logika: lib/videoSegments.ts, přehrávač: components/SegmentSkip.tsx.
-- Spustit v Supabase -> SQL Editor (jednou; opakované spuštění nevadí).

alter table videos add column if not exists video_segments jsonb not null default '[]'::jsonb;

-- Pojistka proti nesmyslům z prohlížeče (tvůrce video upravuje přímo přes Supabase):
-- jen pole, nejvýš 12 úseků a rozumná velikost. Čísla a pořadí srovná appka při čtení.
do $$ begin
  alter table videos add constraint videos_video_segments_shape check (
    case when jsonb_typeof(video_segments) = 'array'
      then jsonb_array_length(video_segments) <= 12 and octet_length(video_segments::text) <= 4000
      else false
    end
  );
exception when duplicate_object then null; end $$;

-- Starší videa: "obsahuje placenou propagaci" bez hodnoty = ne.
update videos set has_paid_promotion = false where has_paid_promotion is null;
