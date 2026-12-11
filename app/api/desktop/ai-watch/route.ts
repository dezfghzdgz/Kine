import { NextRequest, NextResponse } from 'next/server';
import { allowRequest, tooManyRequests } from '@/lib/rateLimit';
import { supabaseServer } from '@/lib/supabaseServer';
import { outdatedAppResponse } from '@/lib/desktopGate';
import { KINE_AI_MAX_BODY_BYTES, kineAiWatchPrompt, mp4DurationSeconds, parseKineWatch, sanitizeKineAiWatchRequest } from '@/lib/kineAi';
import { aiFailureCode, callKineAiChain, desktopUserId, kineAiState, startAiRequest } from '@/lib/kineAiServer';

export const dynamic = 'force-dynamic';
/** Gemini u dvouminutového kousku odpovídá obvykle do půl minuty, s hodně řečí i déle (víc než 60 s jen s Fluid compute). */
export const maxDuration = 120;

const noStore = { 'Cache-Control': 'no-store' };
const fail = (status: number, code: string, error: string, extra: Record<string, unknown> = {}) => NextResponse.json({ error, code, ...extra }, { status, headers: noStore });

/**
 * Kine AI Pro: Gemini zhlédne kousek klipu (malá kopie - 360p, 1 snímek za vteřinu, zvuk celý)
 * a vrátí, co se v něm říká (doslova, s časy a mluvčími), jaké jsou tam zvuky (smích, křik,
 * střelba) a co se děje v obraze. Appka z toho udělá titulky a podklad pro plán střihů.
 *
 * Stojí peníze podle délky videa, proto se počítají minuty (lib/kineAi.ts -> kineAiProAccess):
 * s Klipy Plus měsíčně, bez Plus pár minut na vyzkoušení se sdílením dat; vždy jen s potvrzeným
 * věkem. Délka se bere z MP4 samotného (krabička mvhd), ne z toho, co tvrdí appka.
 *
 * Video se tady NEUKLÁDÁ - jde rovnou dál ke Googlu (placené rozhraní Gemini API na něm netrénuje)
 * a po odpovědi zmizí z paměti. Do ai_requests jde jen délka a spotřeba.
 *
 * POST { video (MP4 v base64), seconds, offset, index, total, title, game, language, speakers }
 *  -> { watch: { language, speakers, lines, sounds, scenes }, pro: { usedMinutes, limitMinutes } }
 */
export async function POST(req: NextRequest) {
  const userId = await desktopUserId(req);
  if (!userId) return fail(401, 'login', 'Musíš být přihlášený.');
  if (!allowRequest(`ai-watch:${userId}`, 12, 60_000)) return tooManyRequests(30);
  const outdated = await outdatedAppResponse(req);
  if (outdated) return outdated;

  const length = Number(req.headers.get('content-length') ?? 0);
  if (length > KINE_AI_MAX_BODY_BYTES) return fail(413, 'too-large', 'Kousek videa je moc velký.');
  const text = await req.text().catch(() => '');
  if (!text || text.length > KINE_AI_MAX_BODY_BYTES) return fail(413, 'too-large', 'Kousek videa je moc velký.');

  const state = await kineAiState(userId);
  if (!state.pro.allowed || !state.proConfig) {
    const reason = state.pro.reason;
    const status = reason === 'not-configured' ? 503 : reason === 'quota' || reason === 'busy' || reason === 'plus' ? 429 : 403;
    return fail(status, reason, 'Kine AI Pro teď nejde použít.', { limitMinutes: state.pro.limitMinutes, usedMinutes: state.pro.usedMinutes });
  }

  let raw: unknown = null;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail(400, 'bad-request', 'Požadavek není JSON.');
  }
  const request = sanitizeKineAiWatchRequest(raw);
  if (!request) return fail(400, 'bad-request', 'V požadavku není použitelné video.');
  // Minuty podle skutečné délky kousku (z MP4), ne podle údaje od appky.
  const measured = mp4DurationSeconds(Buffer.from(request.mp4, 'base64'));
  if (measured === null || measured <= 0 || measured > request.seconds + 5 + request.seconds * 0.1) return fail(400, 'bad-request', 'Délka videa nesedí.');
  const seconds = Math.round(Math.max(measured, request.seconds) * 10) / 10;

  const cfg = state.proConfig;
  const requestId = await startAiRequest({ user_id: userId, provider: cfg.provider, model: cfg.model, kind: 'watch', seconds });
  if (requestId === null) return fail(503, 'not-ready', 'Kine AI Pro ještě není připravená.');

  // Přepis a popis nechce dlouhé přemýšlení - "low" je rychlejší a levnější. Když první AI
  // (KINE_AI_WATCH) neodpoví nebo odpoví nepoužitelně, zkusí se další.
  const result = await callKineAiChain(state.chains.watch, kineAiWatchPrompt(request), {
    thinking: 'low',
    maxOutputTokens: 16000,
    deadline: Date.now() + 110_000,
    accept: (text) => parseKineWatch(text, seconds),
  });
  if (!result.ok && result.inputTokens === 0) {
    // Výpadek u poskytovatele se do minut nepočítá.
    await supabaseServer.from('ai_requests').delete().eq('id', requestId);
    const code = aiFailureCode(result);
    return fail(502, code, code === 'ai-timeout' ? 'AI nestihla odpovědět včas.' : code === 'ai-busy' ? 'Poskytovatel AI je přetížený nebo došel limit klíče.' : 'AI teď neodpověděla. Zkus to za chvíli.', { detail: result.status ?? (result.timeout ? 'timeout' : null) });
  }
  await supabaseServer.from('ai_requests').update({ ok: result.ok, input_tokens: result.inputTokens, output_tokens: result.outputTokens }).eq('id', requestId);
  if (!result.ok) return fail(502, 'ai-bad-answer', 'AI odpověděla, ale ne použitelným přepisem.');
  const watch = result.value;
  const usedMinutes = Math.round((state.pro.usedMinutes + seconds / 60) * 10) / 10;
  return NextResponse.json({ watch, pro: { usedMinutes, limitMinutes: state.pro.limitMinutes, trial: state.pro.trial } }, { headers: noStore });
}
