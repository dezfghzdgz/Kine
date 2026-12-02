import { NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabaseServer';
import { userFromRequest } from '@/lib/apiUser';
import { allowRequest, tooManyRequests } from '@/lib/rateLimit';
import { adFreeReason, membershipActive, ADS_ENABLED } from '@/lib/ads';

export const dynamic = 'force-dynamic';

/**
 * Smí se divákovi u videa ukázat reklama? Rozhoduje server (lib/ads.ts):
 * Kine Plus, člen kanálu tvůrce (nebo spolutvůrce), vlastní video a videa
 * pro děti = bez reklam. Reklamní síť / přehrávač se ptá tady, ať se to
 * nedá obejít upraveným prohlížečem (i když reklama sama je jen v něm).
 *
 * GET /api/ads/eligibility?video=<id>  (Authorization: Bearer <token> nepovinné)
 * -> { ads: boolean, reason: 'ads-off' | 'kine-plus' | 'member' | 'own-video' | 'kids' | null }
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const videoId = url.searchParams.get('video') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(videoId)) return NextResponse.json({ error: 'Neplatné video.' }, { status: 400 });
  if (!ADS_ENABLED) return NextResponse.json({ ads: false, reason: 'ads-off' });

  const user = await userFromRequest(req).catch(() => null);
  const key = user?.id ?? (req.headers.get('x-forwarded-for') ?? 'anon').split(',')[0].trim();
  if (!allowRequest(`ads:${key}`, 120, 60 * 1000)) return tooManyRequests(30);

  const { data: video } = await supabaseServer.from('videos').select('id, owner_id, made_for_kids, visibility').eq('id', videoId).maybeSingle();
  if (!video) return NextResponse.json({ error: 'Video nenalezeno.' }, { status: 404 });

  const { data: collabs } = await supabaseServer.from('video_collaborators').select('profile_id, status').eq('video_id', videoId);
  const collaboratorIds = ((collabs as any[] | null) ?? []).filter((c) => c.status === 'accepted' && c.profile_id).map((c) => String(c.profile_id));

  let plan: string | null = null;
  let planUntil: string | null = null;
  const memberOf: string[] = [];
  if (user) {
    const { data: profile } = await supabaseServer.from('profiles').select('plan, plan_until').eq('id', user.id).maybeSingle();
    plan = (profile as any)?.plan ?? null;
    planUntil = (profile as any)?.plan_until ?? null;
    const creators = [String((video as any).owner_id), ...collaboratorIds];
    const { data: subs } = await supabaseServer
      .from('channel_subscriptions')
      .select('creator_id, status, current_period_end')
      .eq('subscriber_id', user.id)
      .in('creator_id', creators);
    for (const s of (subs as any[] | null) ?? []) if (membershipActive(s)) memberOf.push(String(s.creator_id));
  }

  const reason = adFreeReason(
    { id: user?.id ?? null, plan, planUntil, memberOf },
    { ownerId: String((video as any).owner_id), collaboratorIds, madeForKids: (video as any).made_for_kids === true }
  );
  return NextResponse.json({ ads: reason === null, reason }, { headers: { 'Cache-Control': 'private, no-store' } });
}
