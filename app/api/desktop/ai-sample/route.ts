import { NextRequest, NextResponse } from 'next/server';
import { allowRequest, tooManyRequests } from '@/lib/rateLimit';
import { supabaseServer } from '@/lib/supabaseServer';
import { AI_SAMPLE_DAILY, kineAiDayStart, sanitizeAiSample } from '@/lib/kineAi';
import { AI_BUCKET, desktopUserId, loadConsent } from '@/lib/kineAiServer';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };
const fail = (status: number, code: string, error: string) => NextResponse.json({ error, code }, { status, headers: noStore });

/**
 * Vzorek pro zlepšování AI sestřihu (appka Kine Clipper) - JEN od hráče, který sdílení dat
 * zapnul a potvrdil věk. Bez souhlasu se nic nepřijme.
 *
 * Tělo: plán střihů od AI, plán po úpravách hráče, hodnocení (palec nahoru / dolů a důvody),
 * přepis řeči vybraných klipů. Volitelně zmenšené video výsledku a snímky zdrojových klipů -
 * ty appka nahraje sama přímo do soukromého úložiště na podepsanou adresu, kterou dostane
 * v odpovědi (platí dvě hodiny a jen pro ten jeden soubor).
 */
export async function POST(req: NextRequest) {
  const userId = await desktopUserId(req);
  if (!userId) return fail(401, 'login', 'Musíš být přihlášený.');
  if (!allowRequest(`ai-sample:${userId}`, 6, 60_000)) return tooManyRequests(30);
  const consent = await loadConsent(userId);
  if (!consent.ready) return fail(503, 'not-ready', 'Sběr vzorků ještě není připravený.');
  if (!consent.adult || !consent.share) return fail(403, 'consent', 'Sdílení dat není zapnuté.');

  const length = Number(req.headers.get('content-length') ?? 0);
  if (length > 1_500_000) return fail(413, 'too-large', 'Vzorek je moc velký.');
  const sample = sanitizeAiSample(await req.json().catch(() => null));
  if (!sample) return fail(400, 'bad-request', 'Vzorek není použitelný.');

  const today = await supabaseServer.from('ai_samples').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', kineAiDayStart());
  if (today.error) return fail(503, 'not-ready', 'Sběr vzorků ještě není připravený.');
  if ((today.count ?? 0) >= AI_SAMPLE_DAILY) return fail(429, 'quota', 'Dnes už vzorků stačí.');

  const created = await supabaseServer
    .from('ai_samples')
    .insert({
      user_id: userId,
      app_version: sample.appVersion || null,
      language: sample.language,
      provider: sample.provider,
      rating: sample.rating,
      reasons: sample.reasons,
      plan_ai: sample.planAi,
      plan_final: sample.planFinal,
      clips: sample.clips,
      video_seconds: sample.video?.seconds ?? null,
    })
    .select('id')
    .single();
  if (created.error || !created.data) return fail(500, 'save-failed', 'Vzorek se nepodařilo uložit.');
  const id = (created.data as { id: string }).id;

  const uploads: { video?: { url: string }; frames?: { url: string } } = {};
  const paths: { video_path?: string; frames_path?: string } = {};
  const sign = async (path: string) => {
    const { data, error } = await supabaseServer.storage.from(AI_BUCKET).createSignedUploadUrl(path);
    return error || !data?.signedUrl ? null : data.signedUrl;
  };
  if (sample.video) {
    const url = await sign(`${id}/video.mp4`);
    if (url) {
      uploads.video = { url };
      paths.video_path = `${id}/video.mp4`;
    }
  }
  if (sample.frames) {
    const url = await sign(`${id}/frames.json`);
    if (url) {
      uploads.frames = { url };
      paths.frames_path = `${id}/frames.json`;
    }
  }
  if (paths.video_path || paths.frames_path) await supabaseServer.from('ai_samples').update(paths).eq('id', id);
  return NextResponse.json({ id, uploads }, { headers: noStore });
}
