import { NextRequest, NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabaseServer';
import { userFromRequest } from '@/lib/apiUser';
import { allowRequest, tooManyRequests } from '@/lib/rateLimit';
import { isUuid, inviteMessage, pickInvites } from '@/lib/collab';
import { insertedIds, pushNotificationsByIds } from '@/lib/pushSend';
import { syncVideoProtection } from '@/lib/streamProtection';

export const dynamic = 'force-dynamic';

const REASON_TEXT: Record<string, string> = {
  self: 'to jsi ty',
  'not-mutual': 'neodebíráte se vzájemně',
  already: 'už je přizvaný',
  limit: 'na videu můžou být nejvýš 4 lidi',
  invalid: 'neplatný účet',
  error: 'pozvánka nešla uložit',
};

/**
 * Pozvánky ke spolupráci na vlastním videu - pro appku Kine Clipper (video
 * z víc úhlů s kamarádem). Stejná pravidla jako web: jen vzájemný odběr,
 * nejvýš 3 spolutvůrci, pozvaný dostane oznámení (i push). Dokud nikdo
 * neodpověděl, je video soukromé; viditelnost, kterou tvůrce zvolil, se
 * vrátí po odpovědích (respond-collab).
 *
 * Tělo: { videoId, collaboratorIds: string[], message? }
 *  -> { invited: [username], failed: [{ username, reason }] }
 */
export async function POST(req: NextRequest) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: 'Musíš být přihlášený.' }, { status: 401 });
  if (!allowRequest(`collab-invite:${user.id}`, 20, 60 * 60 * 1000)) return tooManyRequests(60);

  const body = await req.json().catch(() => ({}));
  const videoId = typeof body?.videoId === 'string' ? body.videoId.toLowerCase() : '';
  if (!isUuid(videoId)) return NextResponse.json({ error: 'Chybí videoId.' }, { status: 400 });

  const { data: video, error: videoError } = await supabaseServer.from('videos').select('*').eq('id', videoId).maybeSingle();
  if (videoError) return NextResponse.json({ error: 'Kine teď neodpovídá - zkus to za chvíli.' }, { status: 503 });
  const row = video as Record<string, unknown> | null;
  if (!row || row.owner_id !== user.id) return NextResponse.json({ error: 'Video nenalezeno.' }, { status: 404 });

  const requested: string[] = Array.isArray(body?.collaboratorIds) ? body.collaboratorIds.filter((x: unknown) => typeof x === 'string').map((x: string) => x.toLowerCase()) : [];
  // Nejvýš 10 (víc pickInvites stejně nevezme) - seznam jde do dotazů na databázi.
  const valid = [...new Set(requested.filter(isUuid))].slice(0, 10);
  if (valid.length === 0) return NextResponse.json({ invited: [], failed: [] });

  const [existingRes, mineRes, theirsRes, profilesRes] = await Promise.all([
    supabaseServer.from('video_collaborators').select('profile_id').eq('video_id', videoId),
    supabaseServer.from('subscriptions').select('channel_id').eq('subscriber_id', user.id).in('channel_id', valid),
    supabaseServer.from('subscriptions').select('subscriber_id').eq('channel_id', user.id).in('subscriber_id', valid),
    supabaseServer.from('profiles').select('id, username').in('id', valid),
  ]);
  if (existingRes.error || mineRes.error || theirsRes.error) return NextResponse.json({ error: 'Kine teď neodpovídá - zkus to za chvíli.' }, { status: 503 });
  const theySub = new Set(((theirsRes.data ?? []) as { subscriber_id: string }[]).map((r) => r.subscriber_id));
  const mutual = new Set(((mineRes.data ?? []) as { channel_id: string }[]).map((r) => r.channel_id).filter((id) => theySub.has(id)));
  const existing = new Set(((existingRes.data ?? []) as { profile_id: string }[]).map((r) => r.profile_id));
  const names = new Map(((profilesRes.data ?? []) as { id: string; username: string | null }[]).map((p) => [p.id, p.username ?? '?']));
  const nameOf = (id: string) => names.get(id) ?? '?';

  const { invite, rejected } = pickInvites(valid, { me: user.id, mutual, existing });
  const failed = rejected.map((r) => ({ username: nameOf(r.id), reason: REASON_TEXT[r.reason] ?? r.reason }));
  const invited: string[] = [];
  const message = inviteMessage(body?.message, typeof row.title === 'string' ? row.title : '');
  const notificationIds: string[] = [];
  for (const id of invite) {
    const ins = await supabaseServer.from('video_collaborators').insert({ video_id: videoId, profile_id: id, status: 'pending' });
    if (ins.error) {
      failed.push({ username: nameOf(id), reason: REASON_TEXT.error });
      continue;
    }
    invited.push(nameOf(id));
    const notification = { user_id: id, type: 'collab_invite', message, link: `/watch/${videoId}` };
    let note = await supabaseServer.from('notifications').insert({ ...notification, sender_id: user.id }).select('id');
    // Bez migrace se sender_id (bezpečnost-říjen) sloupec chybí - oznámení i tak.
    if (note.error) note = await supabaseServer.from('notifications').insert(notification).select('id');
    if (!note.error) notificationIds.push(...insertedIds(note.data));
  }

  // Do odpovědí soukromé (jako při přidání spolutvůrce v Upravit video) - jen jednou, ať se
  // původní viditelnost nepřepíše na "private" při druhém kole pozvánek.
  if (invited.length > 0 && row.visibility !== 'private' && !row.pending_collab_visibility) {
    const { error } = await supabaseServer.from('videos').update({ visibility: 'private', pending_collab_visibility: row.visibility }).eq('id', videoId);
    if (!error) await syncVideoProtection(videoId);
  }
  if (notificationIds.length > 0) await pushNotificationsByIds(notificationIds);
  return NextResponse.json({ invited, failed }, { headers: { 'Cache-Control': 'no-store' } });
}
