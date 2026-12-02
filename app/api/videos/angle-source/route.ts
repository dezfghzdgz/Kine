import { NextRequest, NextResponse } from 'next/server';
import { supabaseAsUser } from '@/lib/supabaseAsUser';
import { userFromRequest } from '@/lib/apiUser';
import { allowRequest, tooManyRequests } from '@/lib/rateLimit';
import { isUuid } from '@/lib/collab';

export const dynamic = 'force-dynamic';

/**
 * Video z Kine jako další úhel pro "Víc úhlů" v appce Kine Clipper (klip
 * kamaráda ze stejné chvíle). Vrátí jen to, co appka potřebuje ke stažení
 * (přes /api/videos/enable-download - se stejnými limity) a k nabídnutí
 * spolupráce: kdo video nahrál. Co uživatel nevidí, to tu nedostane -
 * rozhodne databáze (RLS) stejně jako u přehrávání.
 *
 * Tělo: { videoId } -> { video: { id, cloudflareVideoId, title, durationSeconds, width, height, createdAt, owner } }
 */
export async function POST(req: NextRequest) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: 'Musíš být přihlášený.' }, { status: 401 });
  if (!allowRequest(`angle-source:${user.id}`, 30, 60 * 1000)) return tooManyRequests(20);
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? null;

  const body = await req.json().catch(() => ({}));
  const videoId = typeof body?.videoId === 'string' ? body.videoId.toLowerCase() : '';
  if (!isUuid(videoId)) return NextResponse.json({ error: 'Tohle není odkaz na video na Kine.' }, { status: 400 });

  const { data, error } = await supabaseAsUser(token)
    .from('videos')
    .select('id, cloudflare_video_id, title, duration_seconds, width, height, created_at, status, owner_id, profiles!videos_owner_id_fkey(id, username)')
    .eq('id', videoId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: 'Kine teď neodpovídá - zkus to za chvíli.' }, { status: 503 });
  const v = data as Record<string, any> | null;
  if (!v || !v.cloudflare_video_id) return NextResponse.json({ error: 'Video nenalezeno, nebo k němu nemáš přístup (soukromé?).' }, { status: 404 });
  if (v.status !== 'ready') return NextResponse.json({ error: 'Video se ještě zpracovává - zkus to za chvíli.' }, { status: 409 });
  const owner = v.profiles && typeof v.profiles.username === 'string' ? { id: String(v.profiles.id ?? v.owner_id), username: v.profiles.username as string } : null;
  return NextResponse.json(
    {
      video: {
        id: v.id,
        cloudflareVideoId: v.cloudflare_video_id,
        title: typeof v.title === 'string' ? v.title : '',
        durationSeconds: typeof v.duration_seconds === 'number' ? v.duration_seconds : null,
        width: typeof v.width === 'number' ? v.width : null,
        height: typeof v.height === 'number' ? v.height : null,
        createdAt: typeof v.created_at === 'string' ? v.created_at : null,
        owner,
      },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
