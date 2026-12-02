import { NextRequest, NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabaseServer';
import { getStreamVideo, isCloudflareUid } from '@/lib/cloudflareVideos';
import { allowRequest, tooManyRequests } from '@/lib/rateLimit';
import { uploadStateFrom } from '@/lib/tusUpload';

export const dynamic = 'force-dynamic';

/**
 * Došel soubor celý ke Cloudflare? Appka Kine Clipper se ptá, když jí na
 * poslední kus nedošla odpověď (výpadek sítě) a Cloudflare pak na dotaz
 * HEAD hlásí 400 - nahrání se nejspíš dokončilo a nahrávat znovu od začátku
 * by bylo zbytečné (a na Cloudflare by vznikl duplikát).
 *
 * Tělo: { cloudflareVideoId }  ->  { state: 'uploaded' | 'pending' | 'missing' | 'error' }
 * Jen pro vlastní nahrávání (lístek z /api/videos/create-upload-url).
 */
export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  if (!token) return NextResponse.json({ error: 'Musíš být přihlášený.' }, { status: 401 });
  const { data: userData, error: userError } = await supabaseServer.auth.getUser(token);
  if (userError || !userData.user) return NextResponse.json({ error: 'Musíš být přihlášený.' }, { status: 401 });
  if (!allowRequest(`upload-state:${userData.user.id}`, 30, 60 * 1000)) return tooManyRequests(20);

  const body = await req.json().catch(() => ({}));
  const uid = typeof body?.cloudflareVideoId === 'string' ? body.cloudflareVideoId.trim() : '';
  if (!isCloudflareUid(uid)) return NextResponse.json({ error: 'Chybí id nahrávání.' }, { status: 400 });

  const headers = { 'Cache-Control': 'no-store' };
  const ticket = await supabaseServer.from('upload_tickets').select('user_id').eq('cf_uid', uid).maybeSingle();
  if (ticket.error) return NextResponse.json({ error: 'Kine teď neodpovídá - zkus to za chvíli.' }, { status: 503, headers });
  if (!ticket.data || (ticket.data as { user_id: string }).user_id !== userData.user.id) {
    return NextResponse.json({ error: 'Tohle nahrávání nepatří tobě.' }, { status: 404, headers });
  }

  const video = await getStreamVideo(uid);
  if (video === undefined) return NextResponse.json({ error: 'Cloudflare teď neodpovídá.' }, { status: 503, headers });
  return NextResponse.json({ state: uploadStateFrom(video) }, { headers });
}
