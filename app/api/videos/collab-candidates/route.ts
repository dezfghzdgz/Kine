import { NextRequest, NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabaseServer';
import { userFromRequest } from '@/lib/apiUser';
import { allowRequest, tooManyRequests } from '@/lib/rateLimit';
import { mutualIds } from '@/lib/collab';

export const dynamic = 'force-dynamic';

/**
 * Lidi, které jde přizvat ke spolupráci na videu (vzájemný odběr) - pro
 * okno nahrání v appce Kine Clipper. Web si to hledá sám v prohlížeči.
 *
 * -> { people: [{ id, username, avatar_url }] }
 */
export async function GET(req: NextRequest) {
  const user = await userFromRequest(req);
  if (!user) return NextResponse.json({ error: 'Musíš být přihlášený.' }, { status: 401 });
  if (!allowRequest(`collab-candidates:${user.id}`, 20, 60 * 1000)) return tooManyRequests(20);

  const [mine, theirs] = await Promise.all([
    supabaseServer.from('subscriptions').select('channel_id').eq('subscriber_id', user.id).limit(5000),
    supabaseServer.from('subscriptions').select('subscriber_id').eq('channel_id', user.id).limit(5000),
  ]);
  if (mine.error || theirs.error) return NextResponse.json({ error: 'Kine teď neodpovídá - zkus to za chvíli.' }, { status: 503 });
  const ids = mutualIds(
    ((mine.data ?? []) as { channel_id: string }[]).map((r) => r.channel_id),
    ((theirs.data ?? []) as { subscriber_id: string }[]).map((r) => r.subscriber_id),
    user.id
  ).slice(0, 500);
  if (ids.length === 0) return NextResponse.json({ people: [] }, { headers: { 'Cache-Control': 'no-store' } });

  // select('*'): is_banned / is_shadow_banned přibyly migracemi - bez nich by dotaz na jméno sloupce spadl.
  const { data, error } = await supabaseServer.from('profiles').select('*').in('id', ids);
  if (error) return NextResponse.json({ error: 'Kine teď neodpovídá - zkus to za chvíli.' }, { status: 503 });
  const people = ((data ?? []) as Record<string, unknown>[])
    .filter((p) => typeof p.username === 'string' && p.username && !p.is_banned)
    .map((p) => ({ id: String(p.id), username: String(p.username), avatar_url: typeof p.avatar_url === 'string' ? p.avatar_url : null }))
    .sort((a, b) => a.username.localeCompare(b.username));
  return NextResponse.json({ people }, { headers: { 'Cache-Control': 'no-store' } });
}
