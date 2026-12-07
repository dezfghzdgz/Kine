import { NextRequest, NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabaseServer';
import { userFromRequest } from '@/lib/apiUser';
import { allowRequest, tooManyRequests } from '@/lib/rateLimit';
import { sanitizeSegments } from '@/lib/videoSegments';

export const dynamic = 'force-dynamic';

/**
 * Placená propagace a úseky hotového videa (úprava videa - your-videos/[id]/edit).
 *
 * Z prohlížeče tyhle dva sloupce měnit nejdou: databáze pouští jen název, popis,
 * náhled, viditelnost, kapitoly a titulky (supabase-migration-zabezpeceni-a-limity.sql)
 * a když se v jednom uložení objeví cokoli navíc, odmítne ho celé ("permission denied
 * for table videos") - na tom od dodávky s placenou propagací padalo každé uložení
 * úprav. Proto je ukládá server: jen vlastníkovi videa a jen vyčištěné hodnoty.
 *
 * POST { videoId, hasPaidPromotion, segments? } -> { hasPaidPromotion, segments }
 * `segments` se posílají jen tam, kde databáze sloupec má (migrace placena-propagace).
 */
export async function POST(req: NextRequest) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: 'Musíš být přihlášený.' }, { status: 401 });
  if (!allowRequest(`video-promotion:${user.id}`, 30, 60 * 1000)) return tooManyRequests(30);

  const body = await req.json().catch(() => ({}));
  const videoId = typeof body?.videoId === 'string' ? body.videoId : '';
  if (!/^[0-9a-f-]{36}$/i.test(videoId)) return NextResponse.json({ error: 'Chybí id videa.' }, { status: 400 });

  const { data: video, error } = await supabaseServer.from('videos').select('id, owner_id, duration_seconds').eq('id', videoId).maybeSingle();
  if (error) return NextResponse.json({ error: 'Video se teď nepodařilo načíst.' }, { status: 503 });
  if (!video || video.owner_id !== user.id) return NextResponse.json({ error: 'Video nenalezeno.' }, { status: 404 });

  const withSegments = Array.isArray(body?.segments);
  const segments = withSegments ? sanitizeSegments(body.segments, video.duration_seconds) : [];
  // Úsek placené propagace = video ji obsahuje (štítek pro diváky se zapne sám).
  const hasPaidPromotion = body?.hasPaidPromotion === true || segments.some((s) => s.kind === 'sponsor');

  const patch: Record<string, unknown> = { has_paid_promotion: hasPaidPromotion };
  if (withSegments) patch.video_segments = segments;
  let { error: updateError } = await supabaseServer.from('videos').update(patch).eq('id', videoId).eq('owner_id', user.id);
  // Databáze bez sloupce úseků (migrace placena-propagace ještě neproběhla): uloží se aspoň štítek.
  if (updateError && withSegments && /video_segments/.test(updateError.message ?? '')) {
    ({ error: updateError } = await supabaseServer.from('videos').update({ has_paid_promotion: hasPaidPromotion }).eq('id', videoId).eq('owner_id', user.id));
  }
  if (updateError) return NextResponse.json({ error: 'Placenou propagaci se nepodařilo uložit.' }, { status: 500 });
  return NextResponse.json({ hasPaidPromotion, segments });
}
